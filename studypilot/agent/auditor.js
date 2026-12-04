/**
 * Agent 3: The Auditor (Structural Integrity & Mastermind Anti-Collision Gate)
 * --------------------------------------------------------------------------
 * Validates that every AI Jury answer maps strictly to real parsed DOM options,
 * rejects invalid/empty candidates without falling back to 'a', and enforces
 * Mastermind retry vector anti-collision safety on unlimited practice quizzes.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotAuditor = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function propagateProofFields(candidateAnswer, overrides = {}) {
    return {
      lectureQuote: (candidateAnswer && candidateAnswer.lectureQuote) || '',
      lectureQuoteVerified: Boolean(candidateAnswer && candidateAnswer.lectureQuoteVerified),
      textbookPage: (candidateAnswer && candidateAnswer.textbookPage) || null,
      symbolicVerified: Boolean(candidateAnswer && candidateAnswer.symbolicVerified),
      skepticStatus: (candidateAnswer && candidateAnswer.skepticStatus) || 'not-run',
      skepticNotes: (candidateAnswer && candidateAnswer.skepticNotes) || '',
      proofGrade: (candidateAnswer && candidateAnswer.proofGrade) || (
        (candidateAnswer && (candidateAnswer.juryQuality === 'same-family' || candidateAnswer.juryQuality === 'single-frontier'))
          ? 'NEEDS_REVIEW'
          : 'VERIFIED'
      ),
      ...overrides
    };
  }

  function auditAnswer(question, candidateAnswer, retryContext = {}) {
    // Propagate explicit AI failure upstream without guessing.
    if (!candidateAnswer || candidateAnswer.failed) {
      return {
        verified: false,
        failed: true,
        selectedKey: null,
        alternateKey: null,
        confidence: 0,
        reasoning: (candidateAnswer && candidateAnswer.reasoning) || 'All AI providers failed or timed out.',
        error: (candidateAnswer && candidateAnswer.error) || 'AI Cascade Unavailable',
        engine: (candidateAnswer && candidateAnswer.engine) || 'AI Cascade Unavailable',
        auditNotes: 'Blocked by Auditor: Scholar returned explicit AI failure rather than a verified answer.'
      };
    }

    // 1. Short-answer / numerical verification
    if (question && question.questionType === 'text') {
      const ansText = candidateAnswer.selectedKey ? String(candidateAnswer.selectedKey).trim() : '';
      return {
        verified: Boolean(ansText),
        failed: !ansText,
        selectedKey: ansText || null,
        alternateKey: null,
        confidence: ansText ? (candidateAnswer.confidence || 0.9) : 0,
        reasoning: candidateAnswer.reasoning || '',
        engine: candidateAnswer.engine || 'Blind Jury',
        councilOutcome: candidateAnswer.councilOutcome || undefined,
        juryQuality: candidateAnswer.juryQuality || undefined,
        ...propagateProofFields(candidateAnswer),
        auditNotes: ansText ? 'Verified non-empty text answer.' : 'Empty text answer rejected.'
      };
    }

    // 2. Dropdown matching (<select>) verification
    if (question && question.questionType === 'select') {
      const matches = candidateAnswer.selectedMatches && typeof candidateAnswer.selectedMatches === 'object'
        ? candidateAnswer.selectedMatches
        : null;
      const hasMatches = Boolean(matches && Object.keys(matches).length > 0);
      return {
        verified: hasMatches,
        failed: !hasMatches,
        selectedKey: hasMatches ? (candidateAnswer.selectedKey || 'select') : null,
        selectedMatches: matches,
        alternateKey: null,
        confidence: hasMatches ? (candidateAnswer.confidence || 0.9) : 0,
        reasoning: candidateAnswer.reasoning || '',
        engine: candidateAnswer.engine || 'Blind Jury',
        councilOutcome: candidateAnswer.councilOutcome || undefined,
        juryQuality: candidateAnswer.juryQuality || undefined,
        ...propagateProofFields(candidateAnswer),
        auditNotes: hasMatches ? 'Verified dropdown matching answers.' : 'Missing dropdown matching selections.'
      };
    }

    // 3. Defensive zero-option guard
    if (!question || !Array.isArray(question.options) || question.options.length === 0) {
      return {
        verified: false,
        failed: true,
        selectedKey: null,
        alternateKey: null,
        confidence: 0,
        reasoning: 'No answer options could be parsed for this question.',
        auditNotes: 'Question has zero options; nothing to select.'
      };
    }

    // 4. Multi-checkbox validation
    if (question.isMultipleChoice) {
      const rawKeys = Array.isArray(candidateAnswer.selectedKeys) && candidateAnswer.selectedKeys.length > 0
        ? candidateAnswer.selectedKeys
        : (candidateAnswer.selectedKey ? [candidateAnswer.selectedKey] : []);
      const validatedKeys = Array.from(new Set(
        rawKeys
          .map(k => String(k || '').toLowerCase().trim())
          .filter(k => question.options.some(o => o.key.toLowerCase() === k))
      ));

      if (validatedKeys.length === 0) {
        return {
          verified: false,
          failed: true,
          selectedKey: null,
          selectedKeys: undefined,
          alternateKey: null,
          confidence: 0,
          reasoning: candidateAnswer.reasoning || 'No valid checkbox keys returned by AI.',
          error: 'Invalid multi-select keys',
          auditNotes: 'Blocked by Auditor: returned keys do not match any DOM checkbox.'
        };
      }

      const altMatch = candidateAnswer.alternateKey
        ? question.options.find(o => o.key.toLowerCase() === String(candidateAnswer.alternateKey).toLowerCase().trim() && !validatedKeys.includes(o.key.toLowerCase()))
        : null;
      const fallbackAlt = question.options.find(o => !validatedKeys.includes(o.key.toLowerCase()));

      return {
        verified: true,
        selectedKey: validatedKeys[0],
        selectedKeys: validatedKeys,
        alternateKey: altMatch ? altMatch.key.toLowerCase() : (fallbackAlt ? fallbackAlt.key.toLowerCase() : null),
        originalCandidate: validatedKeys.join('+'),
        confidence: candidateAnswer.confidence || 0.95,
        reasoning: candidateAnswer.reasoning || '',
        auditNotes: candidateAnswer.auditorCritique ? `Verified multi-select [Jury: ${candidateAnswer.auditorCritique}]` : 'Verified multi-select choices.',
        councilOutcome: candidateAnswer.councilOutcome || undefined,
        juryQuality: candidateAnswer.juryQuality || undefined,
        provider: candidateAnswer.provider || undefined,
        ...propagateProofFields(candidateAnswer),
        engine: candidateAnswer.engine || 'Blind Jury'
      };
    }

    // 5. Standard single-choice verification (reject missing/hallucinated option keys without guessing!)
    if (!candidateAnswer.selectedKey) {
      return {
        verified: false,
        failed: true,
        selectedKey: null,
        alternateKey: null,
        confidence: 0,
        reasoning: candidateAnswer.reasoning || 'No candidate answer produced.',
        error: 'Empty selectedKey',
        auditNotes: 'Blocked by Auditor: AI returned no selectedKey.'
      };
    }

    const cleanCandidateKey = String(candidateAnswer.selectedKey).toLowerCase().trim();
    const matchedOption = question.options.find(o => o.key.toLowerCase() === cleanCandidateKey);

    if (!matchedOption) {
      return {
        verified: false,
        failed: true,
        selectedKey: null,
        alternateKey: null,
        confidence: 0,
        reasoning: candidateAnswer.reasoning || `Invalid option key '${cleanCandidateKey}'.`,
        error: `Key '${cleanCandidateKey}' not found in DOM options`,
        auditNotes: `Blocked by Auditor: Key '${cleanCandidateKey}' does not exist in question options.`
      };
    }

    let alternateKey = '';
    if (candidateAnswer.alternateKey) {
      const cleanAlt = String(candidateAnswer.alternateKey).toLowerCase().trim();
      const matchedAlt = question.options.find(o => o.key.toLowerCase() === cleanAlt && cleanAlt !== cleanCandidateKey);
      if (matchedAlt) alternateKey = cleanAlt;
    }
    if (!alternateKey) {
      const otherOpts = question.options.filter(o => o.key.toLowerCase() !== cleanCandidateKey);
      alternateKey = otherOpts[0] ? otherOpts[0].key.toLowerCase() : null;
    }

    let finalKey = cleanCandidateKey;
    let confidence = candidateAnswer.confidence || 0.95;
    let auditNotes = 'Verified structurally against DOM options without regex overrides.';

    if (retryContext && retryContext.forceAlternate === true && alternateKey) {
      finalKey = alternateKey;
      auditNotes += ` [Hypothesis Shift -> '${alternateKey}']`;
      confidence = Math.max(0.75, confidence - 0.05);
    }

    return {
      verified: true,
      selectedKey: finalKey,
      alternateKey,
      originalCandidate: cleanCandidateKey,
      confidence,
      reasoning: candidateAnswer.reasoning || '',
      auditNotes: candidateAnswer.auditorCritique ? `${auditNotes} [Jury: ${candidateAnswer.auditorCritique}]` : auditNotes,
      councilOutcome: candidateAnswer.councilOutcome || undefined,
      juryQuality: candidateAnswer.juryQuality || undefined,
      provider: candidateAnswer.provider || undefined,
      ...propagateProofFields(candidateAnswer),
      engine: candidateAnswer.engine || 'Blind Jury'
    };
  }

  function resolveVectorCollision(questions, auditResults, pastAttempts = []) {
    if (!questions || !auditResults || questions.length === 0 || !pastAttempts) {
      return { resolvedResults: auditResults, collisionDetected: false, flippedIndex: -1 };
    }

    const pastVectors = [];
    if (Array.isArray(pastAttempts)) {
      pastAttempts.forEach(pa => {
        if (pa.selections && typeof pa.selections === 'object') {
          const vec = questions.map(q => {
            const sel = pa.selections[q.questionNumber] || pa.selections[q.id];
            return sel ? String(sel).toLowerCase().trim() : '';
          });
          pastVectors.push(vec.join(','));
        } else if (Array.isArray(pa)) {
          pastVectors.push(pa.map(k => String(k).toLowerCase().trim()).join(','));
        }
      });
    } else if (typeof pastAttempts === 'object') {
      const vec = questions.map(q => {
        const sel = pastAttempts[q.questionNumber] || pastAttempts[q.id];
        return sel ? String(sel).toLowerCase().trim() : '';
      });
      pastVectors.push(vec.join(','));
    }

    if (pastVectors.length === 0) {
      return { resolvedResults: auditResults, collisionDetected: false, flippedIndex: -1 };
    }

    const currentVectorStr = auditResults
      .map(a => {
        if (!a) return '';
        if (Array.isArray(a.selectedKeys) && a.selectedKeys.length > 0) {
          return a.selectedKeys.map(k => String(k).toLowerCase().trim()).sort().join('+');
        }
        return a.selectedKey ? String(a.selectedKey).toLowerCase().trim() : '';
      })
      .join(',');
    const hasCollision = pastVectors.includes(currentVectorStr);

    if (!hasCollision) {
      return { resolvedResults: auditResults, collisionDetected: false, flippedIndex: -1 };
    }

    let minConfIdx = -1;
    let minConf = 0.94;

    auditResults.forEach((res, idx) => {
      if (res.engine === 'Mastermind Lock' || res.engine === 'Mastermind CSP (Confirmed)' || (typeof res.confidence === 'number' && res.confidence >= 0.95)) {
        return;
      }
      const conf = typeof res.confidence === 'number' ? res.confidence : 0.85;
      if (conf < minConf && res && res.selectedKey && res.alternateKey && res.alternateKey !== res.selectedKey) {
        minConf = conf;
        minConfIdx = idx;
      }
    });

    if (minConfIdx === -1) {
      return {
        resolvedResults: auditResults,
        collisionDetected: false,
        flippedIndex: -1,
        retainedNotes: 'All answers verified with high confidence (>=0.95). Collision flipping suppressed.'
      };
    }

    const target = auditResults[minConfIdx];
    const prevKey = target.selectedKey;
    target.selectedKey = target.alternateKey;
    target.engine = 'Auditor Hypothesis Shift';
    target.reasoning = `[Retry Pivot: Shifted from (${prevKey.toUpperCase()}) to (${target.alternateKey.toUpperCase()}) to avoid repeating failed vector]`;
    target.auditNotes += ` [Collision Resolved: Q${minConfIdx + 1} '${prevKey}' -> '${target.alternateKey}']`;
    target.confidence = Math.max(0.65, (target.confidence || 0.85) - 0.15);

    return {
      resolvedResults: auditResults,
      collisionDetected: true,
      flippedIndex: minConfIdx
    };
  }

  async function runAdversarialSkepticReview(question, courseContext, auditResult, lectureDigest = '', config = {}) {
    if (!question || !auditResult || auditResult.failed) return auditResult;
    const Scholar = (typeof window !== 'undefined' && window.StudyPilotScholar) ? window.StudyPilotScholar : null;
    if (!Scholar || typeof Scholar.challengeAnswerWithSkeptic !== 'function') {
      return auditResult;
    }
    const challenged = await Scholar.challengeAnswerWithSkeptic({
      question,
      courseContext,
      candidate: auditResult,
      lectureDigest,
      config
    });
    if (!challenged || challenged.failed) return auditResult;
    const verified = auditAnswer(question, challenged);
    return (verified && !verified.failed) ? verified : auditResult;
  }

  function summarizeAssuranceReport(auditResults = [], questions = []) {
    let provenCount = 0;
    let verifiedCount = 0;
    let needsReviewCount = 0;
    const reviewQuestions = [];

    auditResults.forEach((aud, idx) => {
      if (!aud || aud.failed) {
        needsReviewCount++;
        const qNum = questions[idx] ? questions[idx].questionNumber : idx + 1;
        reviewQuestions.push(`Q${qNum}`);
        return;
      }
      const grade = aud.proofGrade || (
        (aud.juryQuality === 'same-family' || aud.juryQuality === 'single-frontier' || aud.skepticStatus === 'challenged-unresolved')
          ? 'NEEDS_REVIEW'
          : (aud.lectureQuoteVerified || aud.symbolicVerified ? 'PROVEN' : 'VERIFIED')
      );
      if (grade === 'PROVEN') provenCount++;
      else if (grade === 'VERIFIED') verifiedCount++;
      else {
        needsReviewCount++;
        const qNum = questions[idx] ? questions[idx].questionNumber : idx + 1;
        reviewQuestions.push(`Q${qNum}`);
      }
    });

    return {
      total: auditResults.length,
      provenCount,
      verifiedCount,
      needsReviewCount,
      reviewQuestions
    };
  }

  return {
    auditAnswer,
    resolveVectorCollision,
    runAdversarialSkepticReview,
    summarizeAssuranceReport
  };
});
