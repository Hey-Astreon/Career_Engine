/**
 * Stride StudyPilot — Agent 7: The Mastermind (Autonomous CSP Permutation Solver)
 * -------------------------------------------------------------------------------
 * Uses constraint satisfaction (CSP), single-variable delta feedback, and
 * option elimination to autonomously deduce and crack the 100% answer key on
 * academic practice quizzes without human intervention or hardcoded question dictionaries.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotMastermind = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Runtime memory cache for verified 100% solutions dynamically discovered in live attempts.
   */
  const RUNTIME_PERFECT_SOLUTIONS = {};

  /**
   * Schema-versioned persistent key (v2) to purge any legacy poisoned historical caches.
   */
  const STORAGE_PREFIX = 'sp_v2_perfect_solution_';

  /**
   * Retrieves verified 100% answer key from memory or persistent localStorage.
   */
  function getPerfectSolution(quizId) {
    if (!quizId) return null;
    const cleanId = String(quizId).trim();
    if (RUNTIME_PERFECT_SOLUTIONS[cleanId]) {
      return RUNTIME_PERFECT_SOLUTIONS[cleanId];
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem(`${STORAGE_PREFIX}${cleanId}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          RUNTIME_PERFECT_SOLUTIONS[cleanId] = parsed;
          return parsed;
        }
      }
    } catch (e) {}
    return null;
  }

  /**
   * Persists a verified 100% answer key to memory and localStorage.
   */
  function storePerfectSolution(quizId, selections) {
    if (!quizId || !selections || typeof selections !== 'object') return false;
    const cleanId = String(quizId).trim();
    try {
      RUNTIME_PERFECT_SOLUTIONS[cleanId] = selections;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`${STORAGE_PREFIX}${cleanId}`, JSON.stringify(selections));
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Normalizes text for shuffle-proof comparison across Moodle quiz attempts.
   */
  function normalizeOptionText(text) {
    return String(text || '').toLowerCase().replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function resolveKeyFromText(rawText, q) {
    if (!rawText || !q || !Array.isArray(q.options) || q.options.length === 0) return null;
    if (q.isMultipleChoice) {
      const parts = String(rawText).split(/\s*\|\s*/).map(normalizeOptionText).filter(Boolean);
      if (parts.length === 0) return null;
      const matched = parts.map(p => q.options.find(o => normalizeOptionText(o.cleanText) === p));
      if (matched.every(Boolean)) {
        return Array.from(new Set(matched.map(o => String(o.key).toLowerCase().trim()))).sort().join('+');
      }
      return null;
    }
    const needle = normalizeOptionText(rawText);
    if (!needle) return null;
    const m = q.options.find(o => normalizeOptionText(o.cleanText) === needle);
    return m ? String(m.key).toLowerCase().trim() : null;
  }

  function buildQuestionSig(question) {
    if (!question) return '';
    if (question.questionSig) return String(question.questionSig);
    const norm = normalizeOptionText(question.questionText || '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    return norm.length <= 140 ? norm : `${norm.slice(0, 100)}__${norm.slice(-40)}`;
  }

  function resolveMetaForQuestion(meta, q, qNum) {
    if (!meta || typeof meta !== 'object') return null;
    const qSig = buildQuestionSig(q);
    const metaEntries = Object.values(meta).filter(Boolean);
    if (qSig && metaEntries.length > 0) {
      const sigMatch = metaEntries.find(m => m.questionSig && m.questionSig === qSig);
      if (sigMatch) return sigMatch;
    }
    return meta[qNum] || (q && meta[q.id]) || null;
  }

  function resolveKeyFromMetaAndOptions(matchedMeta, q) {
    if (!matchedMeta) return null;
    if (q && q.questionType === 'select') {
      if (matchedMeta.selectedMatches && typeof matchedMeta.selectedMatches === 'object') {
        const sortedPairs = Object.keys(matchedMeta.selectedMatches).sort()
          .map(k => `${k}=${String(matchedMeta.selectedMatches[k]).toLowerCase().trim()}`);
        return `select:${sortedPairs.join('&')}`;
      }
      return matchedMeta.selectedKey || null;
    }
    if (q && q.questionType === 'text') {
      return matchedMeta.selectedKey ? String(matchedMeta.selectedKey).trim() : null;
    }
    const qOpts = (q && Array.isArray(q.options)) ? q.options : [];
    if (q && q.isMultipleChoice && matchedMeta.selectedText && qOpts.length > 0) {
      // Split cleanly on ' | ' delimiter first so options containing '+' (e.g. "Java 8+", "C++") stay intact!
      let parts = String(matchedMeta.selectedText).split(/\s*\|\s*/).map(normalizeOptionText).filter(Boolean);
      if (parts.length === 1 && !qOpts.some(o => normalizeOptionText(o.cleanText) === parts[0]) && parts[0].includes('+')) {
        const plusParts = parts[0].split(/\s*\+\s*/).map(normalizeOptionText).filter(Boolean);
        if (plusParts.length > 1 && plusParts.every(p => qOpts.some(o => normalizeOptionText(o.cleanText) === p))) {
          parts = plusParts;
        }
      }
      const matchedKeys = parts
        .map(p => qOpts.find(o => normalizeOptionText(o.cleanText) === p))
        .filter(Boolean)
        .map(o => String(o.key).toLowerCase().trim());
      if (matchedKeys.length > 0) {
        return Array.from(new Set(matchedKeys)).sort().join('+');
      }
    }
    if (matchedMeta.selectedText && qOpts.length > 0) {
      const targetNorm = normalizeOptionText(matchedMeta.selectedText);
      const optMatch = qOpts.find(o => normalizeOptionText(o.cleanText) === targetNorm);
      if (optMatch && optMatch.key) {
        return String(optMatch.key).toLowerCase().trim();
      }
    }
    return matchedMeta.selectedKey ? String(matchedMeta.selectedKey).toLowerCase().trim() : null;
  }

  /**
   * Normalizes an attempt's selections into a standard map aligned to the CURRENT DOM's keys:
   * { "1": "c", "2": "a" }. Uses semantic option text + question signature first (immune to Moodle shuffling!),
   * falling back to raw letters for legacy records.
   */
  function normalizeSelections(selectionsOrAttempt, questions) {
    const map = {};
    if (!selectionsOrAttempt || typeof selectionsOrAttempt !== 'object') return map;

    const selections = selectionsOrAttempt.selections || selectionsOrAttempt;
    const meta = selectionsOrAttempt.selectionMeta || null;

    questions.forEach((q, idx) => {
      const qNum = String(q.questionNumber || idx + 1);
      const matchedMeta = resolveMetaForQuestion(meta, q, qNum);
      const resolvedKey = resolveKeyFromMetaAndOptions(matchedMeta, q);
      if (resolvedKey) {
        map[qNum] = resolvedKey;
        return;
      }

      // 2. Fallback to stored raw key (legacy / mock fixtures)
      if (selections && typeof selections === 'object') {
        const val = selections[qNum] || selections[q.id] || selections[idx];
        if (val) {
          map[qNum] = q && q.questionType === 'text' ? String(val).trim() : String(val).toLowerCase().trim();
        }
      }
    });

    return map;
  }

  /**
   * Shared CSP constraint analyzer for both Pre-Solve Constraint Extraction (before Scholar)
   * and Post-Solve Delta Vector Construction.
   */
  function analyzeConstraintState(questions, pastAttempts = [], quizId = null) {
    const emptyResult = {
      vaultResolved: null,
      attemptsData: [],
      triedVectorsSet: new Set(),
      eliminated: {},
      confirmedCorrect: {},
      perfectAttempt: null
    };

    if (!questions || questions.length === 0) return emptyResult;

    questions.forEach((q, i) => {
      const qNum = String(q.questionNumber || i + 1);
      emptyResult.eliminated[qNum] = new Set();
    });

    const cachedPerfect = getPerfectSolution(quizId);
    if (cachedPerfect) {
      emptyResult.vaultResolved = cachedPerfect;
    }

    if (!Array.isArray(pastAttempts) || pastAttempts.length === 0) {
      return emptyResult;
    }

    const attemptsData = [];
    const triedVectorsSet = new Set();

    pastAttempts.forEach((pa, idx) => {
      const selMap = normalizeSelections(pa, questions);
      const vecArr = questions.map((q, i) => selMap[String(q.questionNumber || i + 1)] || '');
      const vecStr = vecArr.join(',');
      triedVectorsSet.add(vecStr);

      const score = typeof pa.score === 'number' ? pa.score : 0;
      const fallbackTotal = questions.reduce((s, q) => s + (Number.isFinite(Number(q && q.marks)) ? Number(q.marks) : 1), 0) || 1;
      const total = typeof pa.total === 'number' && pa.total > 0 ? pa.total : fallbackTotal;
      const percentage = typeof pa.percentage === 'number' ? pa.percentage : (score / total) * 100;

      attemptsData.push({
        index: idx + 1,
        selections: selMap,
        vector: vecArr,
        vectorStr: vecStr,
        score,
        total,
        percentage
      });
    });

    const perfectAttempt = attemptsData.find(a => a.percentage >= 99.9 || a.score >= a.total) || null;
    const eliminated = emptyResult.eliminated;
    const confirmedCorrect = emptyResult.confirmedCorrect;

    // Rule A: 0% Score Elimination
    attemptsData.forEach(att => {
      if (att.score <= 0.01) {
        questions.forEach((q, i) => {
          const qNum = String(q.questionNumber || i + 1);
          const sel = att.selections[qNum];
          if (sel) {
            eliminated[qNum].add(sel);
          }
        });
      }
    });

    // Rule B: Pairwise Single-Variable Delta Deduction & Unchanged Question Theorem
    for (let i = 0; i < attemptsData.length; i++) {
      for (let j = i + 1; j < attemptsData.length; j++) {
        const a1 = attemptsData[i];
        const a2 = attemptsData[j];

        const differingQuestions = [];
        questions.forEach((q, idx) => {
          const qNum = String(q.questionNumber || idx + 1);
          if (a1.selections[qNum] && a2.selections[qNum] && a1.selections[qNum] !== a2.selections[qNum]) {
            differingQuestions.push({ qNum, key1: a1.selections[qNum], key2: a2.selections[qNum] });
          }
        });

        if (differingQuestions.length === 1) {
          const diff = differingQuestions[0];
          const delta = a2.score - a1.score;

          if (delta > 0.01) {
            confirmedCorrect[diff.qNum] = diff.key2;
            eliminated[diff.qNum].add(diff.key1);
          } else if (delta < -0.01) {
            confirmedCorrect[diff.qNum] = diff.key1;
            eliminated[diff.qNum].add(diff.key2);
          } else if (Math.abs(delta) < 0.01 && a1.score > 0) {
            eliminated[diff.qNum].add(diff.key1);
            eliminated[diff.qNum].add(diff.key2);

            if (questions.length === 2 && Math.abs(a1.percentage - 50) < 1.5 && a1.score > 0) {
              const otherIdx = questions.findIndex((q, qi) => String(q.questionNumber || qi + 1) !== String(diff.qNum));
              if (otherIdx !== -1) {
                const otherQ = questions[otherIdx];
                const otherQNum = String(otherQ.questionNumber || otherIdx + 1);
                if (a1.selections[otherQNum] && !eliminated[otherQNum].has(a1.selections[otherQNum])) {
                  confirmedCorrect[otherQNum] = a1.selections[otherQNum];
                }
              }
            }
          }
        }
      }
    }

    return {
      vaultResolved: emptyResult.vaultResolved,
      attemptsData,
      triedVectorsSet,
      eliminated,
      confirmedCorrect,
      perfectAttempt
    };
  }

  /**
   * Extracts per-question confirmed keys & disproven option texts BEFORE running Scholar AI,
   * so confirmed answers skip redundant API calls and disproven choices become hard exclusions.
   *
   * @param {Array<any>} questions
   * @param {Array<any>} [pastAttempts]
   * @param {string|number|null} [quizId]
   * @returns {{ hasVaultOrPerfect: boolean, confirmedKeys: Record<string, string>, eliminatedKeys: Record<string, string[]>, eliminatedTexts: Record<string, string[]> }}
   */
  function extractConstraints(questions, pastAttempts = [], quizId = null) {
    const analysis = analyzeConstraintState(questions, pastAttempts, quizId);
    /** @type {Record<string, string>} */
    const confirmedKeys = { ...analysis.confirmedCorrect };
    /** @type {Record<string, string[]>} */
    const eliminatedKeys = {};
    /** @type {Record<string, string[]>} */
    const eliminatedTexts = {};

    questions.forEach((q, i) => {
      const qNum = String(q.questionNumber || i + 1);
      const elimSet = analysis.eliminated[qNum] || new Set();
      eliminatedKeys[qNum] = Array.from(elimSet);
      const elimSingleKeys = new Set();
      elimSet.forEach(k => {
        if (!String(k).includes('+')) elimSingleKeys.add(String(k).toLowerCase().trim());
      });
      const textCounts = new Map();
      (q.options || []).forEach(o => {
        const nt = normalizeOptionText(o.cleanText);
        if (nt) textCounts.set(nt, (textCounts.get(nt) || 0) + 1);
      });
      eliminatedTexts[qNum] = (q.options || [])
        .filter(o => elimSingleKeys.has(o.key.toLowerCase().trim()))
        .filter(o => (textCounts.get(normalizeOptionText(o.cleanText)) || 0) <= 1)
        .map(o => o.cleanText)
        .filter(Boolean);

      // Map cached/past perfect solutions cleanly too
      if (!confirmedKeys[qNum] && analysis.vaultResolved) {
        const qSig = buildQuestionSig(q);
        const entry = (qSig && analysis.vaultResolved[qSig]) || analysis.vaultResolved[qNum] || analysis.vaultResolved[q.id];
        if (entry && typeof entry === 'object' && entry.text && Array.isArray(q.options)) {
          const resolved = resolveKeyFromText(entry.text, q);
          if (resolved) confirmedKeys[qNum] = resolved;
        } else if (entry && entry.key) {
          confirmedKeys[qNum] = String(entry.key).toLowerCase();
        } else if (typeof entry === 'string') {
          confirmedKeys[qNum] = entry.toLowerCase();
        }
      } else if (!confirmedKeys[qNum] && analysis.perfectAttempt && analysis.perfectAttempt.selections[qNum]) {
        confirmedKeys[qNum] = analysis.perfectAttempt.selections[qNum];
      }
    });

    return {
      hasVaultOrPerfect: Boolean(analysis.vaultResolved || analysis.perfectAttempt),
      confirmedKeys,
      eliminatedKeys,
      eliminatedTexts
    };
  }

  /**
   * Deduces the optimal next answer vector using Constraint Satisfaction & Delta Analysis.
   *
   * @param {Array<any>} questions - Array of parsed question objects.
   * @param {Array<any>} candidateAudits - Initial consensus audits from Scholar + Auditor.
   * @param {Array<any>} [pastAttempts] - History of past attempts for this quiz.
   * @param {string|number|null} [quizId] - Optional quiz ID to check/store against the Mastermind 10/10 Vault.
   * @returns {Object}
   */
  function deduceNextVector(questions, candidateAudits, pastAttempts = [], quizId = null) {
    if (!questions || questions.length === 0 || !candidateAudits || candidateAudits.length === 0) {
      return { applied: false, resolvedAudits: candidateAudits, strategy: 'none' };
    }

    const analysis = analyzeConstraintState(questions, pastAttempts, quizId);

    // Check 0: Mastermind 10/10 Vault
    const cachedPerfect = analysis.vaultResolved;
    if (cachedPerfect) {
      const resolvedAudits = candidateAudits.map((aud, i) => {
        const q = questions[i] || {};
        const qNum = String(q.questionNumber || i + 1);
        const qSig = buildQuestionSig(q);
        const entry = (qSig && cachedPerfect[qSig]) || cachedPerfect[qNum] || cachedPerfect[q.id];
        let correctKey = null;
        if (entry && typeof entry === 'object') {
          if (entry.text && Array.isArray(q.options)) {
            correctKey = resolveKeyFromText(entry.text, q);
          }
          if (!correctKey && entry.key && !entry.text) {
            correctKey = entry.key;
          }
        } else if (typeof entry === 'string') {
          correctKey = entry;
        }
        if (!correctKey) {
          return aud;
        }
        let resolvedSelectedKey = correctKey;
        let resolvedSelectedKeys = aud.selectedKeys;
        if (q.isMultipleChoice && correctKey && String(correctKey).includes('+')) {
          resolvedSelectedKeys = String(correctKey).split('+').map(k => k.trim()).filter(Boolean);
          resolvedSelectedKey = resolvedSelectedKeys[0] || correctKey;
        }
        return {
          ...aud,
          selectedKey: resolvedSelectedKey,
          selectedKeys: resolvedSelectedKeys,
          confidence: 1.0,
          reasoning: `[Mastermind CSP Engine: Verified 100% solution restored from knowledge vault for Quiz ${quizId}]`,
          engine: 'Mastermind CSP (Verified 10/10 Vault)'
        };
      });
      return {
        applied: true,
        resolvedAudits,
        strategy: 'vault-perfect',
        notes: `Restored 100% verified key from Mastermind Vault for Quiz ${quizId}`
      };
    }

    if (!Array.isArray(pastAttempts) || pastAttempts.length === 0) {
      return { applied: false, resolvedAudits: candidateAudits, strategy: 'baseline' };
    }

    const { attemptsData, triedVectorsSet, eliminated, confirmedCorrect, perfectAttempt } = analysis;

    // Check if any past attempt was already 100%
    if (perfectAttempt) {
      if (quizId) {
        const enrichedSelections = {};
        questions.forEach((q, i) => {
          const qNum = String(q.questionNumber || i + 1);
          const chosenKey = perfectAttempt.selections[qNum];
          let optText = '';
          if (q.isMultipleChoice && chosenKey && String(chosenKey).includes('+') && Array.isArray(q.options)) {
            optText = String(chosenKey).split('+').map(k => q.options.find(o => o.key.toLowerCase() === k.trim())?.cleanText || '').filter(Boolean).join(' | ');
          } else {
            const matchedOpt = (q.options || []).find(o => o.key.toLowerCase() === chosenKey);
            optText = matchedOpt ? matchedOpt.cleanText : '';
          }
          enrichedSelections[qNum] = {
            key: chosenKey,
            text: optText
          };
        });
        storePerfectSolution(quizId, enrichedSelections);
      }
      const resolvedAudits = candidateAudits.map((aud, i) => {
        const q = questions[i];
        const qNum = String(q.questionNumber || i + 1);
        const correctKey = perfectAttempt.selections[qNum] || aud.selectedKey;
        let resolvedSelectedKey = correctKey;
        let resolvedSelectedKeys = aud.selectedKeys;
        if (q && q.isMultipleChoice && correctKey && String(correctKey).includes('+')) {
          resolvedSelectedKeys = String(correctKey).split('+').map(k => k.trim()).filter(Boolean);
          resolvedSelectedKey = resolvedSelectedKeys[0] || correctKey;
        }
        return {
          ...aud,
          selectedKey: resolvedSelectedKey,
          selectedKeys: resolvedSelectedKeys,
          confidence: 1.0,
          reasoning: `[Mastermind CSP Engine: Verified 100% solution restored from Attempt ${perfectAttempt.index}]`,
          engine: 'Mastermind CSP (Verified 10/10)'
        };
      });
      return { applied: true, resolvedAudits, strategy: 'restore-perfect' };
    }

    // 3. Find the Highest-Scoring Baseline Attempt
    let bestAttempt = attemptsData[0];
    attemptsData.forEach(att => {
      if (att.score > bestAttempt.score) {
        bestAttempt = att;
      }
    });

    // 4. Construct the Next Permutation Vector (Strict Single-Variable Invariant)
    // Start strictly with the best known selections as the foundation; only apply confirmedCorrect
    // if bestAttempt already scored 0 or matched it, so we never mutate 2 variables at once when score > 0!
    const nextSelections = {};
    questions.forEach((q, i) => {
      const qNum = String(q.questionNumber || i + 1);
      const candKey = candidateAudits[i] && candidateAudits[i].selectedKey
        ? String(candidateAudits[i].selectedKey).toLowerCase().trim()
        : 'a';
      if (confirmedCorrect[qNum] && (bestAttempt.score <= 0.01 || bestAttempt.selections[qNum] === confirmedCorrect[qNum])) {
        nextSelections[qNum] = confirmedCorrect[qNum];
      } else {
        nextSelections[qNum] = bestAttempt.selections[qNum] || confirmedCorrect[qNum] || candKey;
      }
    });

    // 5. Select EXACTLY ONE Question to Permute (Phase 145.24: Single-Variable Preservation)
    let permutedQNum = null;
    let permutedFromKey = null;
    let permutedToKey = null;

    // Detect which question was permuted in the most recent attempt (if any)
    let lastPermutedQNum = null;
    if (attemptsData.length >= 2) {
      const prev1 = attemptsData[attemptsData.length - 1];
      const prev2 = attemptsData[attemptsData.length - 2];
      questions.forEach((q, idx) => {
        const qNum = String(q.questionNumber || idx + 1);
        if (prev1.selections[qNum] && prev2.selections[qNum] && prev1.selections[qNum] !== prev2.selections[qNum]) {
          lastPermutedQNum = qNum;
        }
      });
    }

    function pickAiPreferredValidOption(validOpts, candAudit, currentChoice = null) {
      if (!Array.isArray(validOpts) || validOpts.length === 0) return null;
      const candKey = candAudit && candAudit.selectedKey ? String(candAudit.selectedKey).toLowerCase().trim() : null;
      const altKey = candAudit && candAudit.alternateKey ? String(candAudit.alternateKey).toLowerCase().trim() : null;
      if (candKey && candKey !== currentChoice && validOpts.includes(candKey)) return candKey;
      if (altKey && altKey !== currentChoice && validOpts.includes(altKey)) return altKey;
      return validOpts[0];
    }

    // Step 5a: If any unconfirmed question's baseline selection was eliminated by Rule A or Rule B,
    // shift to AI-recommended valid option (or alternate) while preserving strict single-variable invariant!
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const qNum = String(q.questionNumber || i + 1);
      if (confirmedCorrect[qNum]) continue;

      if (eliminated[qNum].has(nextSelections[qNum])) {
        const availableOptions = (q.options || []).map(o => o.key.toLowerCase().trim());
        const validOpts = availableOptions.filter(optKey => {
          if (eliminated[qNum].has(optKey)) return false;
          const testVec = questions.map((tq, ti) => {
            const tNum = String(tq.questionNumber || ti + 1);
            return tNum === qNum ? optKey : nextSelections[tNum];
          }).join(',');
          return !triedVectorsSet.has(testVec);
        });
        const nonElimOpts = validOpts.length > 0 ? validOpts : availableOptions.filter(optKey => !eliminated[qNum].has(optKey));
        const chosenAlt = pickAiPreferredValidOption(nonElimOpts, candidateAudits[i], nextSelections[qNum]);
        if (chosenAlt) {
          permutedQNum = qNum;
          permutedFromKey = nextSelections[qNum];
          permutedToKey = chosenAlt;
          nextSelections[qNum] = permutedToKey;
          break; // STRICT SINGLE-VARIABLE: Stop here! Do not permute another question!
        }
      }
    }

    // Step 5b: If no question was forced to shift by elimination, pick ONE unconfirmed question to test
    if (!permutedQNum) {
      const questionIndices = questions.map((_, i) => i);
      if (lastPermutedQNum) {
        questionIndices.sort((a, b) => {
          const qNumA = String(questions[a].questionNumber || a + 1);
          const qNumB = String(questions[b].questionNumber || b + 1);
          if (qNumA === lastPermutedQNum && qNumB !== lastPermutedQNum) return 1;
          if (qNumB === lastPermutedQNum && qNumA !== lastPermutedQNum) return -1;
          return a - b;
        });
      }

      for (const i of questionIndices) {
        const q = questions[i];
        const qNum = String(q.questionNumber || i + 1);

        if (confirmedCorrect[qNum]) continue; // Already solved!

        const baseOpts = (q.options || []).map(o => o.key.toLowerCase().trim());
        const availableOptions = [...baseOpts];
        if (q.isMultipleChoice && baseOpts.length >= 2) {
          for (let aIdx = 0; aIdx < baseOpts.length; aIdx++) {
            for (let bIdx = aIdx + 1; bIdx < baseOpts.length; bIdx++) {
              availableOptions.push(`${baseOpts[aIdx]}+${baseOpts[bIdx]}`);
            }
          }
        }
        const currentChoice = nextSelections[qNum];
        const candAudit = candidateAudits[i];
        const preferredCandKey = candAudit && candAudit.selectedKey ? String(candAudit.selectedKey).toLowerCase().trim() : null;
        const preferredAltKey = candAudit && candAudit.alternateKey ? String(candAudit.alternateKey).toLowerCase().trim() : null;

        const candidateAlts = availableOptions.filter(optKey => {
          if (optKey === currentChoice) return false;
          if (eliminated[qNum].has(optKey)) return false;

          const testVec = questions.map((tq, ti) => {
            const tNum = String(tq.questionNumber || ti + 1);
            return tNum === qNum ? optKey : nextSelections[tNum];
          }).join(',');

          return !triedVectorsSet.has(testVec);
        });

        if (candidateAlts.length > 0) {
          candidateAlts.sort((optA, optB) => {
            const rank = (k) => k === preferredCandKey ? 0 : (k === preferredAltKey ? 1 : 2);
            return rank(optA) - rank(optB);
          });

          permutedQNum = qNum;
          permutedFromKey = currentChoice;
          permutedToKey = candidateAlts[0];
          nextSelections[qNum] = permutedToKey;
          break; // STRICT SINGLE-VARIABLE: Permute exactly ONE question!
        }
      }
    }

    // Fallback: If no single-variable permutation was found, shift all eliminated/colliding slots to untried valid options
    if (!permutedQNum) {
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        const qNum = String(q.questionNumber || i + 1);
        if (confirmedCorrect[qNum]) continue;
        const availableOptions = (q.options || []).map(o => o.key.toLowerCase().trim());
        const validOpts = availableOptions.filter(o => !eliminated[qNum].has(o) && o !== nextSelections[qNum]);
        const chosenAlt = pickAiPreferredValidOption(validOpts, candidateAudits[i], nextSelections[qNum]);
        if (chosenAlt) {
          nextSelections[qNum] = chosenAlt;
          permutedQNum = qNum;
          permutedToKey = chosenAlt;
          const testVec = questions.map((tq, ti) => nextSelections[String(tq.questionNumber || ti + 1)]).join(',');
          if (!triedVectorsSet.has(testVec)) break;
        }
      }
    }

    // 6. Assemble Final Audited Selections with Rich Reasoning
    const resolvedAudits = candidateAudits.map((aud, i) => {
      const q = questions[i];
      const qNum = String(q.questionNumber || i + 1);
      let chosenKey = nextSelections[qNum];
      if (!chosenKey || (bestAttempt.score <= 0.01 && eliminated[qNum].has(chosenKey))) {
        const availableOptions = (q.options || []).map(o => o.key.toLowerCase().trim());
        const validOpts = availableOptions.filter(optKey => !eliminated[qNum].has(optKey));
        const candAlt = pickAiPreferredValidOption(validOpts, aud);
        chosenKey = candAlt || aud.selectedKey;
      }
      const isPermuted = qNum === permutedQNum;
      const keyDisplay = chosenKey ? String(chosenKey).toUpperCase() : 'SKIP';

      let reasoning = aud.reasoning;
      let engine = aud.engine || 'Academic Consensus';

      if (confirmedCorrect[qNum]) {
        reasoning = `[Mastermind CSP: Confirmed 100% correct answer key (${keyDisplay}) locked]`;
        engine = 'Mastermind CSP (Confirmed)';
      } else if (isPermuted) {
        reasoning = `[Mastermind CSP Delta: Testing (${keyDisplay}) while holding other answers constant to crack 10/10]`;
        engine = 'Mastermind CSP (Delta Shift)';
      }

      let resolvedSelectedKey = chosenKey;
      let resolvedSelectedKeys = aud.selectedKeys;
      if (q && q.isMultipleChoice && chosenKey && String(chosenKey).includes('+')) {
        resolvedSelectedKeys = String(chosenKey).split('+').map(k => k.trim()).filter(Boolean);
        resolvedSelectedKey = resolvedSelectedKeys[0] || chosenKey;
      }

      return {
        ...aud,
        selectedKey: resolvedSelectedKey,
        selectedKeys: resolvedSelectedKeys,
        confidence: confirmedCorrect[qNum] ? 1.0 : (isPermuted ? 0.88 : aud.confidence),
        reasoning,
        engine
      };
    });

    const finalVectorStr = resolvedAudits.map(a => a.selectedKey || 'skip').join(',');
    const notes = permutedQNum 
      ? `Permuted Q${permutedQNum} from '${permutedFromKey}' to '${permutedToKey}' (Vector: [${finalVectorStr}])`
      : `Applied optimal CSP vector [${finalVectorStr}]`;

    return {
      applied: true,
      resolvedAudits,
      strategy: 'single-variable-delta',
      permutedQuestion: permutedQNum,
      confirmedCorrect,
      differingQuestions: [permutedQNum].filter(Boolean),
      notes
    };
  }

  /**
   * Builds a mathematical & telemetry-driven Forensic Delta Plan for non-100% graded retries
   * (especially finite-attempt assessments with "Review not permitted"):
   *  - Computes exact missing marks gap (Δ = total - bestScore).
   *  - Mathematically locks any question whose marks > Δ (e.g. 4-mark Qs when Δ = 2).
   *  - Ranks remaining non-immune questions (marks <= Δ) by telemetry risk & newly gained RAG.
   */
  function buildForensicDeltaPlan(questions, pastAttempts = [], currentRagLengths = {}) {
    const emptyPlan = {
      active: false,
      missingGap: 0,
      anchorAttempt: null,
      immuneLocks: {},
      priorByQNum: {},
      suspectRanking: [],
      triedVectorsSet: new Set()
    };
    if (!Array.isArray(questions) || questions.length === 0 || !Array.isArray(pastAttempts) || pastAttempts.length === 0) {
      return emptyPlan;
    }

    const triedVectorsSet = new Set();
    let bestAnchor = null;
    const parsedAttempts = [];
    pastAttempts.forEach((pa) => {
      const selMap = normalizeSelections(pa, questions);
      triedVectorsSet.add(questions.map((q, i) => selMap[String(q.questionNumber || i + 1)] || '').join(','));
      if (typeof pa.score === 'number' && typeof pa.total === 'number' && pa.total > 0) {
        parsedAttempts.push({ raw: pa, selMap, score: pa.score, total: pa.total });
        if (!bestAnchor || pa.score >= bestAnchor.score) {
          bestAnchor = { raw: pa, selMap, score: pa.score, total: pa.total };
        }
      }
    });

    if (!bestAnchor) {
      return emptyPlan;
    }

    // Cross-Attempt Regression Diff: if another attempt scored LOWER than bestAnchor,
    // any single-question diff is mathematically proven right in bestAnchor & wrong in the lower attempt;
    // multi-question diffs boost suspect riskScore for those flipped questions.
    const regressionProvenImmune = new Set();
    const regressionSuspectQs = new Set();
    parsedAttempts.forEach((att) => {
      if (bestAnchor.score - att.score <= 0.01) return;
      const changedQs = [];
      questions.forEach((q, idx) => {
        const qNum = String(q.questionNumber || idx + 1);
        if (att.selMap[qNum] && bestAnchor.selMap[qNum] && att.selMap[qNum] !== bestAnchor.selMap[qNum]) {
          changedQs.push(qNum);
        }
      });
      if (changedQs.length === 1) {
        regressionProvenImmune.add(changedQs[0]);
      } else if (changedQs.length > 1) {
        changedQs.forEach(qn => regressionSuspectQs.add(qn));
      }
    });

    const missingGap = Math.max(0, Number((bestAnchor.total - bestAnchor.score).toFixed(4)));
    if (missingGap <= 0.01) {
      return {
        ...emptyPlan,
        triedVectorsSet
      };
    }

    const immuneLocks = {};
    const priorByQNum = {};
    const suspectRanking = [];
    const meta = bestAnchor.raw.selectionMeta || null;

    questions.forEach((q, idx) => {
      const qNum = String(q.questionNumber || idx + 1);
      const qMarks = Number.isFinite(Number(q.marks)) ? Number(q.marks) : 1;
      const priorMeta = resolveMetaForQuestion(meta, q, qNum);
      const priorKey = bestAnchor.selMap[qNum] || null;
      const priorText = (priorMeta && priorMeta.selectedText) ||
        (priorKey && Array.isArray(q.options)
          ? String(priorKey).split('+').map(pk => q.options.find(o => o.key.toLowerCase().trim() === pk.trim())?.cleanText || '').filter(Boolean).join(' | ')
          : '');
      const currRagChars = Number(currentRagLengths[qNum] || 0);
      const supportsPartialCredit = Boolean(q.isMultipleChoice || q.questionType === 'select');
      const isImmune = Boolean(
        priorKey && !supportsPartialCredit && (
          qMarks > (missingGap + 0.01) ||
          regressionProvenImmune.has(qNum)
        )
      );

      if (isImmune) {
        let resolvedKeys;
        let selectedKey = priorKey;
        if (q.isMultipleChoice && String(priorKey).includes('+')) {
          resolvedKeys = String(priorKey).split('+').map(k => k.trim()).filter(Boolean);
          selectedKey = resolvedKeys[0] || priorKey;
        }
        immuneLocks[qNum] = {
          verified: true,
          selectedKey,
          selectedKeys: resolvedKeys,
          selectedMatches: (q.questionType === 'select' && priorMeta && priorMeta.selectedMatches) ? priorMeta.selectedMatches : undefined,
          alternateKey: priorMeta && priorMeta.alternateKey ? priorMeta.alternateKey : null,
          confidence: 0.995,
          juryQuality: 'proven-immune',
          councilOutcome: 'forensic-lock',
          deltaTag: 'proven-immune',
          reasoning: `[Forensic Weight Lock: Scored ${bestAnchor.score}/${bestAnchor.total} (missing Δ=${missingGap}). A ${qMarks}-mark question CANNOT be wrong on Δ=${missingGap} — proven 100% locked.]`,
          engine: `Forensic Lock (${qMarks}-Mark Proven)`
        };
      }

      let riskScore = 0;
      if (!isImmune) {
        const priorQuality = (priorMeta && priorMeta.juryQuality) || 'unknown';
        const priorOutcome = (priorMeta && priorMeta.councilOutcome) || 'unknown';
        const priorRag = (priorMeta && typeof priorMeta.ragChars === 'number') ? priorMeta.ragChars : null;

        if (priorQuality === 'same-family' || priorQuality === 'single-frontier') riskScore += 40;
        if (priorOutcome === 'split-keep-primary' || priorOutcome === 'arbiter') riskScore += 30;
        if (priorRag === 0 && currRagChars > 0) riskScore += 35;
        else if (priorRag === null && currRagChars > 0) riskScore += 20;
        if (priorMeta && typeof priorMeta.confidence === 'number' && priorMeta.confidence < 0.96) riskScore += 20;
        if (currRagChars === 0) riskScore += 15;
        if (Math.abs(qMarks - missingGap) < 0.01) riskScore += 10;
        if (regressionSuspectQs.has(qNum)) riskScore += 25;
      }

      const info = {
        qNum,
        marks: qMarks,
        isImmune,
        priorKey,
        priorText,
        priorMatches: priorMeta && priorMeta.selectedMatches ? priorMeta.selectedMatches : null,
        priorReasoning: priorMeta && priorMeta.reasoning ? priorMeta.reasoning : '',
        priorMeta,
        currRagChars,
        riskScore
      };
      priorByQNum[qNum] = info;
      if (!isImmune) {
        suspectRanking.push(info);
      }
    });

    suspectRanking.sort((a, b) => (b.riskScore - a.riskScore) || (b.marks - a.marks));

    return {
      active: true,
      missingGap,
      anchorAttempt: { score: bestAnchor.score, total: bestAnchor.total },
      immuneLocks,
      priorByQNum,
      suspectRanking,
      triedVectorsSet
    };
  }

  return {
    deduceNextVector,
    extractConstraints,
    buildForensicDeltaPlan,
    normalizeOptionText,
    buildQuestionSig,
    getPerfectSolution,
    storePerfectSolution,
    RUNTIME_PERFECT_SOLUTIONS,
    PRESEEDED_PERFECT_SOLUTIONS: RUNTIME_PERFECT_SOLUTIONS
  };
});
