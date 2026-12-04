(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotRetriever = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STOPWORDS = new Set([
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should',
    'can', 'could', 'may', 'might', 'must', 'of', 'in', 'to', 'for', 'with',
    'on', 'at', 'from', 'by', 'about', 'as', 'into', 'like', 'through', 'after',
    'over', 'between', 'out', 'against', 'during', 'without', 'before', 'under',
    'around', 'among', 'and', 'but', 'if', 'or', 'because', 'until', 'while',
    'that', 'which', 'who', 'whom', 'this', 'these', 'those', 'what', 'when',
    'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most',
    'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so',
    'than', 'too', 'very', 'just', 'following', 'statement', 'statements',
    'correct', 'incorrect', 'true', 'false', 'choose', 'select', 'option',
    'options', 'answer', 'question', 'refers', 'refer', 'means', 'mean',
    'include', 'includes', 'including', 'mainly', 'used', 'using', 'use',
    'known', 'called', 'none', 'above', 'below', 'given', 'one', 'two', 'three'
  ]);

  const statsCache = typeof WeakMap === 'function' ? new WeakMap() : null;

  function normalizeText(str) {
    return String(str || '')
      .replace(/([a-z])-\s*\r?\n\s*([a-z])/gi, '$1$2')
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[^a-z0-9\s+#.-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenize(str) {
    const norm = normalizeText(str);
    if (!norm) return [];
    const raw = norm.split(' ');
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const tok = raw[i].replace(/^[.-]+|[.-]+$/g, '');
      if (tok.length >= 2 && !STOPWORDS.has(tok)) {
        out.push(tok);
      }
      if (tok.includes('-') || tok.includes('.')) {
        const subParts = tok.split(/[.-]+/);
        for (let k = 0; k < subParts.length; k++) {
          const sub = subParts[k].trim();
          if (sub.length >= 2 && !STOPWORDS.has(sub) && sub !== tok) {
            out.push(sub);
          }
        }
      }
    }
    return out;
  }

  function buildIndexStats(chunks) {
    if (!Array.isArray(chunks) || chunks.length === 0) {
      return { docFreq: new Map(), avgdl: 1, docs: [] };
    }
    if (statsCache && statsCache.has(chunks)) {
      return statsCache.get(chunks);
    }

    const docFreq = new Map();
    const docs = new Array(chunks.length);
    let totalLen = 0;

    for (let i = 0; i < chunks.length; i++) {
      const text = chunks[i] && chunks[i].t ? chunks[i].t : '';
      const norm = normalizeText(text);
      const tokens = tokenize(norm);
      const tf = new Map();
      for (let j = 0; j < tokens.length; j++) {
        const w = tokens[j];
        tf.set(w, (tf.get(w) || 0) + 1);
      }
      tf.forEach((_, term) => {
        docFreq.set(term, (docFreq.get(term) || 0) + 1);
      });
      totalLen += tokens.length;
      docs[i] = { tf, len: tokens.length, norm };
    }

    const stats = {
      docFreq,
      avgdl: totalLen / Math.max(1, chunks.length),
      totalDocs: chunks.length,
      docs,
    };

    if (statsCache) {
      statsCache.set(chunks, stats);
    }
    return stats;
  }

  function extractQuerySignals(question) {
    const qObj = typeof question === 'string'
      ? { questionText: question, options: [] }
      : (question || {});

    const qText = qObj.questionText || qObj.text || '';
    const rawOptions = Array.isArray(qObj.options) ? qObj.options : [];
    const optTexts = rawOptions
      .map((o) => (typeof o === 'string' ? o : (o && o.text) || ''))
      .filter(Boolean);

    const qTokens = tokenize(qText);
    const optTokenSet = new Set();
    const optPhrases = [];

    for (let i = 0; i < optTexts.length; i++) {
      const optNorm = normalizeText(optTexts[i]).replace(/^(?:[a-j][.)]?\s+)/i, '').trim();
      if (optNorm.length >= 6 && !/^(none|all) of the above$/.test(optNorm)) {
        optPhrases.push(optNorm);
      }
      const toks = tokenize(optNorm);
      for (let j = 0; j < toks.length; j++) {
        if (toks[j].length >= 3) optTokenSet.add(toks[j]);
      }
    }

    // Meaningful 2-word and 3-word phrases from the question stem
    const phrases = [];
    for (let i = 0; i < qTokens.length - 1; i++) {
      phrases.push(qTokens[i] + ' ' + qTokens[i + 1]);
      if (i < qTokens.length - 2) {
        phrases.push(qTokens[i] + ' ' + qTokens[i + 1] + ' ' + qTokens[i + 2]);
      }
    }

    // Acronyms (2-6 uppercase letters in original text)
    const combinedRaw = qText + ' ' + optTexts.join(' ');
    const acronymMatches = combinedRaw.match(/\b[A-Z]{2,6}\b/g) || [];
    const acronyms = Array.from(new Set(acronymMatches.map((a) => a.toLowerCase())));

    return {
      qTokens: Array.from(new Set(qTokens)),
      optTokens: Array.from(optTokenSet),
      phrases: Array.from(new Set(phrases)),
      optPhrases: Array.from(new Set(optPhrases)),
      acronyms,
    };
  }

  function scoreDocBm25(doc, terms, stats, weight) {
    const k1 = 1.5;
    const b = 0.75;
    const N = stats.totalDocs || 1;
    const avgdl = stats.avgdl || 1;
    let score = 0;

    for (let i = 0; i < terms.length; i++) {
      const term = terms[i];
      const f = doc.tf.get(term) || 0;
      if (f === 0) continue;
      const df = stats.docFreq.get(term) || 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const denom = f + k1 * (1 - b + b * (doc.len / avgdl));
      score += idf * ((f * (k1 + 1)) / denom) * weight;
    }
    return score;
  }

  function scoreChunk(chunk, question, statsOverride) {
    if (!chunk || !chunk.t) return 0;
    const signals = extractQuerySignals(question);
    const stats = statsOverride || buildIndexStats([chunk]);
    const doc = stats.docs && stats.docs.length === 1
      ? stats.docs[0]
      : buildIndexStats([chunk]).docs[0];

    let score = 0;
    score += scoreDocBm25(doc, signals.qTokens, stats, 2.0);
    score += scoreDocBm25(doc, signals.optTokens, stats, 0.75);

    const paddedNorm = ' ' + doc.norm + ' ';
    for (let i = 0; i < signals.phrases.length; i++) {
      const p = signals.phrases[i];
      if (paddedNorm.includes(' ' + p + ' ')) {
        score += p.split(' ').length >= 3 ? 6.0 : 3.5;
      }
    }

    for (let i = 0; i < signals.optPhrases.length; i++) {
      if (paddedNorm.includes(' ' + signals.optPhrases[i] + ' ')) {
        score += 2.5;
      }
    }

    for (let i = 0; i < signals.acronyms.length; i++) {
      if (doc.tf.has(signals.acronyms[i])) {
        score += 3.0;
      }
    }

    return score;
  }

  function retrieveTextbookContext(chunks, question, maxChars) {
    const budget = typeof maxChars === 'number' && maxChars > 200 ? maxChars : 3400;
    if (!Array.isArray(chunks) || chunks.length === 0) {
      return { contextText: '', topPages: [], hitScore: 0, chunkCount: 0 };
    }

    const stats = buildIndexStats(chunks);
    const signals = extractQuerySignals(question);
    const scored = [];

    for (let i = 0; i < chunks.length; i++) {
      const doc = stats.docs[i];
      let s = scoreDocBm25(doc, signals.qTokens, stats, 2.0);
      s += scoreDocBm25(doc, signals.optTokens, stats, 0.75);

      const paddedNorm = ' ' + doc.norm + ' ';
      for (let j = 0; j < signals.phrases.length; j++) {
        const p = signals.phrases[j];
        if (paddedNorm.includes(' ' + p + ' ')) {
          s += p.split(' ').length >= 3 ? 6.0 : 3.5;
        }
      }
      for (let j = 0; j < signals.optPhrases.length; j++) {
        if (paddedNorm.includes(' ' + signals.optPhrases[j] + ' ')) {
          s += 2.5;
        }
      }
      for (let j = 0; j < signals.acronyms.length; j++) {
        if (doc.tf.has(signals.acronyms[j])) {
          s += 3.0;
        }
      }

      if (s > 0.25) {
        scored.push({ index: i, chunk: chunks[i], score: s });
      }
    }

    scored.sort((a, b) => b.score - a.score);

    const selected = [];
    const seenFingerprints = new Set();
    const pages = [];
    let usedChars = 0;

    for (let i = 0; i < scored.length && selected.length < 6; i++) {
      const item = scored[i];
      const text = String(item.chunk.t || '').trim();
      if (!text) continue;

      // Avoid adding nearly identical adjacent overlap from the same page
      const fp = `${item.chunk.p}:${text.slice(0, 60)}`;
      if (seenFingerprints.has(fp)) continue;

      const block = `[Textbook p.${item.chunk.p}]\n${text}`;
      if (usedChars > 0 && usedChars + block.length + 2 > budget) {
        if (selected.length >= 2) break;
        const remaining = budget - usedChars - 2;
        if (remaining > 180) {
          selected.push(block.slice(0, remaining) + '...');
          if (pages.indexOf(item.chunk.p) === -1) pages.push(item.chunk.p);
          seenFingerprints.add(fp);
        }
        break;
      }

      selected.push(block);
      seenFingerprints.add(fp);
      if (pages.indexOf(item.chunk.p) === -1) pages.push(item.chunk.p);
      usedChars += block.length + 2;
    }

    return {
      contextText: selected.join('\n\n'),
      topPages: pages,
      hitScore: scored.length > 0 ? Number(scored[0].score.toFixed(2)) : 0,
      chunkCount: selected.length,
    };
  }

  function matchBookMeta(courseHint, books) {
    if (!courseHint || !Array.isArray(books) || books.length === 0) return null;
    const raw = String(courseHint || '').trim();
    const upper = raw.toUpperCase();

    // 1. Exact course code match with boundaries (e.g. CSE433, CSIT-120, not CSIT1201)
    for (let i = 0; i < books.length; i++) {
      const b = books[i];
      if (!b || !b.code) continue;
      const codeNorm = String(b.code).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const codePrefix = codeNorm.replace(/\d+$/, '');
      const codeDigits = codeNorm.slice(codePrefix.length);
      const codeRegex = new RegExp(`(?:^|[^A-Z0-9])${codePrefix}[-\\s]?${codeDigits}(?:$|[^A-Z0-9])`);
      if (codeRegex.test(upper)) return b;
    }

    // 2. Title keyword & explicit AMIGO abbreviation fallback (require >=2 hits to prevent generic 1-word collisions)
    const lower = raw.toLowerCase();
    const codeAliases = {
      CSE433: ['green computing', 'green it'],
      CSIT120: ['object oriented programming', 'oop using java', 'java programming'],
      CSIT127: ['network basics', 'computer networks'],
      CSIT132: ['database management', 'data base management', 'dbms'],
      CSIT139: ['computational statistics'],
    };
    for (let i = 0; i < books.length; i++) {
      const b = books[i];
      if (!b) continue;
      const aliases = codeAliases[String(b.code || '').toUpperCase()] || [];
      if (aliases.some((a) => new RegExp(`(?:^|[^a-z0-9])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`).test(lower))) {
        return b;
      }
      if (!b.title) continue;
      const titleWords = String(b.title).toLowerCase().split(/\s+/).filter((w) => w.length >= 4 && w !== 'using' && w !== 'introduction' && w !== 'basics' && w !== 'data' && w !== 'systems');
      let hits = 0;
      for (let j = 0; j < titleWords.length; j++) {
        if (new RegExp(`\\b${titleWords[j].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)) hits++;
      }
      if (hits >= 2) {
        return b;
      }
    }

    return null;
  }

  return {
    tokenize,
    extractQuerySignals,
    scoreChunk,
    retrieveTextbookContext,
    matchBookMeta,
  };
}));
