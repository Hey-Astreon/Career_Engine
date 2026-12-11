/**
 * Stride StudyPilot Content Script (Manifest V3)
 * -----------------------------------------------
 * Orchestrates the 5-Agent Swarm (Scribe, Scholar, Auditor, Sentry, Navigator)
 * and bridges the page DOM to the Closed Shadow DOM HUD.
 */

(function () {
  'use strict';

  if (window.__STUDYPILOT_INJECTED__) return;
  window.__STUDYPILOT_INJECTED__ = true;

  let activeHud = null;
  let isSolving = false;
  let isLifecycleRunning = false;
  let isNavigating = false;
  const reauditingQuestions = new Set();
  const kbWriteQueues = new Map();
  let lastScannedQuizId = '';
  let currentQuestions = [];
  let courseContext = '';
  let currentPageMode = 'unknown';
  let curriculumPlan = { items: [], currentItem: null, nextItem: null };
  let lastSolveState = null;

  // Persistent Attempt Memory & Stagnation Tracking Vault (localStorage with sessionStorage fallback)
  function getQuizId(url = window.location.href) {
    try {
      const u = new URL(url);
      const fromUrl = u.searchParams.get('id') || u.searchParams.get('cmid');
      if (fromUrl) return fromUrl;
    } catch (e) {}
    try {
      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const cmidInput = document.querySelector('input[name="cmid"]');
        if (cmidInput && cmidInput.value) return String(cmidInput.value).trim();
        const viewLink = document.querySelector('.breadcrumb a[href*="/mod/quiz/view.php?id="], nav a[href*="/mod/quiz/view.php?id="]');
        const href = viewLink ? (viewLink.getAttribute('href') || viewLink.href || '') : '';
        const m = href.match(/[?&]id=([0-9]+)/);
        if (m) return m[1];
      }
      const u2 = new URL(url);
      if (u2.searchParams.get('attempt')) return `att_${u2.searchParams.get('attempt')}`;
    } catch (e) {}
    return 'default_quiz';
  }

  function loadQuizMemory(quizId) {
    try {
      let raw = null;
      try { raw = localStorage.getItem(`sp_v2_quiz_memory_${quizId}`); } catch (e) {}
      if (!raw) {
        try { raw = sessionStorage.getItem(`sp_v2_quiz_memory_${quizId}`); } catch (e) {}
      }
      return raw ? JSON.parse(raw) : { quizId, attempts: [] };
    } catch (e) {
      return { quizId, attempts: [] };
    }
  }

  function evaluatePauseState(attemptsHistory = {}, stakes = {}) {
    const attempts = Array.isArray(attemptsHistory.attempts) ? attemptsHistory.attempts : [];
    const isPractice = !stakes || !stakes.isHighStakes;
    const isStagnantScore = isPractice
      ? ((attemptsHistory.consecutiveStagnantCount || 0) >= 4)
      : ((attemptsHistory.consecutiveStagnantCount || 0) >= 1);
    const hasConsecutiveZeros = isPractice
      ? (attemptsHistory.consecutiveZeroCount || 0) >= 3
      : (attemptsHistory.consecutiveZeroCount || 0) >= 1;
    const isMastermindDeltaTest = (attempts.length === 2 || attempts.length === 3) &&
      (attemptsHistory.bestScore || 0) > 0 &&
      isPractice;
    const hasScoreRegressed = !isMastermindDeltaTest &&
      Boolean(attemptsHistory.scoreRegressed) &&
      attempts.length >= 4;
    const isExceededPracticeAttempts = isPractice && attempts.length >= 6;
    const shouldPause = isPractice
      ? (isStagnantScore || hasScoreRegressed || hasConsecutiveZeros || isExceededPracticeAttempts)
      : Boolean(attemptsHistory.consecutiveStagnantCount >= 1 || hasConsecutiveZeros);
    return {
      shouldPause,
      isStagnantScore,
      hasConsecutiveZeros,
      isMastermindDeltaTest,
      hasScoreRegressed,
      isExceededPracticeAttempts
    };
  }

  async function extractQuestionImagesBase64(q) {
    const urls = (q && Array.isArray(q.imageUrls)) ? q.imageUrls.slice(0, 2) : [];
    if (urls.length === 0 || typeof fetch !== 'function' || typeof FileReader === 'undefined') return [];
    const out = [];
    for (const url of urls) {
      try {
        if (url.startsWith('data:image/')) {
          const m = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (m && m[2] && m[2].length < 1800000) {
            out.push({ mimeType: m[1], data: m[2] });
          }
          continue;
        }
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const t = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;
        const res = await fetch(url, { credentials: 'include', signal: ctrl ? ctrl.signal : undefined });
        if (t) clearTimeout(t);
        if (!res || !res.ok) continue;
        const blob = await res.blob();
        if (!blob || !blob.size || blob.size > 1500000) continue;
        const dataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(blob);
        });
        const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (m && m[2]) {
          out.push({ mimeType: m[1], data: m[2] });
        }
      } catch (e) {}
    }
    return out;
  }

  async function queryTextbookStatus(courseCtx) {
    if (!courseCtx || typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
      return { available: false, match: null };
    }
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; resolve({ available: false, match: null }); }
      }, 1500);
      try {
        chrome.runtime.sendMessage({ action: 'GET_TEXTBOOK_STATUS', courseContext: courseCtx }, (res) => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          if (chrome.runtime.lastError || !res) {
            resolve({ available: false, match: null });
          } else {
            resolve(res);
          }
        });
      } catch (e) {
        clearTimeout(timer);
        if (!settled) { settled = true; resolve({ available: false, match: null }); }
      }
    });
  }

  // Course Knowledge Store (Zero-Slop Lecture RAG persisted in chrome.storage.local with localStorage fallback)
  function saveLectureDigestToKB(digestRecord) {
    if (!digestRecord || !digestRecord.courseKey || !digestRecord.digest) return Promise.resolve(false);
    const key = digestRecord.courseKey;
    const entryId = digestRecord.entryId || digestRecord.sectionCode || (digestRecord.activityTitle || '').toLowerCase().slice(0, 60) || String(Date.now());
    const entry = { ...digestRecord, entryId };

    const upsert = (arr) => {
      const list = Array.isArray(arr) ? arr.filter(x => x && x.entryId !== entryId) : [];
      list.push(entry);
      if (list.length > 80) list.splice(0, list.length - 80);
      return list;
    };

    const prev = kbWriteQueues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          const res = await new Promise((resolve) => {
            chrome.storage.local.get([key], (items) => resolve(items || {}));
          });
          const updated = upsert(res[key]);
          await new Promise((resolve) => {
            chrome.storage.local.set({ [key]: updated }, () => resolve(true));
          });
          return true;
        }
      } catch (e) {}

      try {
        if (typeof localStorage !== 'undefined') {
          const raw = localStorage.getItem(key);
          const updated = upsert(raw ? JSON.parse(raw) : []);
          localStorage.setItem(key, JSON.stringify(updated));
          return true;
        }
      } catch (e) {}
      return false;
    });
    kbWriteQueues.set(key, next);
    return next;
  }

  function resolveCurrentQuizSidebarIndex(items = [], currentUrl = '', doc = document) {
    if (!Array.isArray(items) || items.length === 0) return -1;
    const directIdx = items.findIndex(it => it && it.isCurrent);
    if (directIdx >= 0) return directIdx;

    let cmid = '';
    try {
      const u = new URL(currentUrl || 'https://amigo.amityonline.com');
      cmid = u.searchParams.get('id') || u.searchParams.get('cmid') || '';
    } catch (e) {}
    if (!cmid && doc && typeof doc.querySelector === 'function') {
      const cmidEl = doc.querySelector('input[name="cmid"]');
      if (cmidEl && cmidEl.value) cmid = String(cmidEl.value).trim();
    }
    if (cmid) {
      const idIdx = items.findIndex(it => it && it.href && new RegExp(`[?&](?:id|cmid)=${cmid}(?:&|$)`).test(it.href));
      if (idIdx >= 0) return idIdx;
    }
    return -1;
  }

  function getModuleLectureTargets(curriculumPlanObj, currentUrl = '', Scribe = null, doc = document) {
    const items = (curriculumPlanObj && Array.isArray(curriculumPlanObj.items)) ? curriculumPlanObj.items : [];
    if (items.length === 0) return [];
    const ASSESSMENT_BREAK_REGEX = /\b(?:\d+(?:st|nd|rd|th)?[\s\-]+)?module[\s\-]+assessment\b|\bgraded[\s\-]+assessment\b|\bend[\s\-]+term[\s\-]+assessment\b/i;

    const anchorIdx = resolveCurrentQuizSidebarIndex(items, currentUrl, doc);
    const lectureItems = [];
    if (anchorIdx > 0) {
      for (let i = anchorIdx - 1; i >= 0 && lectureItems.length < 24; i--) {
        const it = items[i];
        if (!it || !it.href) continue;
        if (it.isQuiz && ASSESSMENT_BREAK_REGEX.test(it.title || '')) break;
        if (it.isLecture || it.href.includes('/mod/page/') || it.href.includes('/mod/lesson/') || it.href.includes('/mod/book/')) {
          lectureItems.unshift(it);
        }
      }
    } else {
      for (let i = 0; i < items.length && lectureItems.length < 24; i++) {
        const it = items[i];
        if (it && it.href && (it.isLecture || it.href.includes('/mod/page/') || it.href.includes('/mod/lesson/') || it.href.includes('/mod/book/'))) {
          lectureItems.push(it);
        }
      }
    }

    const extractSec = (it) => (Scribe && typeof Scribe.extractSectionCode === 'function') ? Scribe.extractSectionCode(it.title || '') : '';
    const extractEntryId = (it) => {
      const sec = extractSec(it);
      if (sec) return sec;
      const cmMatch = String(it.href || '').match(/[?&](?:id|cmid)=([0-9]+)/);
      return cmMatch ? `cmid_${cmMatch[1]}` : (it.title || '').toLowerCase().slice(0, 60);
    };

    const seen = new Set();
    return lectureItems.filter(it => {
      if (!/^https?:/i.test(it.href || '')) return false;
      const eid = extractEntryId(it);
      if (!eid || seen.has(eid)) return false;
      seen.add(eid);
      return true;
    }).map(it => ({ ...it, sectionCode: extractSec(it), entryId: extractEntryId(it) }));
  }

  let lectureHarvestInFlight = null;

  async function harvestMissingModuleLectures(Scribe, courseCtx, curriculumPlanObj, currentUrl = '', options = {}) {
    if (!Scribe || typeof Scribe.extractLectureDigest !== 'function' || typeof fetch !== 'function' || typeof DOMParser === 'undefined') {
      return { totalTargets: 0, cachedCount: 0, newlySynced: 0, entries: await loadCourseKnowledgeEntries(Scribe, courseCtx) };
    }

    let targets = getModuleLectureTargets(curriculumPlanObj, currentUrl, Scribe, document);
    if (options.onlyMatchingSection) {
      const quizSec = (Scribe && typeof Scribe.extractSectionCode === 'function')
        ? (Scribe.extractSectionCode(document.title || '') || Scribe.extractSectionCode(courseCtx) || Scribe.extractSectionCode(currentUrl || ''))
        : '';
      const matched = quizSec ? targets.filter(t => t.sectionCode === quizSec) : [];
      targets = (matched.length > 0 ? matched : targets.slice(-2)).slice(0, 2);
    }
    const existing = await loadCourseKnowledgeEntries(Scribe, courseCtx);
    const cachedIds = new Set(existing.map(e => e.entryId || e.sectionCode).filter(Boolean));
    const missing = targets.filter(t => !cachedIds.has(t.entryId));

    if (missing.length === 0 || (lectureHarvestInFlight && options.waitExisting !== true)) {
      if (lectureHarvestInFlight && options.waitExisting === true) {
        try { await lectureHarvestInFlight; } catch (e) {}
        const updatedAfterWait = await loadCourseKnowledgeEntries(Scribe, courseCtx);
        const nowIds = new Set(updatedAfterWait.map(e => e.entryId || e.sectionCode).filter(Boolean));
        return {
          totalTargets: targets.length,
          cachedCount: targets.filter(t => nowIds.has(t.entryId)).length,
          newlySynced: Math.max(0, updatedAfterWait.length - existing.length),
          entries: updatedAfterWait
        };
      }
      return {
        totalTargets: targets.length,
        cachedCount: targets.length - missing.length,
        newlySynced: 0,
        entries: existing
      };
    }

    const maxBudgetMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : 5500;
    const deadlineTs = Date.now() + maxBudgetMs;

    const runHarvest = async () => {
      let synced = 0;
      const parser = new DOMParser();
      const currentOrigin = (typeof window !== 'undefined' && window.location) ? window.location.origin : '';
      const batchSize = 3;

      for (let i = 0; i < missing.length && Date.now() < deadlineTs; i += batchSize) {
        const batch = missing.slice(i, i + batchSize);
        await Promise.all(batch.map(async (item) => {
          try {
            const targetUrl = new URL(item.href, (typeof window !== 'undefined' && window.location) ? window.location.href : 'https://amigo.amityonline.com');
            if (currentOrigin && targetUrl.origin !== currentOrigin) return;

            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), Math.min(3000, Math.max(800, deadlineTs - Date.now()))) : null;
            let html = '';
            try {
              const resp = await fetch(targetUrl.href, { credentials: 'include', signal: ctrl ? ctrl.signal : undefined });
              const ctype = (resp && resp.headers && typeof resp.headers.get === 'function') ? String(resp.headers.get('content-type') || '') : '';
              if (resp && resp.ok && (!ctype || /html|text\/plain|xhtml|xml/i.test(ctype))) {
                html = await resp.text();
              }
            } finally {
              if (timer) clearTimeout(timer);
            }
            if (!html) return;

            const parsedDoc = parser.parseFromString(html, 'text/html');
            let digestRec = Scribe.extractLectureDigest(parsedDoc);

            // If lecture hosts SLM inside a same-origin iframe/object, fetch and merge embedded frame text cleanly
            if ((!digestRec || !digestRec.digest || digestRec.digest.length < 180) && typeof Scribe.extractSameOriginIframeUrls === 'function') {
              const iframeUrls = Scribe.extractSameOriginIframeUrls(parsedDoc, targetUrl.href).slice(0, 2);
              const extraDocs = [];
              for (const fUrl of iframeUrls) {
                if (Date.now() >= deadlineTs) break;
                try {
                  const fResp = await fetch(fUrl, { credentials: 'include' });
                  const fType = (fResp && fResp.headers && typeof fResp.headers.get === 'function') ? String(fResp.headers.get('content-type') || '') : '';
                  if (fResp && fResp.ok && (!fType || /html|text\/plain|xhtml|xml/i.test(fType))) {
                    const fHtml = await fResp.text();
                    if (fHtml) extraDocs.push(parser.parseFromString(fHtml, 'text/html'));
                  }
                } catch (e) {}
              }
              if (extraDocs.length > 0) {
                digestRec = Scribe.extractLectureDigest(parsedDoc, extraDocs) || digestRec;
              }
            }

            if (digestRec && digestRec.digest) {
              const parentCourseKey = Scribe.getCourseStorageKey(courseCtx);
              if (parentCourseKey && parentCourseKey !== 'sp_course_kb_default') {
                digestRec.courseKey = parentCourseKey;
              } else if (!digestRec.courseKey) {
                digestRec.courseKey = parentCourseKey;
              }
              if (item.entryId) digestRec.entryId = item.entryId;
              if (!digestRec.sectionCode && item.sectionCode) {
                digestRec.sectionCode = item.sectionCode;
              } else if (!digestRec.sectionCode && item.entryId && /^\d+\.\d+/.test(item.entryId)) {
                digestRec.sectionCode = item.entryId;
              }
              await saveLectureDigestToKB(digestRec);
              synced++;
            }
          } catch (e) {}
        }));
      }
      return synced;
    };

    lectureHarvestInFlight = runHarvest();
    let newlySynced = 0;
    try {
      newlySynced = await lectureHarvestInFlight;
    } finally {
      lectureHarvestInFlight = null;
    }

    const finalEntries = await loadCourseKnowledgeEntries(Scribe, courseCtx);
    const finalIds = new Set(finalEntries.map(e => e.entryId || e.sectionCode).filter(Boolean));
    return {
      totalTargets: targets.length,
      cachedCount: targets.filter(t => finalIds.has(t.entryId)).length,
      newlySynced,
      entries: finalEntries
    };
  }

  async function loadCourseKnowledgeEntries(Scribe, courseCtx) {
    if (!Scribe || typeof Scribe.getCourseStorageKey !== 'function') return [];
    const key = Scribe.getCourseStorageKey(courseCtx);
    let entries = [];
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const res = await new Promise((resolve) => {
          chrome.storage.local.get([key], (items) => resolve(items || {}));
        });
        if (Array.isArray(res[key])) entries = res[key];
      }
    } catch (e) {}

    if (entries.length === 0) {
      try {
        if (typeof localStorage !== 'undefined') {
          const raw = localStorage.getItem(key);
          if (raw) entries = JSON.parse(raw);
        }
      } catch (e) {}
    }
    return Array.isArray(entries) ? entries.filter(e => e && e.digest) : [];
  }

  function retrieveLectureContextForQuestion(entries, question, Scribe, courseCtx, currentUrl) {
    if (!Array.isArray(entries) || entries.length === 0) return '';
    const docTitle = (typeof document !== 'undefined' && document.title) ? document.title : '';
    const quizSection = (Scribe && typeof Scribe.extractSectionCode === 'function')
      ? (Scribe.extractSectionCode(docTitle) || Scribe.extractSectionCode(currentUrl || '') || Scribe.extractSectionCode(courseCtx))
      : '';

    const stopWords = new Set(['what', 'which', 'following', 'statement', 'statements', 'true', 'false', 'correct', 'incorrect', 'about', 'that', 'this', 'with', 'from', 'into', 'used', 'using', 'between', 'under', 'both', 'none', 'above', 'these', 'have', 'been', 'will', 'does', 'when', 'where', 'only', 'most', 'more', 'such', 'than', 'system', 'systems', 'data', 'process', 'processes', 'model', 'modeling', 'design', 'development', 'concept', 'service', 'services', 'management', 'architecture', 'feature', 'features', 'phase', 'phases', 'enterprise', 'network', 'networks', 'application', 'applications', 'level', 'based', 'standard', 'primary', 'every', 'always', 'never']);
    const optStr = Array.isArray(question && question.options) ? question.options.map(o => o.cleanText || '').join(' ') : '';
    const selStr = Array.isArray(question && question.selectControls) ? question.selectControls.map(sc => sc.prompt || '').join(' ') : '';
    const queryRaw = `${(question && question.questionText) || ''} ${optStr} ${selStr}`;

    // Preserve technical short acronyms (GIS, BPM, SITS, JVM, TCP) + meaningful domain words >= 4 chars
    const qTokens = Array.from(new Set(
      queryRaw.split(/[^a-zA-Z0-9]+/).filter(tok => {
        if (!tok) return false;
        const low = tok.toLowerCase();
        if (stopWords.has(low)) return false;
        return tok.length >= 4 || (tok.length >= 2 && tok === tok.toUpperCase() && /[A-Z]/.test(tok));
      }).map(t => t.toLowerCase())
    ));

    // Exact chapter match for section-specific quizzes
    if (quizSection) {
      const exact = entries.find(e => e.sectionCode === quizSection);
      if (exact) {
        return `[From Lecture "${exact.activityTitle || exact.sectionCode}"]\n${exact.digest}`;
      }
    }

    // Score individual lines/chunks across all stored course lectures for per-question RAG
    const scoredLines = [];
    entries.forEach(entry => {
      const titleLower = (entry.activityTitle || '').toLowerCase();
      const lines = String(entry.digest || '').split(/\n+/).map(l => l.trim()).filter(Boolean);
      lines.forEach(line => {
        const lineLower = line.toLowerCase();
        let score = 0;
        let lineHits = 0;
        qTokens.forEach(tok => {
          const boundary = tok.length <= 4 ? new RegExp(`\\b${tok}\\b`, 'i') : null;
          const inLine = boundary ? boundary.test(lineLower) : lineLower.includes(tok);
          const inTitle = boundary ? boundary.test(titleLower) : titleLower.includes(tok);
          if (inLine) {
            lineHits++;
            score += (tok.length <= 4 ? 3 : 2);
          }
          if (inTitle) score += 2;
        });
        if (lineHits >= 2 || score >= 3) {
          scoredLines.push({
            score,
            section: entry.activityTitle || entry.sectionCode || 'Course Lecture',
            line
          });
        }
      });
    });

    if (scoredLines.length === 0) return '';
    scoredLines.sort((a, b) => b.score - a.score);

    const picked = [];
    let totalLen = 0;
    for (const item of scoredLines) {
      if (picked.length >= 14 || totalLen + item.line.length + 40 > 3600) break;
      picked.push(`[${item.section}] ${item.line}`);
      totalLen += item.line.length + item.section.length + 5;
    }
    return picked.join('\n');
  }

  function saveQuizSelections(quizId, selections, selectionMeta = null, expectedAttemptCount = null, attemptId = null) {
    try {
      const mem = loadQuizMemory(quizId);
      const currentAttemptId = attemptId || (() => {
        try {
          const fromUrl = new URLSearchParams(window.location.search).get('attempt');
          if (fromUrl) return fromUrl;
          const inp = typeof document !== 'undefined' ? document.querySelector('input[name="attempt"]') : null;
          return (inp && inp.value) ? String(inp.value).trim() : null;
        } catch (e) { return null; }
      })();

      // Multi-page quiz preservation: if saving Page 2+ of the SAME active attempt, MERGE instead of wiping Page 1!
      const isSameActiveAttempt = Boolean(
        currentAttemptId && mem.pendingAttemptId && String(mem.pendingAttemptId) === String(currentAttemptId)
      );

      mem.pendingSelections = isSameActiveAttempt && mem.pendingSelections
        ? { ...mem.pendingSelections, ...selections }
        : { ...selections };

      if (selectionMeta) {
        mem.pendingSelectionMeta = isSameActiveAttempt && mem.pendingSelectionMeta
          ? { ...mem.pendingSelectionMeta, ...selectionMeta }
          : { ...selectionMeta };
      } else if (!isSameActiveAttempt) {
        mem.pendingSelectionMeta = null;
      }

      mem.pendingAttemptId = currentAttemptId;
      mem.pendingAttemptTarget = expectedAttemptCount;
      const str = JSON.stringify(mem);
      try { localStorage.setItem(`sp_v2_quiz_memory_${quizId}`, str); } catch (e) {}
      try { sessionStorage.setItem(`sp_v2_quiz_memory_${quizId}`, str); } catch (e) {}
    } catch (e) {}
  }

  function recordQuizOutcome(quizId, gradeInfo, isHighStakes = false, lastAttempt = null, totalMoodleAttempts = null) {
    try {
      const mem = loadQuizMemory(quizId);
      // Use the actual latest attempt score from Moodle's attempts table (not the "Highest grade" banner!)
      // so Mastermind CSP receives accurate per-attempt deltas even when an attempt scores lower than best.
      const actualAttemptGrade = (lastAttempt && typeof lastAttempt.score === 'number')
        ? lastAttempt
        : gradeInfo;
      const hasNewMoodleAttempt = typeof totalMoodleAttempts !== 'number'
        ? true
        : (totalMoodleAttempts === 0 ? (mem.attempts.length === 0 || Boolean(lastAttempt)) : mem.attempts.length < totalMoodleAttempts);
      if (mem.pendingSelections && hasNewMoodleAttempt && actualAttemptGrade && (actualAttemptGrade.hasGrade || typeof actualAttemptGrade.score === 'number')) {
        mem.attempts.push({
          attemptIndex: typeof totalMoodleAttempts === 'number' && totalMoodleAttempts > 0 ? totalMoodleAttempts : mem.attempts.length + 1,
          selections: mem.pendingSelections,
          selectionMeta: mem.pendingSelectionMeta || null,
          score: actualAttemptGrade.score,
          total: actualAttemptGrade.total,
          percentage: actualAttemptGrade.percentage,
          gradeText: actualAttemptGrade.gradeText || (gradeInfo ? gradeInfo.gradeText : '')
        });
        delete mem.pendingSelections;
        delete mem.pendingSelectionMeta;
        delete mem.pendingAttemptId;
        delete mem.pendingAttemptTarget;
        const str = JSON.stringify(mem);
        try { localStorage.setItem(`sp_v2_quiz_memory_${quizId}`, str); } catch (e) {}
        try { sessionStorage.setItem(`sp_v2_quiz_memory_${quizId}`, str); } catch (e) {}
      } else if (mem.attempts && mem.attempts.length > 0 && actualAttemptGrade && typeof actualAttemptGrade.score === 'number' && actualAttemptGrade.total > 0) {
        // Self-heal stale/mis-extracted prior score (e.g. if earlier DOM parser picked "Grade to pass: 15.00" instead of card score 28.00)
        const targetAttemptNum = lastAttempt && lastAttempt.attemptNumber ? lastAttempt.attemptNumber : mem.attempts.length;
        const canHealFromHighest = typeof totalMoodleAttempts !== 'number' || totalMoodleAttempts <= 1 || Boolean(lastAttempt && typeof lastAttempt.score === 'number');
        const targetRec = mem.attempts.find(a => a && a.attemptIndex === targetAttemptNum);
        if (canHealFromHighest && targetRec && (Math.abs((targetRec.score || 0) - actualAttemptGrade.score) > 0.01 || Math.abs((targetRec.total || 0) - actualAttemptGrade.total) > 0.01)) {
          targetRec.score = actualAttemptGrade.score;
          targetRec.total = actualAttemptGrade.total;
          targetRec.percentage = actualAttemptGrade.percentage;
          targetRec.gradeText = actualAttemptGrade.gradeText || (gradeInfo ? gradeInfo.gradeText : '');
          const healedStr = JSON.stringify(mem);
          try { localStorage.setItem(`sp_v2_quiz_memory_${quizId}`, healedStr); } catch (e) {}
          try { sessionStorage.setItem(`sp_v2_quiz_memory_${quizId}`, healedStr); } catch (e) {}
        }
      }
      if (gradeInfo && gradeInfo.hasGrade) {
        // Mastermind 10/10 Knowledge Vault Synchronization: persist cracked 100% solutions (with text when available!)
        if (gradeInfo.isPerfect && window.StudyPilotMastermind && typeof window.StudyPilotMastermind.storePerfectSolution === 'function') {
          const latestRec = mem.attempts.length > 0 ? mem.attempts[mem.attempts.length - 1] : null;
          let perfectPayload = latestRec ? latestRec.selections : null;
          if (latestRec && latestRec.selectionMeta) {
            const enriched = {};
            Object.entries(latestRec.selectionMeta).forEach(([k, m]) => {
              if (m && m.selectedKey) {
                enriched[k] = { key: m.selectedKey, text: m.selectedText || '' };
              }
            });
            if (Object.keys(enriched).length > 0) perfectPayload = enriched;
          }
          if (perfectPayload) {
            window.StudyPilotMastermind.storePerfectSolution(quizId, perfectPayload);
          }
        }
      }

      // CRITICAL SAFETY PERSISTENCE: Always record the high-stakes flag, even on a fresh
      // assessment with no grade yet. Inspector.getAssessmentStakes() reads this key on
      // attempt.php / summary.php where "Attempts allowed: 3" is not printed, so without it
      // a Module Assessment would be misclassified as an unlimited practice quiz.
      // NOTE: Must use the same `sp_quiz_outcome_` key that inspector.js, scribe.js and
      // navigateNext() read/write. A previous `sp_v2_` prefix here silently broke all of them.
      try {
        const existingRaw = localStorage.getItem(`sp_quiz_outcome_${quizId}`);
        const existing = existingRaw ? JSON.parse(existingRaw) : {};
        const outcome = {
          ...existing,
          isHighStakes: Boolean(isHighStakes) || Boolean(existing.isHighStakes),
          timestamp: Date.now()
        };
        if (gradeInfo && gradeInfo.hasGrade) {
          outcome.score = gradeInfo.score;
          outcome.total = gradeInfo.total;
          outcome.percentage = gradeInfo.percentage;
          outcome.isPerfect = Boolean(gradeInfo.isPerfect);
        }
        localStorage.setItem(`sp_quiz_outcome_${quizId}`, JSON.stringify(outcome));
      } catch (e) {}
    } catch (e) {}
  }

  // 1. Initialize or Toggle HUD
  function toggleStudyPilotHUD(forceOpen = false) {
    if (!activeHud) {
      if (typeof window.StudyPilotHUD !== 'undefined') {
        activeHud = new window.StudyPilotHUD();
        activeHud.mount();
        scanCurrentPage();
      }
      return;
    }

    if (forceOpen) {
      activeHud.show();
    } else {
      activeHud.toggle();
    }
  }

  // 2. Scan Page with Agents 1 (Scribe) & 5 (Navigator)
  function scanCurrentPage(options = {}) {
    const runLifecycle = options.runLifecycle !== false;
    const Scribe = window.StudyPilotScribe;
    const Navigator = window.StudyPilotNavigator;

    if (!Scribe) return;

    const prevPageMode = currentPageMode;
    currentPageMode = Scribe.detectPageMode(document, window.location.href);
    courseContext = Scribe.extractCourseContext(document);
    const activeQuizId = getQuizId(window.location.href);
    if (currentPageMode !== 'quiz-attempt' || (prevPageMode && prevPageMode !== currentPageMode) || (lastScannedQuizId && lastScannedQuizId !== activeQuizId)) {
      lastSolveState = null;
    }
    lastScannedQuizId = activeQuizId;

    if (currentPageMode === 'quiz-attempt') {
      const parsed = Scribe.parseMoodleQuestions(document);
      currentQuestions = parsed.questions;
    } else {
      currentQuestions = [];
      // Harvest Course Lecture / Study Material text into persistent local Knowledge Base for Quiz grounding
      if ((currentPageMode === 'lecture-page' || currentPageMode === 'resource-page') &&
          typeof Scribe.extractLectureDigest === 'function') {
        const extraDocs = [];
        const scopeRoot = document.querySelector('#region-main') || document;
        const frames = scopeRoot.querySelectorAll('iframe, frame, object, embed');
        for (let i = 0; i < frames.length; i++) {
          try {
            const fDoc = frames[i].contentDocument;
            if (fDoc && fDoc.body) extraDocs.push(fDoc);
          } catch (e) {}
        }
        const digestRecord = Scribe.extractLectureDigest(document, extraDocs);
        if (digestRecord && digestRecord.digest && digestRecord.digest.length >= 120) {
          saveLectureDigestToKB(digestRecord).catch(() => {});
        }
      }
    }

    if (Navigator) {
      curriculumPlan = Navigator.getCurriculumPlan(document);
    }

    const hasVideo = Boolean(document.querySelector('video, iframe[src*="video"], iframe[src*="youtube"]'));
    const Sentry = window.StudyPilotSentry;
    const hasMarkDoneBtn = Boolean(Sentry && typeof Sentry.findMarkAsDoneButton === 'function' && Sentry.findMarkAsDoneButton(document));
    const isViewDone = Boolean(Scribe && typeof Scribe.hasPassiveViewCompletion === 'function' && Scribe.hasPassiveViewCompletion(document));
    const gradeInfo = (Scribe && typeof Scribe.extractQuizGrade === 'function') 
      ? Scribe.extractQuizGrade(document) 
      : { hasGrade: false, score: 0, total: 0, percentage: 0, isPerfect: false, gradeText: '' };
    const attemptsHistory = (Scribe && typeof Scribe.extractQuizAttemptsHistory === 'function')
      ? Scribe.extractQuizAttemptsHistory(document)
      : { isStagnant: false, consecutiveStagnantCount: 0, attempts: [] };
    const hasAttemptBtn = Boolean(Sentry && typeof Sentry.findAttemptOrReattemptButton === 'function' && Sentry.findAttemptOrReattemptButton(document));
    const hasModalStartBtn = Boolean(Sentry && typeof Sentry.findModalStartAttemptButton === 'function' && Sentry.findModalStartAttemptButton(document));
    const Inspector = window.StudyPilotInspector;
    const stakes = (Inspector && typeof Inspector.getAssessmentStakes === 'function')
      ? Inspector.getAssessmentStakes(document)
      : { isHighStakes: false, attemptsAllowed: Infinity, attemptsUsed: 0, attemptsRemaining: Infinity, canSafelyAttempt: true };

    let nextTitle = curriculumPlan.nextItem ? curriculumPlan.nextItem.title : '';
    let nextHref = curriculumPlan.nextItem ? curriculumPlan.nextItem.href : '';

    // If on a static page (e.g. Glossary, Syllabus) where nextItem is not in the curriculum,
    // display the next incomplete activity in the academic syllabus!
    if (!nextTitle && Navigator) {
      const nextIncomplete = Navigator.findNextIncompleteActivity(document);
      if (nextIncomplete) {
        nextTitle = nextIncomplete.title;
        nextHref = nextIncomplete.href;
      }
    }

    const pauseEval = evaluatePauseState(attemptsHistory, stakes);
    if (activeHud) {
      activeHud.updateScanResult({
        courseTitle: courseContext,
        questionsCount: currentQuestions.length,
        isQuiz: currentQuestions.length > 0,
        pageMode: currentPageMode,
        nextActivityTitle: nextTitle,
        nextActivityHref: nextHref,
        hasVideo,
        hasMarkDoneBtn,
        isViewDone,
        gradeInfo,
        hasAttemptBtn,
        hasModalStartBtn,
        stakes,
        isStagnant: pauseEval.shouldPause,
        attemptsCount: attemptsHistory.attempts.length
      });
    }

    // Check bundled official Textbook first; skip heavy 24-URL AMIGO scraping when bundled book covers this course
    if (currentPageMode === 'quiz-view' || currentPageMode === 'quiz-attempt') {
      queryTextbookStatus(courseContext).then((bookStatus) => {
        if (bookStatus && bookStatus.available && bookStatus.match) {
          if (activeHud && typeof activeHud.updateRagStatus === 'function') {
            activeHud.updateRagStatus({
              bookCode: bookStatus.match.code,
              bookPages: bookStatus.match.pageCount,
              cached: bookStatus.match.pageCount,
              total: bookStatus.match.pageCount,
              newlySynced: 0
            });
          }
          return;
        }
        if (currentPageMode === 'quiz-view' && curriculumPlan && Array.isArray(curriculumPlan.items) && curriculumPlan.items.length > 0) {
          harvestMissingModuleLectures(Scribe, courseContext, curriculumPlan, window.location.href, { timeoutMs: 8000 })
            .then((ragStatus) => {
              if (activeHud && ragStatus && ragStatus.totalTargets > 0 && typeof activeHud.updateRagStatus === 'function') {
                activeHud.updateRagStatus({ cached: ragStatus.cachedCount, total: ragStatus.totalTargets, newlySynced: ragStatus.newlySynced });
              }
            })
            .catch(() => {});
        }
      }).catch(() => {});
    }

    // Auto-advance checks if configured
    if (runLifecycle) {
      checkAutonomousLifecycle();
    }
  }

  // 3. Check Autonomous Lifecycle on Page Load
  function checkAutonomousLifecycle() {
    if (isLifecycleRunning || typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) return;
    isLifecycleRunning = true;

    chrome.storage.sync.get(['sp_speed_mode', 'sp_auto_submit', 'sp_auto_advance', 'sp_groq_key', 'sp_gemini_key', 'sp_cerebras_key'], async (res) => {
      try {
        const autoSubmit = (res && typeof res.sp_auto_submit !== 'undefined') ? res.sp_auto_submit === true : true;
        const autoAdvance = (res && typeof res.sp_auto_advance !== 'undefined') ? res.sp_auto_advance === true : true;

        const Scribe = window.StudyPilotScribe;
        const Sentry = window.StudyPilotSentry;
        const Navigator = window.StudyPilotNavigator;
        const Inspector = window.StudyPilotInspector;
        if (!Sentry || !Scribe) return;

        // Stage A: On Summary Page, Auto-Submit when enabled (Enforces GATE 4 SERVER-STATUS AIRLOCK)
        if (currentPageMode === 'quiz-summary' && autoSubmit) {
          // GATE 4 AIRLOCK: Block blank/incomplete submissions at summary.php!
          if (Inspector && typeof Inspector.verifySummaryAllAnswered === 'function') {
            const summaryAudit = Inspector.verifySummaryAllAnswered(document);
            if (!summaryAudit.isAllAnswered) {
              const missingQs = summaryAudit.unansweredRows.map(r => `Q${r.questionNumber}`).join(', ');
              if (activeHud) {
                activeHud.setState('error', {
                  error: `Blank submission blocked! ${missingQs} marked "Not yet answered" on summary page. Return to attempt first.`
                });
              }
              return;
            }
          }

          if (activeHud) {
            activeHud.setState('submitting', { statusText: 'Auto-Submitting Quiz Summary...' });
          }
          await Sentry.sleep(800);
          const success = await Sentry.confirmSubmitAllModal(document);
          if (!success && activeHud) {
            activeHud.setState('idle', { statusText: 'Ready for Final Submission' });
          }
        }

        // Stage B: On Review Page, Auto-Advance to Next
        if (currentPageMode === 'quiz-review' && autoAdvance) {
          if (activeHud) {
            activeHud.setState('complete', { statusText: 'Quiz Completed! Advancing to next topic...' });
          }
          await Sentry.sleep(1500);
          await Sentry.clickFinishReview(document);
          if (Navigator) {
            await Sentry.sleep(800);
            Navigator.navigateToNextActivity(document);
          }
        }

        // Stage C: On Quiz View Page (/mod/quiz/view.php)
        if (currentPageMode === 'quiz-view' && autoAdvance) {
          const gradeInfo = (Scribe && typeof Scribe.extractQuizGrade === 'function')
            ? Scribe.extractQuizGrade(document)
            : { hasGrade: false, score: 0, total: 0, percentage: 0, isPerfect: false, gradeText: '' };
          const attemptsHistory = (Scribe && typeof Scribe.extractQuizAttemptsHistory === 'function')
            ? Scribe.extractQuizAttemptsHistory(document)
            : { isStagnant: false, consecutiveStagnantCount: 0, attempts: [] };
          const attemptBtn = Sentry && typeof Sentry.findAttemptOrReattemptButton === 'function'
            ? Sentry.findAttemptOrReattemptButton(document)
            : null;
          const stakes = (Inspector && typeof Inspector.getAssessmentStakes === 'function')
            ? Inspector.getAssessmentStakes(document)
            : { isHighStakes: false, attemptsAllowed: Infinity, attemptsUsed: 0, attemptsRemaining: Infinity, canSafelyAttempt: true };

          const currentQuizId = getQuizId(window.location.href);
          recordQuizOutcome(
            currentQuizId,
            gradeInfo,
            stakes.isHighStakes,
            attemptsHistory.lastAttempt,
            attemptsHistory.attempts ? attemptsHistory.attempts.length : null
          );

          // Subcase C0: High-Stakes Exhaustion Guard (All finite attempts used)
          if (stakes.isHighStakes && stakes.attemptsRemaining <= 0) {
            if (activeHud) {
              activeHud.setState('complete', { 
                statusText: `🛡️ Assessment Complete (${gradeInfo.gradeText || 'Final Grade Locked'})! All ${stakes.attemptsAllowed} attempts finished. Advancing...` 
              });
            }
            await Sentry.sleep(2200);
            if (Navigator) {
              Navigator.navigateToNextActivity(document);
            }
            return;
          }

          // Subcase C0.1: HIGH-STAKES PASSING SCORE SHIELD (The 90% / Passing Grade Protection)
          // INVIOLABLE LAW: If an exam has finite attempts (<= 3, e.g. Module Assessment or Graded Assessment),
          // and the score is already PASSING (score >= 50% or >= gradeToPass, such as 27/30),
          // AUTONOMOUS RE-ATTEMPTS ARE 100% PROHIBITED!
          // We must protect the student's passing score and remaining attempts at all costs!
          const isHighStakesPassing = stakes.isHighStakes && gradeInfo.hasGrade && (
            (gradeInfo.total > 0 && (gradeInfo.score / gradeInfo.total) >= 0.5) ||
            (stakes.gradeToPass && gradeInfo.score >= stakes.gradeToPass)
          );

          if (isHighStakesPassing) {
            if (activeHud) {
              activeHud.setState('idle', { 
                statusText: `🛡️ Highest Grade Banked (${gradeInfo.gradeText})! Auto-retry paused so you can advance or aim for 100%.`
              });
            }
            return; // STRICTLY STOP: Never auto-click attemptBtn on a passed high-stakes assessment!
          }

          // Subcase C0.5: STAGNATION / REGRESSION / CONSECUTIVE-ZERO CIRCUIT BREAKER (Unified via evaluatePauseState)
          const pauseState = evaluatePauseState(attemptsHistory, stakes);
          const {
            shouldPause,
            isStagnantScore,
            hasConsecutiveZeros,
            isMastermindDeltaTest,
            hasScoreRegressed
          } = pauseState;

          if (gradeInfo.hasGrade && !gradeInfo.isPerfect && shouldPause) {
            const latestScoreDisplay = attemptsHistory.lastAttempt ? attemptsHistory.lastAttempt.score : gradeInfo.score;
            const reason = stakes.isHighStakes
              ? `Stagnant Score`
              : hasScoreRegressed
                ? `Score Regressed (${attemptsHistory.bestScore}→${latestScoreDisplay})`
                : hasConsecutiveZeros
                  ? `${attemptsHistory.consecutiveZeroCount} consecutive 0% attempt(s)`
                  : isStagnantScore
                    ? `Stagnant Score (3 attempts unchanged)`
                    : `${attemptsHistory.attempts.length} attempts reached`;
            if (activeHud) {
              activeHud.setState('idle', { 
                statusText: `⚠️ Auto-Solve Paused: ${reason} (${gradeInfo.gradeText}). Manual review required — answers need correction.`
              });
            }
            // HALT automatic retry loop! Answers need manual review before retrying.
            return;
          }

          // Subcase C0.6: HIGH-STAKES ZERO AUTONOMOUS RE-ATTEMPT LOCKOUT
          // INVIOLABLE LAW: On finite-attempt exams (<= 3 attempts), the AI is STRICTLY FORBIDDEN from ever
          // auto-clicking 'Re-attempt quiz' on its own, regardless of score. The student MUST have 100% manual control!
          if (stakes.isHighStakes && gradeInfo.hasGrade && !gradeInfo.isPerfect) {
            if (activeHud) {
              activeHud.setState('idle', { 
                statusText: `🛡️ Assessment Score: ${gradeInfo.gradeText}. Auto-retry strictly disabled to protect finite attempts. You are in full control.`
              });
            }
            return; // STRICTLY STOP: Never auto-click attemptBtn on high-stakes assessments!
          }

          // Subcase C1: Imperfect Practice Quiz (Autonomous Mastermind Delta Solving on UNLIMITED practice attempts only)
          if (!stakes.isHighStakes && gradeInfo.hasGrade && !gradeInfo.isPerfect && attemptBtn && stakes.canSafelyAttempt) {
            const latestGradeScore = attemptsHistory.lastAttempt && typeof attemptsHistory.lastAttempt.score === 'number'
              ? attemptsHistory.lastAttempt.score
              : gradeInfo.score;
            const statusMsg = (isMastermindDeltaTest && hasScoreRegressed)
              ? `🧠 Mastermind AI: Delta isolated on Attempt 2 (${attemptsHistory.bestScore}→${latestGradeScore}). Launching Attempt 3 to lock 10/10!`
              : `🧠 Mastermind AI: Score is ${gradeInfo.gradeText}. Auto-Permuting Attempt ${attemptsHistory.attempts.length + 1} for 10/10...`;
            if (activeHud) {
              activeHud.setState('submitting', { 
                statusText: statusMsg
              });
            }
            await Sentry.sleep(1200);
            await Sentry.clickAttemptQuiz(document);
            return;
          }

          // Subcase C2: Perfect Quiz (100% full marks) -> Auto-Advance forward!
          if (gradeInfo.hasGrade && gradeInfo.isPerfect) {
            if (activeHud) {
              activeHud.setState('complete', { statusText: `Perfect Score (${gradeInfo.gradeText})! Advancing...` });
            }
            await Sentry.sleep(1200);
            if (Navigator) {
              Navigator.navigateToNextActivity(document);
            }
            return;
          }

          // Subcase C3: Fresh Unattempted Quiz -> Auto-Launch Attempt!
          // SAFETY LAW: On a finite-attempt high-stakes assessment we NEVER auto-click "Start attempt".
          // The student must start the attempt themselves so no attempts are consumed by accident.
          if (!gradeInfo.hasGrade && attemptBtn && stakes.canSafelyAttempt) {
            if (stakes.isHighStakes) {
              if (activeHud) {
                activeHud.setState('idle', {
                  statusText: `🛡️ High-Stakes Assessment ready. Click "Start Attempt" when you are ready — StudyPilot will fill every answer and pause before submitting.`
                });
              }
              return;
            }
            if (activeHud) {
              activeHud.setState('submitting', {
                statusText: 'Launching Quiz Attempt...'
              });
            }
            await Sentry.sleep(1200);
            await Sentry.clickAttemptQuiz(document);
            return;
          }
        }

        // Stage D: On Manual Completion Page (Live Class / Study Material), Auto-Mark Done & Advance
        if (Sentry && typeof Sentry.findMarkAsDoneButton === 'function' && autoAdvance && currentPageMode !== 'quiz-attempt' && currentPageMode !== 'quiz-summary') {
          const markDoneBtn = Sentry.findMarkAsDoneButton(document);
          if (markDoneBtn) {
            if (activeHud) {
              activeHud.setState('solving', { statusText: 'Marking topic as done...' });
            }
            await Sentry.clickMarkAsDone(document);
            if (activeHud) {
              activeHud.setState('complete', { statusText: 'Topic Done! Advancing to next activity...' });
            }
            await Sentry.sleep(1200);
            if (Navigator) {
              Navigator.navigateToNextActivity(document);
            }
            return;
          }
        }

        // Stage E: On Lecture Page (/mod/page/view.php), Live Class (/mod/googlemeet/), or Resource Page (/mod/resource/)
        if ((currentPageMode === 'lecture-page' || currentPageMode === 'live-class' || currentPageMode === 'resource-page') && autoAdvance) {
          if (activeHud) {
            activeHud.setState('complete', { 
              statusText: currentPageMode === 'live-class' 
                ? 'Live Class Attendance Recorded! Advancing to next activity...' 
                : 'Auto-Completed on Visit! Advancing to next activity...' 
            });
          }
          await Sentry.sleep(1500);
          if (Navigator) {
            Navigator.navigateToNextActivity(document);
          }
          return;
        }

        // Stage F: On Quiz Attempt Page (/mod/quiz/attempt.php) -> Auto-Solve Questions!
        if (currentPageMode === 'quiz-attempt' && autoAdvance && currentQuestions.length > 0 && !isSolving) {
          isSolving = true;
          try {
            if (activeHud) {
              activeHud.setState('solving', { statusText: `Auto-Solving ${currentQuestions.length} Questions...` });
            }
            await Sentry.sleep(800);
            await executeSwarmAutoSolve({
              preLocked: true,
              speedMode: (res && res.sp_speed_mode) || 'humanized',
              autoSubmit: autoSubmit,
              autoAdvance: autoAdvance,
              groqApiKey: res && res.sp_groq_key,
              geminiApiKey: res && res.sp_gemini_key,
              cerebrasApiKey: res && res.sp_cerebras_key
            });
          } catch (solveErr) {
            isSolving = false;
          }
          return;
        }

        // Stage G: Self-Healing Auto-Recovery on Process Attempt Error or Glitch Page
        if (currentPageMode === 'quiz-process-error' || (window.location.href.includes('processattempt.php') && document.title.toLowerCase().includes('error'))) {
          if (activeHud) {
            activeHud.setState('complete', { statusText: 'Quiz submitted! Auto-recovering to review...' });
          }
          await Sentry.sleep(1200);
          try {
            const urlParams = new URLSearchParams(window.location.search);
            const cmid = urlParams.get('cmid') || urlParams.get('id');
            if (cmid) {
              window.location.href = `https://amigo.amityonline.com/mod/quiz/view.php?id=${cmid}`;
              return;
            }
          } catch (e) {}

          if (Navigator) {
            Navigator.navigateToNextActivity(document);
          }
          return;
        }
      } catch (lifecycleErr) {
        console.error('[StudyPilot] Autonomous lifecycle error:', lifecycleErr);
      } finally {
        isLifecycleRunning = false;
      }
    });
  }

  // 4. Autonomous Swarm Execution for Quizzes
  async function executeSwarmAutoSolve(config = {}) {
    if ((!config.preLocked && isSolving) || currentQuestions.length === 0) return;
    isSolving = true;

    if (activeHud) {
      if (typeof activeHud.resetSolveState === 'function') {
        activeHud.resetSolveState();
      }
      activeHud.setState('solving', {
        total: currentQuestions.length,
        current: 0,
        statusText: 'Starting 5-Agent Proof Swarm...'
      });
    }

    const Scribe = window.StudyPilotScribe;
    const Scholar = window.StudyPilotScholar;
    const Auditor = window.StudyPilotAuditor;
    const Sentry = window.StudyPilotSentry;
    const Inspector = window.StudyPilotInspector;
    const Mastermind = window.StudyPilotMastermind;
    const speedMode = config.speedMode || 'humanized';

    // Hard dependency guard: a missing agent must fail loudly with a clear HUD message
    // instead of throwing an obscure "is not a function" mid-solve.
    if (!Scholar || typeof Scholar.solveQuestion !== 'function' ||
        !Auditor || typeof Auditor.auditAnswer !== 'function' ||
        !Sentry || typeof Sentry.actuateSelection !== 'function') {
      if (activeHud) {
        activeHud.setState('error', { error: 'StudyPilot agents failed to load. Reload the page and try again.' });
      }
      isSolving = false;
      return;
    }

    const stakes = (Inspector && typeof Inspector.getAssessmentStakes === 'function')
      ? Inspector.getAssessmentStakes(document)
      : { isHighStakes: false, attemptsAllowed: Infinity, attemptsUsed: 0, attemptsRemaining: Infinity, canSafelyAttempt: true };

    const isHighStakesAssessment = Boolean(stakes.isHighStakes);
    const allowAutoSubmit = Boolean(config.autoSubmit);

    const currentQuizId = getQuizId(window.location.href);
    const quizMemory = loadQuizMemory(currentQuizId);
    const pastAttempts = quizMemory.attempts || [];
    const lastAttemptSelections = pastAttempts.length > 0 ? pastAttempts[pastAttempts.length - 1].selections : null;

    try {
      // Phase 0: Textbook-First Knowledge Check + Fast Targeted AMIGO Section Sync (for Case Studies not in PDF)
      const bookStatus = await queryTextbookStatus(courseContext);
      let courseKnowledgeEntries = [];
      if (bookStatus && bookStatus.available && bookStatus.match) {
        if (activeHud && typeof activeHud.updateRagStatus === 'function') {
          activeHud.updateRagStatus({
            bookCode: bookStatus.match.code,
            bookPages: bookStatus.match.pageCount,
            cached: bookStatus.match.pageCount,
            total: bookStatus.match.pageCount,
            newlySynced: 0
          });
        }
        const sectionSync = await harvestMissingModuleLectures(Scribe, courseContext, curriculumPlan, window.location.href, { timeoutMs: 2500, onlyMatchingSection: true });
        courseKnowledgeEntries = (sectionSync && Array.isArray(sectionSync.entries) && sectionSync.entries.length > 0)
          ? sectionSync.entries
          : await loadCourseKnowledgeEntries(Scribe, courseContext);
      } else {
        if (activeHud) {
          activeHud.setState('solving', {
            total: currentQuestions.length,
            current: 0,
            statusText: 'Syncing module lectures into StudyPilot Knowledge Vault...'
          });
        }
        const syncStatus = await harvestMissingModuleLectures(Scribe, courseContext, curriculumPlan, window.location.href, { timeoutMs: 5000, waitExisting: true });
        if (activeHud && syncStatus && syncStatus.totalTargets > 0 && typeof activeHud.updateRagStatus === 'function') {
          activeHud.updateRagStatus({ cached: syncStatus.cachedCount, total: syncStatus.totalTargets, newlySynced: syncStatus.newlySynced });
        }
        courseKnowledgeEntries = (syncStatus && Array.isArray(syncStatus.entries) && syncStatus.entries.length > 0)
          ? syncStatus.entries
          : await loadCourseKnowledgeEntries(Scribe, courseContext);
      }

      const ragByQNum = {};
      const ragLengths = {};
      currentQuestions.forEach((q, idx) => {
        const qNum = String(q.questionNumber || idx + 1);
        const digest = retrieveLectureContextForQuestion(courseKnowledgeEntries, q, Scribe, courseContext, window.location.href);
        ragByQNum[qNum] = digest;
        ragLengths[qNum] = digest ? digest.length : 0;
      });

      // Also preserve imageUrls so Vision-solved questions don't get overwritten by pre-Vision blind Mastermind history
      const hasLegacyBlindImageHistory = currentQuestions.some((q, idx) => {
        if (!q || !Array.isArray(q.imageUrls) || q.imageUrls.length === 0) return false;
        const qNum = String(q.questionNumber || idx + 1);
        return pastAttempts.length > 0 && !pastAttempts.some(pa => pa && pa.selectionMeta && pa.selectionMeta[qNum] && pa.selectionMeta[qNum].usedVision);
      });
      const constraints = (Mastermind && typeof Mastermind.extractConstraints === 'function' && !stakes.isHighStakes && !hasLegacyBlindImageHistory)
        ? Mastermind.extractConstraints(currentQuestions, pastAttempts, currentQuizId)
        : { hasVaultOrPerfect: false, confirmedKeys: {}, eliminatedTexts: {} };

      const forensicPlan = (stakes.isHighStakes && Mastermind && typeof Mastermind.buildForensicDeltaPlan === 'function' && pastAttempts.length > 0)
        ? Mastermind.buildForensicDeltaPlan(currentQuestions, pastAttempts, ragLengths)
        : { active: false, missingGap: 0, immuneLocks: {}, priorByQNum: {}, suspectRanking: [] };

      const doesAuditMatchPrior = (q, aud, priorInfo) => {
        if (!aud || !priorInfo || !priorInfo.priorKey) return false;
        if (q.questionType === 'select') {
          if (!priorInfo.priorMatches || !aud.selectedMatches) return false;
          return (q.selectControls || []).every(sc => {
            const pVal = String(priorInfo.priorMatches[String(sc.index)] || '').toLowerCase().trim();
            const fVal = String(aud.selectedMatches[String(sc.index)] || '').toLowerCase().trim();
            return Boolean(pVal && fVal && pVal === fVal);
          });
        }
        if (q.questionType === 'text') {
          return String(aud.selectedKey || '').toLowerCase().trim() === String(priorInfo.priorKey || '').toLowerCase().trim();
        }
        if (q.isMultipleChoice && Array.isArray(aud.selectedKeys) && aud.selectedKeys.length > 0) {
          return aud.selectedKeys.map(k => String(k).toLowerCase().trim()).sort().join('+') === String(priorInfo.priorKey).toLowerCase().trim();
        }
        return String(aud.selectedKey || '').toLowerCase().trim() === String(priorInfo.priorKey).toLowerCase().trim();
      };

      const applyPriorPickAudit = (q, priorInfo, reasonNote) => {
        let resolvedKeys;
        let selectedKey = priorInfo.priorKey;
        if (q.isMultipleChoice && String(priorInfo.priorKey).includes('+')) {
          resolvedKeys = String(priorInfo.priorKey).split('+').map(k => k.trim()).filter(Boolean);
          selectedKey = resolvedKeys[0] || priorInfo.priorKey;
        }
        return {
          verified: true,
          selectedKey,
          selectedKeys: resolvedKeys,
          selectedMatches: (q.questionType === 'select' && priorInfo.priorMatches) ? priorInfo.priorMatches : undefined,
          alternateKey: priorInfo.priorMeta && priorInfo.priorMeta.alternateKey ? priorInfo.priorMeta.alternateKey : null,
          confidence: 0.96,
          juryQuality: (priorInfo.priorMeta && priorInfo.priorMeta.juryQuality) || 'cross-family',
          councilOutcome: 'delta-kept-prior',
          deltaTag: 'delta-kept-prior',
          reasoning: reasonNote || priorInfo.priorReasoning || `[Forensic Adjudicator: Verified Attempt 1 (${String(priorInfo.priorKey).toUpperCase()})]`,
          engine: `Forensic Confirmed`
        };
      };

      // Phase 1: Weight-First Parallel Blind Jury + Per-Question RAG + Adversarial Skeptic Critic
      const candidateAudits = new Array(currentQuestions.length);
      let upgradedDeltaCount = 0;
      const solveOrder = currentQuestions.map((q, idx) => ({
        idx,
        marks: Number(q && q.marks) || 1
      }));
      if (stakes.isHighStakes) {
        // Highest-mark questions execute FIRST so fresh Groq/Gemini Frontier quota protects 4-mark & 2-mark items!
        solveOrder.sort((a, b) => (b.marks - a.marks) || (a.idx - b.idx));
      }

      for (let step = 0; step < solveOrder.length; step++) {
        const i = solveOrder[step].idx;
        const q = currentQuestions[i];
        const qNum = String(q.questionNumber || i + 1);
        const lockedKey = constraints.confirmedKeys ? constraints.confirmedKeys[qNum] : null;

        if (lockedKey && (pastAttempts.length > 0 || constraints.hasVaultOrPerfect)) {
          candidateAudits[i] = {
            verified: true,
            selectedKey: lockedKey,
            alternateKey: null,
            confidence: 1.0,
            proofGrade: 'PROVEN',
            skepticStatus: 'confirmed',
            reasoning: `[Mastermind Pre-Lock: Verified answer (${lockedKey.toUpperCase()}) reused without wasting API quota]`,
            engine: 'Mastermind Lock'
          };
          continue;
        }

        if (forensicPlan.active && forensicPlan.immuneLocks && forensicPlan.immuneLocks[qNum]) {
          candidateAudits[i] = {
            proofGrade: 'PROVEN',
            skepticStatus: 'confirmed',
            ...forensicPlan.immuneLocks[qNum]
          };
          continue;
        }

        if (step > 0) {
          // Adaptive High-Stakes RPM pacing keeps Groq + Gemini cross-family across 17-30 Q assessments
          const paceMs = (stakes.isHighStakes && currentQuestions.length >= 10)
            ? Math.round(1500 + Math.random() * 500)
            : (stakes.isHighStakes ? Math.round(900 + Math.random() * 400) : Math.round(400 + Math.random() * 300));
          await new Promise(r => setTimeout(r, paceMs));
        }

        const qLectureContext = ragByQNum[qNum] || '';

        if (activeHud) {
          const ragTag = qLectureContext ? ' + RAG' : (bookStatus && bookStatus.available && bookStatus.match ? ` + ${bookStatus.match.code}` : '');
          activeHud.setState('solving', {
            total: currentQuestions.length,
            current: step + 1,
            questionNumber: q.questionNumber,
            statusText: `Solving Q${q.questionNumber} (${q.marks || 1}m)${ragTag}...`
          });
        }

        const prevChoice = lastAttemptSelections ? (lastAttemptSelections[q.questionNumber] || lastAttemptSelections[q.id]) : null;
        const isMultiMarkOrHighStakes = Boolean(stakes.isHighStakes || (q.marks && q.marks >= 2));
        const hasBookOrRag = Boolean(qLectureContext || (bookStatus && bookStatus.available));
        const shouldAutoSkeptic = Boolean(stakes.isHighStakes && ((q.marks && q.marks >= 2) || !hasBookOrRag));
        const qImages = await extractQuestionImagesBase64(q);
        const qForSolve = qImages.length > 0 ? { ...q, images: qImages } : q;
        const solvePayload = {
          ...config,
          lectureDigest: qLectureContext,
          excludedOptionTexts: (constraints.eliminatedTexts && constraints.eliminatedTexts[qNum]) || [],
          previousSelection: prevChoice,
          previousSelections: lastAttemptSelections,
          isRetry: pastAttempts.length > 0,
          isHighStakes: isMultiMarkOrHighStakes,
          runSkepticAudit: shouldAutoSkeptic,
          marks: q.marks || 1.0
        };
        let scholarAns = await Scholar.solveQuestion(qForSolve, courseContext, solvePayload);

        let audited = Auditor.auditAnswer(q, scholarAns, {
          questionNumber: q.questionNumber,
          previousSelection: prevChoice,
          isRetry: pastAttempts.length > 0
        });
        if (audited && qImages.length > 0) {
          audited.usedVision = true;
        }

        // Transient rate-limit / cooldown recovery: wait up to 2 passes (12s, then 18s) before aborting the assessment!
        const retryDelaysMs = [12000, 18000];
        for (let rIdx = 0; rIdx < retryDelaysMs.length && audited && audited.failed && /429|cooldown|unavailable|timeout/i.test(String(audited.error || audited.reasoning || '')); rIdx++) {
          const waitSec = Math.round(retryDelaysMs[rIdx] / 1000);
          if (activeHud) {
            activeHud.setState('solving', {
              total: currentQuestions.length,
              current: step + 1,
              questionNumber: q.questionNumber,
              statusText: `Rate-limit cooldown (${waitSec}s) — resuming Q${q.questionNumber}...`
            });
          }
          await new Promise(r => setTimeout(r, retryDelaysMs[rIdx]));
          scholarAns = await Scholar.solveQuestion(qForSolve, courseContext, solvePayload);
          audited = Auditor.auditAnswer(q, scholarAns, {
            questionNumber: q.questionNumber,
            previousSelection: prevChoice,
            isRetry: pastAttempts.length > 0
          });
          if (audited && qImages.length > 0) {
            audited.usedVision = true;
          }
        }

        // CRITICAL SAFETY LAW: Never silently guess 'a' or submit when AI Cascade failed completely!
        if (audited && audited.failed) {
          throw new Error(audited.error || audited.reasoning || `AI Council failed on Q${q.questionNumber}. Check API keys/network.`);
        }

        // If a High-Stakes 1-mark question degraded to Same-Family or Single-Frontier without Skeptic, escalate to Agent 3 Skeptic AI
        if (stakes.isHighStakes &&
            (audited.juryQuality === 'same-family' || audited.juryQuality === 'single-frontier') &&
            (!audited.skepticStatus || audited.skepticStatus === 'not-run') &&
            typeof Auditor.runAdversarialSkepticReview === 'function') {
          audited = await Auditor.runAdversarialSkepticReview(q, courseContext, audited, qLectureContext, config);
        }

        // Forensic Diff Adjudication on sub-100% Attempt 2+ when Fresh Solve differs from Attempt 1
        if (forensicPlan.active && forensicPlan.priorByQNum && forensicPlan.priorByQNum[qNum]) {
          const priorInfo = forensicPlan.priorByQNum[qNum];
          if (priorInfo.priorKey && !doesAuditMatchPrior(q, audited, priorInfo) && typeof Scholar.auditDeltaCandidates === 'function') {
            const adj = await Scholar.auditDeltaCandidates({
              mode: 'adjudicate-diff',
              question: q,
              courseContext,
              lectureDigest: qLectureContext,
              priorPick: {
                key: priorInfo.priorKey,
                text: priorInfo.priorText,
                matches: priorInfo.priorMatches,
                reasoning: priorInfo.priorReasoning
              },
              freshAudit: audited,
              missingGap: forensicPlan.missingGap,
              config
            });
            if (adj && adj.action === 'keep_prior') {
              audited = applyPriorPickAudit(q, priorInfo, adj.reasoning);
            } else {
              upgradedDeltaCount++;
              audited.deltaTag = 'delta-upgraded';
              audited.engine = `⚡ Upgrade (${String(priorInfo.priorKey).toUpperCase()}→${String(audited.selectedKey || '').toUpperCase()}) • ${audited.engine}`;
            }
          } else if (priorInfo.priorKey) {
            audited.deltaTag = 'delta-confirmed';
          }
        }

        candidateAudits[i] = audited;
      }

      // Phase 1B: Zero-Diff Contrarian Falsifier Guard (Never blindly resubmit exact sub-100% Attempt 1 clone!)
      if (forensicPlan.active && upgradedDeltaCount === 0 && Array.isArray(forensicPlan.suspectRanking) && forensicPlan.suspectRanking.length > 0 && typeof Scholar.auditDeltaCandidates === 'function') {
        const topSuspects = forensicPlan.suspectRanking.slice(0, 5);
        let recoveredMarksEstimate = 0;
        for (const sus of topSuspects) {
          if (recoveredMarksEstimate >= forensicPlan.missingGap) break;
          const idx = currentQuestions.findIndex((q, qi) => String(q.questionNumber || qi + 1) === sus.qNum);
          if (idx === -1) continue;
          const q = currentQuestions[idx];
          const qLectureContext = ragByQNum[sus.qNum] || '';
          if (activeHud) {
            activeHud.setState('solving', {
              total: currentQuestions.length,
              current: idx + 1,
              questionNumber: q.questionNumber,
              statusText: `🔍 Contrarian Stress-Audit Q${q.questionNumber} (isolating missing ${forensicPlan.missingGap} marks)...`
            });
          }
          const probe = await Scholar.auditDeltaCandidates({
            mode: 'contrarian-probe',
            question: q,
            courseContext,
            lectureDigest: qLectureContext,
            priorPick: {
              key: sus.priorKey,
              text: sus.priorText,
              matches: sus.priorMatches,
              reasoning: sus.priorReasoning
            },
            missingGap: forensicPlan.missingGap,
            config
          });
          if (probe && probe.contradicted && probe.selectedKey) {
            const altAudit = Auditor.auditAnswer(q, probe, { questionNumber: q.questionNumber, isRetry: true });
            if (altAudit && !altAudit.failed && !doesAuditMatchPrior(q, altAudit, sus)) {
              altAudit.deltaTag = 'contrarian-upgrade';
              altAudit.engine = `⚡ Contrarian Flip (${String(sus.priorKey).toUpperCase()}→${String(altAudit.selectedKey || '').toUpperCase()})`;
              candidateAudits[idx] = altAudit;
              recoveredMarksEstimate += (sus.marks || 1);
            }
          }
        }
      }

      // Phase 2: Autonomous Mastermind CSP Permutation Engine (Practice Quizzes)
      // Skip Mastermind overwrite when a question has diagram images whose prior attempts were pre-Vision blind guesses
      let finalAudits = candidateAudits;
      if (Mastermind && typeof Mastermind.deduceNextVector === 'function' && !stakes.isHighStakes && !hasLegacyBlindImageHistory) {
        const mastermindPlan = Mastermind.deduceNextVector(currentQuestions, candidateAudits, pastAttempts, currentQuizId);
        if (mastermindPlan && mastermindPlan.applied) {
          finalAudits = mastermindPlan.resolvedAudits;
          console.log('[StudyPilot Mastermind] Applied CSP Delta Vector:', mastermindPlan);
          if (activeHud) {
            activeHud.setState('solving', {
              statusText: `🧠 Mastermind AI: ${mastermindPlan.notes || 'Applied optimal CSP delta vector'}`
            });
          }
        }
      } else if (Auditor && typeof Auditor.resolveVectorCollision === 'function' && pastAttempts.length > 0 && !stakes.isHighStakes) {
        const collision = Auditor.resolveVectorCollision(currentQuestions, candidateAudits, pastAttempts);
        if (collision.collisionDetected) {
          finalAudits = collision.resolvedResults;
          console.log('[StudyPilot Swarm] Resolved vector collision against prior attempts:', collision);
        }
      }

      // Phase 3: Sentry actuates each question's final selection with strict return verification
      for (let i = 0; i < currentQuestions.length; i++) {
        const q = currentQuestions[i];
        const consensus = finalAudits[i];

        if (!consensus || !consensus.selectedKey) {
          console.warn(`[StudyPilot] Skipping Q${q.questionNumber}: no selectable option key.`);
          if (activeHud) {
            activeHud.addSolvedLog({
              questionNumber: q.questionNumber,
              questionDomId: q.id,
              selectedKey: 'SKIP',
              proofGrade: 'NEEDS_REVIEW',
              reasoning: (consensus && consensus.reasoning) || 'No answer options could be parsed for this question.',
              engine: 'Auditor Safety Guard'
            });
          }
          continue;
        }

        const displayKey = (q.isMultipleChoice && Array.isArray(consensus.selectedKeys) && consensus.selectedKeys.length > 0)
          ? consensus.selectedKeys.map(k => String(k).toUpperCase()).join('+')
          : String(consensus.selectedKey).toUpperCase();
        if (activeHud) {
          activeHud.setState('solving', {
            total: currentQuestions.length,
            current: i + 1,
            questionNumber: q.questionNumber,
            statusText: `Agent 4 (Sentry) selecting (${displayKey})...`
          });
        }
        const actuatedOk = await Sentry.actuateSelection(q, consensus, speedMode);
        if (!actuatedOk) {
          console.warn(`[Sentry] Actuation returned false on Q${q.questionNumber}; Inspector gate will block or recover.`);
        }

        if (activeHud) {
          activeHud.addSolvedLog({
            questionNumber: q.questionNumber,
            questionDomId: q.id,
            marks: q.marks || 1,
            selectedKey: actuatedOk ? displayKey : `${displayKey} (ERR)`,
            reasoning: consensus.reasoning,
            engine: consensus.engine,
            proofGrade: consensus.proofGrade || 'VERIFIED',
            lectureQuote: consensus.lectureQuote || '',
            lectureQuoteVerified: Boolean(consensus.lectureQuoteVerified),
            textbookPage: consensus.textbookPage || null,
            skepticStatus: consensus.skepticStatus || 'not-run',
            skepticNotes: consensus.skepticNotes || ''
          });
        }
      }

      // Save current attempt selections + content-addressed option texts (shared builder across Phase 3 & Inspector recovery)
      const buildSelectionRecord = (q, aud, fallbackIdx) => {
        const key = q.questionNumber || q.id || String(fallbackIdx + 1);
        const multiKeys = (q.isMultipleChoice && Array.isArray(aud.selectedKeys) && aud.selectedKeys.length > 0)
          ? aud.selectedKeys.map(k => String(k).toLowerCase().trim())
          : null;
        const chosenKey = multiKeys ? multiKeys.join('+') : aud.selectedKey;
        let selectedText = '';
        if (multiKeys && Array.isArray(q.options)) {
          selectedText = multiKeys
            .map(mk => q.options.find(o => o.key.toLowerCase() === mk)?.cleanText || '')
            .filter(Boolean)
            .join(' | ');
        } else if (Array.isArray(q.options) && aud.selectedKey) {
          const matchedOpt = q.options.find(o => o.key.toLowerCase() === String(aud.selectedKey).toLowerCase());
          selectedText = matchedOpt ? matchedOpt.cleanText : '';
        }
        return {
          key,
          chosenKey: chosenKey || null,
          meta: {
            questionSig: (Mastermind && typeof Mastermind.buildQuestionSig === 'function') ? Mastermind.buildQuestionSig(q) : (q.questionSig || ''),
            marks: Number(q.marks) || 1,
            selectedKey: chosenKey || null,
            selectedKeys: multiKeys || undefined,
            selectedMatches: (q.questionType === 'select' && aud.selectedMatches) ? aud.selectedMatches : undefined,
            selectedText,
            juryQuality: aud.juryQuality || undefined,
            councilOutcome: aud.councilOutcome || undefined,
            confidence: typeof aud.confidence === 'number' ? aud.confidence : undefined,
            proofGrade: aud.proofGrade || undefined,
            skepticStatus: aud.skepticStatus || undefined,
            lectureQuoteVerified: Boolean(aud.lectureQuoteVerified),
            usedVision: Boolean(aud.usedVision),
            ragChars: Number(ragLengths[String(q.questionNumber || fallbackIdx + 1)] || 0),
            reasoning: aud.reasoning ? String(aud.reasoning).slice(0, 320) : undefined,
            alternateKey: aud.alternateKey || undefined
          }
        };
      };

      const currentSelections = {};
      const currentSelectionMeta = {};
      currentQuestions.forEach((q, idx) => {
        const rec = buildSelectionRecord(q, finalAudits[idx], idx);
        currentSelections[rec.key] = rec.chosenKey;
        currentSelectionMeta[rec.key] = rec.meta;
      });
      saveQuizSelections(currentQuizId, currentSelections, currentSelectionMeta, pastAttempts.length + 1);
      lastSolveState = {
        quizId: currentQuizId,
        questions: currentQuestions,
        audits: finalAudits,
        ragByQNum,
        ragLengths,
        selections: currentSelections,
        selectionMeta: currentSelectionMeta,
        pastAttemptsCount: pastAttempts.length + 1,
        stakes,
        config,
        buildSelectionRecord
      };

      // Step 3.5: Agent 6 (The Inspector) Pre-Submission Real Radio/Input Verification
      const InspectorAudit = window.StudyPilotInspector;
      if (InspectorAudit && typeof InspectorAudit.verifyAllQuestionsAttempted === 'function') {
        const audit = InspectorAudit.verifyAllQuestionsAttempted(document);
        if (!audit.isAllAttempted) {
          console.warn(`[Inspector] HALT: ${audit.unattemptedCount} unanswered questions detected!`, audit.unattemptedQuestions);
          if (activeHud) {
            activeHud.setState('solving', {
              statusText: `🚨 Inspector Alert: Q${audit.unattemptedQuestions.map(u => u.questionNumber).join(', ')} missing! Re-solving...`
            });
          }
          // Re-parse the live DOM once so genuinely lazy-loaded questions can be recovered
          // instead of silently skipped.
          let freshParsedQuestions = null;
          for (const missing of audit.unattemptedQuestions) {
            let parsedQ = currentQuestions.find(cq => String(cq.questionNumber) === String(missing.questionNumber)) || null;

            if (!parsedQ && Scribe && typeof Scribe.parseMoodleQuestions === 'function') {
              if (!freshParsedQuestions) {
                const fresh = Scribe.parseMoodleQuestions(document);
                freshParsedQuestions = (fresh && fresh.questions) || [];
              }
              parsedQ = freshParsedQuestions.find(cq => String(cq.questionNumber) === String(missing.questionNumber)) || null;
            }

            if (!parsedQ || (parsedQ.questionType !== 'text' && parsedQ.questionType !== 'select' && (!parsedQ.options || parsedQ.options.length === 0))) {
              console.warn(`[Inspector] Q${missing.questionNumber} could not be parsed; leaving it for manual review.`);
              continue;
            }

            const isMissingMultiMarkOrHighStakes = Boolean(stakes.isHighStakes || (parsedQ.marks && parsedQ.marks >= 2));
            const missingLectureCtx = retrieveLectureContextForQuestion(courseKnowledgeEntries, parsedQ, Scribe, courseContext, window.location.href);
            ragLengths[String(parsedQ.questionNumber || missing.questionNumber)] = missingLectureCtx ? missingLectureCtx.length : 0;
            const scholarAns = await Scholar.solveQuestion(parsedQ, courseContext, {
              ...config,
              lectureDigest: missingLectureCtx,
              isHighStakes: isMissingMultiMarkOrHighStakes,
              marks: parsedQ.marks || 1.0
            });
            const consensus = Auditor.auditAnswer(parsedQ, scholarAns);
            if (!consensus || consensus.failed || !consensus.selectedKey) {
              console.warn(`[Inspector] Q${missing.questionNumber} audit returned no selectable key; leaving blank.`);
              continue;
            }
            const recoveryOk = await Sentry.actuateSelection(parsedQ, consensus, speedMode);
            if (recoveryOk) {
              const targetIdx = currentQuestions.findIndex(cq => String(cq.questionNumber) === String(parsedQ.questionNumber));
              if (targetIdx !== -1) finalAudits[targetIdx] = consensus;
              const rec = buildSelectionRecord(parsedQ, consensus, (missing.questionNumber || 1) - 1);
              currentSelections[rec.key] = rec.chosenKey;
              currentSelectionMeta[rec.key] = rec.meta;
              if (activeHud && typeof activeHud.updateSolvedLog === 'function') {
                const disp = (parsedQ.isMultipleChoice && Array.isArray(consensus.selectedKeys) && consensus.selectedKeys.length > 0)
                  ? consensus.selectedKeys.map(k => String(k).toUpperCase()).join('+')
                  : String(consensus.selectedKey).toUpperCase();
                activeHud.updateSolvedLog(parsedQ.questionNumber, {
                  selectedKey: disp,
                  reasoning: consensus.reasoning,
                  engine: consensus.engine,
                  proofGrade: consensus.proofGrade || 'VERIFIED',
                  lectureQuote: consensus.lectureQuote || '',
                  lectureQuoteVerified: Boolean(consensus.lectureQuoteVerified),
                  textbookPage: consensus.textbookPage || null
                });
              }
            }
          }
          saveQuizSelections(currentQuizId, currentSelections, currentSelectionMeta, pastAttempts.length + 1);
          const reAudit = InspectorAudit.verifyAllQuestionsAttempted(document);
          if (!reAudit.isAllAttempted) {
            throw new Error(`Inspector Security Block: Q${reAudit.unattemptedQuestions.map(u => u.questionNumber).join(', ')} unselected. Auto-submission halted.`);
          }
        }
      }

      // Step 4: Auto-Submit if enabled (protected by Inspector Gate 1 & Gate 4 airlocks)
      if (allowAutoSubmit) {
        if (activeHud) {
          activeHud.setState('submitting', {
            statusText: 'Agent 4 (Sentry) finishing attempt...'
          });
        }
        await Sentry.clickNextOrFinish(document);
      }

      if (activeHud) {
        if (typeof activeHud.updateAssuranceReport === 'function' && Auditor && typeof Auditor.summarizeAssuranceReport === 'function') {
          activeHud.updateAssuranceReport(Auditor.summarizeAssuranceReport(finalAudits, currentQuestions));
        }
        if (isHighStakesAssessment && !allowAutoSubmit) {
          activeHud.setState('idle', {
            total: currentQuestions.length,
            statusText: `🛡️ All ${currentQuestions.length} answers filled. Auto-submit is disabled — check any amber cards below, then click "Finish attempt" yourself.`
          });
        } else {
          activeHud.setState('complete', {
            total: currentQuestions.length,
            statusText: `Completed ${currentQuestions.length}/${currentQuestions.length} questions!`
          });
        }
      }
    } catch (err) {
      console.error('[StudyPilot] Swarm execution error:', err);
      if (activeHud) {
        activeHud.setState('error', { error: err.message || 'Error occurred while solving' });
      }
    } finally {
      isSolving = false;
    }
  }

  // 5. Lecture & Navigation Helpers
  async function completeVideoAndNext() {
    if (isNavigating) return;
    isNavigating = true;
    const Sentry = window.StudyPilotSentry;
    const Navigator = window.StudyPilotNavigator;

    if (activeHud) {
      activeHud.setState('submitting', { statusText: 'Completing lecture video...' });
    }

    if (Sentry) {
      await Sentry.completeLectureVideo(document);
    }

    if (activeHud) {
      activeHud.setState('submitting', { statusText: 'Video complete! Advancing...' });
    }

    if (Navigator) {
      setTimeout(() => {
        isNavigating = false;
        Navigator.navigateToNextActivity(document);
      }, 800);
    } else {
      isNavigating = false;
    }
  }

  async function markDoneAndNext() {
    if (isNavigating) return;
    isNavigating = true;
    const Sentry = window.StudyPilotSentry;
    const Navigator = window.StudyPilotNavigator;

    if (activeHud) {
      activeHud.setState('submitting', { statusText: 'Marking topic as done...' });
    }

    if (Sentry && typeof Sentry.clickMarkAsDone === 'function') {
      await Sentry.clickMarkAsDone(document);
    }

    if (activeHud) {
      activeHud.setState('submitting', { statusText: 'Topic Done! Advancing...' });
    }

    if (Navigator) {
      setTimeout(() => {
        isNavigating = false;
        Navigator.navigateToNextActivity(document);
      }, 800);
    } else {
      isNavigating = false;
    }
  }

  function navigateNext() {
    const qid = getQuizId(window.location.href);
    if (qid && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`sp_quiz_outcome_${qid}`);
        if (raw) {
          const outcome = JSON.parse(raw);
          outcome.accepted = true;
          localStorage.setItem(`sp_quiz_outcome_${qid}`, JSON.stringify(outcome));
        } else {
          localStorage.setItem(`sp_quiz_outcome_${qid}`, JSON.stringify({ accepted: true, timestamp: Date.now() }));
        }
      } catch (e) {}
    }
    const Navigator = window.StudyPilotNavigator;
    if (Navigator) {
      Navigator.navigateToNextActivity(document);
    }
  }

  async function submitSummary() {
    const Sentry = window.StudyPilotSentry;
    if (Sentry) {
      if (activeHud) {
        activeHud.setState('submitting', { statusText: 'Submitting all and finishing...' });
      }
      const success = await Sentry.confirmSubmitAllModal(document);
      if (!success && activeHud) {
        activeHud.setState('idle', { statusText: 'Ready for Final Submission' });
      }
    }
  }

  async function attemptQuiz() {
    const Sentry = window.StudyPilotSentry;
    if (Sentry) {
      if (activeHud) {
        activeHud.setState('submitting', { statusText: 'Launching quiz attempt...' });
      }
      const launched = await Sentry.clickAttemptQuiz(document);
      if (!launched && activeHud) {
        activeHud.setState('idle', { statusText: 'Ready to launch attempt.' });
      }
    }
  }

  // 6. Message Listener from Background & Popup
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'TOGGLE_HUD') {
      toggleStudyPilotHUD(request.forceOpen === true);
      sendResponse({ status: 'ok' });
      return false;
    }

    if (request.action === 'SHOW_HUD') {
      toggleStudyPilotHUD(true);
      sendResponse({ status: 'shown' });
      return false;
    }

    if (request.action === 'TRIGGER_AUTO_SOLVE') {
      executeSwarmAutoSolve(request.config || {});
      sendResponse({ status: 'started' });
      return false;
    }

    if (request.action === 'SCAN_QUESTIONS') {
      scanCurrentPage({ runLifecycle: false });
      sendResponse({
        courseTitle: courseContext,
        questionsCount: currentQuestions.length,
        pageMode: currentPageMode,
        nextActivityTitle: curriculumPlan.nextItem ? curriculumPlan.nextItem.title : ''
      });
      return false;
    }
  });

  // Auto-scan and auto-mount HUD on page load + bfcache + Moodle modal updates
  setTimeout(() => {
    toggleStudyPilotHUD(true);
  }, 250);

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pageshow', (e) => {
      if (e && e.persisted && !isSolving) {
        scanCurrentPage({ runLifecycle: true });
      }
    });
  }

  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    let domRescanTimer = null;
    const observer = new MutationObserver((mutations) => {
      if (isSolving) return;
      const relevant = mutations.some((m) =>
        Array.from(m.addedNodes || []).some((n) => n && n.nodeType === 1 && n.id !== 'studypilot-root' && (
          (n.classList && (n.classList.contains('modal') || n.classList.contains('moodle-dialogue') || n.classList.contains('que'))) ||
          (typeof n.querySelector === 'function' && n.querySelector('.modal.show, .moodle-dialogue, .que'))
        ))
      );
      if (!relevant) return;
      if (domRescanTimer) clearTimeout(domRescanTimer);
      domRescanTimer = setTimeout(() => {
        if (!isSolving) scanCurrentPage({ runLifecycle: false });
      }, 300);
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  async function reAuditSingleQuestion(questionNumber) {
    if (isSolving || !lastSolveState || !Array.isArray(lastSolveState.questions)) return null;
    const solveSnapshot = lastSolveState;
    const idx = solveSnapshot.questions.findIndex(q => String(q.questionNumber) === String(questionNumber));
    if (idx === -1) return null;

    const q = solveSnapshot.questions[idx];
    const qNum = String(q.questionNumber || idx + 1);
    if (reauditingQuestions.has(qNum)) return null;
    reauditingQuestions.add(qNum);
    const Scholar = window.StudyPilotScholar;
    const Auditor = window.StudyPilotAuditor;
    const Sentry = window.StudyPilotSentry;
    if (!Scholar || !Auditor || !Sentry) {
      reauditingQuestions.delete(qNum);
      return null;
    }

    const currentAudit = solveSnapshot.audits[idx];
    const lectureCtx = (solveSnapshot.ragByQNum && solveSnapshot.ragByQNum[qNum]) || '';
    if (activeHud && typeof activeHud.updateSolvedLog === 'function') {
      activeHud.updateSolvedLog(questionNumber, { reauditing: true });
    }

    try {
      const refreshed = (typeof Scholar.challengeAnswerWithSkeptic === 'function')
        ? await Scholar.challengeAnswerWithSkeptic({
            question: q,
            courseContext,
            candidate: currentAudit,
            lectureDigest: lectureCtx,
            config: solveSnapshot.config || {}
          })
        : null;

      if (isSolving || lastSolveState !== solveSnapshot) return null;

      let nextAudit = currentAudit;
      if (refreshed && !refreshed.failed) {
        const checked = Auditor.auditAnswer(q, refreshed);
        if (checked && !checked.failed) nextAudit = checked;
      }

      const speedMode = (solveSnapshot.config && solveSnapshot.config.speedMode) || 'humanized';
      const actuatedOk = await Sentry.actuateSelection(q, nextAudit, speedMode);
      solveSnapshot.audits[idx] = nextAudit;

      if (typeof solveSnapshot.buildSelectionRecord === 'function') {
        const rec = solveSnapshot.buildSelectionRecord(q, nextAudit, idx);
        solveSnapshot.selections[rec.key] = rec.chosenKey;
        solveSnapshot.selectionMeta[rec.key] = rec.meta;
        saveQuizSelections(solveSnapshot.quizId, solveSnapshot.selections, solveSnapshot.selectionMeta, solveSnapshot.pastAttemptsCount);
      }

      const displayKey = (q.isMultipleChoice && Array.isArray(nextAudit.selectedKeys) && nextAudit.selectedKeys.length > 0)
        ? nextAudit.selectedKeys.map(k => String(k).toUpperCase()).join('+')
        : String(nextAudit.selectedKey || '').toUpperCase();

      if (activeHud && typeof activeHud.updateSolvedLog === 'function') {
        activeHud.updateSolvedLog(questionNumber, {
          reauditing: false,
          selectedKey: actuatedOk ? displayKey : `${displayKey} (ERR)`,
          reasoning: nextAudit.reasoning,
          engine: nextAudit.engine,
          proofGrade: nextAudit.proofGrade || 'VERIFIED',
          lectureQuote: nextAudit.lectureQuote || '',
          lectureQuoteVerified: Boolean(nextAudit.lectureQuoteVerified),
          textbookPage: nextAudit.textbookPage || null,
          skepticStatus: nextAudit.skepticStatus || 'not-run',
          skepticNotes: nextAudit.skepticNotes || ''
        });
      }
      if (activeHud && typeof activeHud.updateAssuranceReport === 'function' && typeof Auditor.summarizeAssuranceReport === 'function') {
        activeHud.updateAssuranceReport(Auditor.summarizeAssuranceReport(solveSnapshot.audits, solveSnapshot.questions));
      }
      return nextAudit;
    } catch (e) {
      if (activeHud && typeof activeHud.updateSolvedLog === 'function') {
        activeHud.updateSolvedLog(questionNumber, { reauditing: false });
      }
      return null;
    } finally {
      reauditingQuestions.delete(qNum);
    }
  }

  // Global test bridge
  window.__STUDYPILOT_TOGGLE_HUD__ = toggleStudyPilotHUD;
  window.__STUDYPILOT_AUTO_SOLVE__ = executeSwarmAutoSolve;
  window.__STUDYPILOT_SCAN__ = scanCurrentPage;
  window.__STUDYPILOT_COMPLETE_VIDEO__ = completeVideoAndNext;
  window.__STUDYPILOT_MARK_DONE__ = markDoneAndNext;
  window.__STUDYPILOT_NAVIGATE_NEXT__ = navigateNext;
  window.__STUDYPILOT_SUBMIT_SUMMARY__ = submitSummary;
  window.__STUDYPILOT_ATTEMPT_QUIZ__ = attemptQuiz;
  window.__STUDYPILOT_REAUDIT_QUESTION__ = reAuditSingleQuestion;
})();
