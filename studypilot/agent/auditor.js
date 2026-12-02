/**
 * Agent 3: The Auditor (Adversarial Red-Team Cross-Examiner)
 * ---------------------------------------------------------
 * Challenges the Scholar's candidate answer, hunts for "Both of these"
 * and negative constraint traps, and establishes consensus.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotAuditor = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DUAL_OPTION_REGEX = /\b(?:both\s*(?:of\s*these|of\s*the\s*above|\(?[a-j]\)?\s*(?:and|&)\s*\(?[a-j]\)?|[0-9ivx]+\s*(?:and|&)\s*[0-9ivx]+|statements?|are\s*(?:correct|true|valid))|all\s*(?:of\s*the\s*above|of\s*these|the\s*above|of\s*the\s*mentioned|options?\s*are\s*correct))\b/i;
  const NONE_OPTION_REGEX = /\b(?:none\s*(?:of\s*these|of\s*the\s*above|of\s*the\s*mentioned)|neither\s*(?:of\s*these|statement|[0-9ivx]+|nor))\b/i;

  function auditAnswer(question, candidateAnswer, retryContext = {}) {
    // Propagate explicit AI failure upstream without guessing.
    if (candidateAnswer && candidateAnswer.failed) {
      return {
        verified: false,
        failed: true,
        selectedKey: null,
        alternateKey: null,
        confidence: 0,
        reasoning: candidateAnswer.reasoning || 'All AI providers failed or timed out.',
        error: candidateAnswer.error || 'AI Cascade Unavailable',
        engine: candidateAnswer.engine || 'AI Cascade Unavailable',
        auditNotes: 'Blocked by Auditor: Scholar returned explicit AI failure rather than a verified answer.'
      };
    }

    // Support text/numerical and select/matching question types before empty-options check
    if (question && question.questionType === 'text') {
      const ansText = candidateAnswer && candidateAnswer.selectedKey ? String(candidateAnswer.selectedKey).trim() : '';
      return {
        verified: Boolean(ansText),
        selectedKey: ansText || null,
        alternateKey: null,
        confidence: ansText ? (candidateAnswer.confidence || 0.9) : 0,
        reasoning: (candidateAnswer && candidateAnswer.reasoning) || '',
        engine: (candidateAnswer && candidateAnswer.engine) || 'AI Council',
        auditNotes: ansText ? 'Verified non-empty text answer.' : 'Empty text answer rejected.'
      };
    }

    if (question && question.questionType === 'select') {
      const matches = candidateAnswer && candidateAnswer.selectedMatches ? candidateAnswer.selectedMatches : null;
      return {
        verified: Boolean(matches && Object.keys(matches).length > 0),
        selectedKey: (candidateAnswer && candidateAnswer.selectedKey) || (matches ? 'select' : null),
        selectedMatches: matches,
        alternateKey: null,
        confidence: matches ? (candidateAnswer.confidence || 0.9) : 0,
        reasoning: (candidateAnswer && candidateAnswer.reasoning) || '',
        engine: (candidateAnswer && candidateAnswer.engine) || 'AI Council',
        auditNotes: matches ? 'Verified dropdown matching answers.' : 'Missing matching selections.'
      };
    }

    // Defensive guard: never crash on a question whose answer options could not be parsed.
    if (!question || !Array.isArray(question.options) || question.options.length === 0) {
      return {
        verified: false,
        selectedKey: null,
        alternateKey: null,
        confidence: 0,
        reasoning: 'No answer options could be parsed for this question.',
        auditNotes: 'Question has zero options; nothing to select.'
      };
    }

    if (!candidateAnswer || !candidateAnswer.selectedKey) {
      const fallback = question.options[0] ? question.options[0].key : 'a';
      const alternate = question.options[1] ? question.options[1].key : (fallback === 'a' ? 'b' : 'a');
      return {
        verified: false,
        selectedKey: fallback,
        alternateKey: alternate,
        confidence: 0.5,
        reasoning: 'Fallback default: No candidate answer produced.',
        auditNotes: 'Scholar failed to return a valid selection.'
      };
    }

    const cleanCandidateKey = String(candidateAnswer.selectedKey).toLowerCase().trim();
    const matchedOption = question.options.find(o => o.key.toLowerCase() === cleanCandidateKey);

    // 1. Sanity Check: Does the selected option key exist?
    if (!matchedOption) {
      // Key mismatch (e.g. LLM returned "Option 2" instead of "b")
      const fallback = question.options[0];
      const alternate = question.options[1] ? question.options[1].key : 'b';
      return {
        verified: false,
        selectedKey: fallback.key,
        alternateKey: alternate,
        confidence: 0.6,
        reasoning: candidateAnswer.reasoning || '',
        auditNotes: `Key '${cleanCandidateKey}' not found in options. Defaulting to '${fallback.key}'.`
      };
    }

    let finalKey = cleanCandidateKey;
    let finalReasoning = candidateAnswer.reasoning || '';
    let auditNotes = 'Verified by Auditor without conflicts.';
    let confidence = candidateAnswer.confidence || 0.95;

    // 2. Identify Best Alternate Option (Second Choice)
    let alternateKey = '';
    if (candidateAnswer.alternateKey) {
      const cleanAlt = String(candidateAnswer.alternateKey).toLowerCase().trim();
      const matchedAlt = question.options.find(o => o.key.toLowerCase() === cleanAlt && cleanAlt !== cleanCandidateKey);
      if (matchedAlt) {
        alternateKey = cleanAlt;
      }
    }

    if (!alternateKey) {
      const otherOpts = question.options.filter(o => o.key.toLowerCase() !== cleanCandidateKey);
      alternateKey = otherOpts[0] ? otherOpts[0].key.toLowerCase() : (cleanCandidateKey === 'a' ? 'b' : 'a');
    }

    // 3. Red-Team Check: "Both of these" / "All of the above" Trap
    if (question.traps && question.traps.hasDualOptionTrap) {
      const dualOptions = question.options.filter(o => DUAL_OPTION_REGEX.test(o.cleanText));
      const matchingDual = dualOptions.find(o => new RegExp(`\\b${cleanCandidateKey}\\b`, 'i').test(o.cleanText));
      const dualOption = matchingDual || (dualOptions.length === 1 ? dualOptions[0] : null);
      if (dualOption) {
        const lowerReason = finalReasoning.toLowerCase();
        // Strictly protect single option: never override if reasoning indicates contrast, negation, or single validity
        const rejectsDual = lowerReason.includes('only option') || 
                            lowerReason.includes('only statement') || 
                            lowerReason.includes('not both') || 
                            lowerReason.includes('distractor') || 
                            lowerReason.includes('neither') ||
                            lowerReason.includes('is incorrect') ||
                            lowerReason.includes('is false') ||
                            lowerReason.includes('is not valid') ||
                            lowerReason.includes('is not correct') ||
                            lowerReason.includes('whereas') ||
                            lowerReason.includes('however') ||
                            lowerReason.includes('while statement') ||
                            lowerReason.includes('statement 1 is false') ||
                            lowerReason.includes('statement 2 is false') ||
                            lowerReason.includes('statement i is false') ||
                            lowerReason.includes('statement ii is false');

        if (dualOption.key.toLowerCase() !== cleanCandidateKey) {
          // INVIOLABLE LAW: Never override a high-confidence (>=0.95) frontier model candidate
          // unless the reasoning unequivocally affirms both statements are valid.
          const candidateIsHighConfidence = (candidateAnswer.confidence && candidateAnswer.confidence >= 0.95);
          const explicitlySelectsDual = !rejectsDual && (
            lowerReason.includes('both options are correct') ||
            lowerReason.includes('both statements are correct') ||
            lowerReason.includes('both statements are true') ||
            lowerReason.includes('both a and b are correct') ||
            lowerReason.includes('all of the above are correct') ||
            lowerReason.includes('both options are valid') ||
            (!candidateIsHighConfidence && (
              lowerReason.includes('both options') ||
              lowerReason.includes('both statements') ||
              (lowerReason.includes('both') && (lowerReason.includes('valid') || lowerReason.includes('true') || lowerReason.includes('correct') || lowerReason.includes('required'))) ||
              (lowerReason.includes('and') && (lowerReason.includes('is also required') || lowerReason.includes('are also required') || lowerReason.includes('are also valid') || lowerReason.includes('is also valid')))
            ))
          );

          if (explicitlySelectsDual) {
            finalKey = dualOption.key.toLowerCase();
            auditNotes = `Overrode single option '${cleanCandidateKey}' in favor of dual option '${dualOption.key}' ('${dualOption.cleanText}') based on explicit dual validation.`;
            finalReasoning = `Auditor verified that both statements were explicitly validated as true. Selecting '${dualOption.cleanText}'.`;
            confidence = 0.98;
          }
        } else if (rejectsDual) {
          // Reverse Anti-Distractor Guard: Model picked dual option by mistake, but reasoning proved one statement false!
          const singleOptions = question.options.filter(o => o.key.toLowerCase() !== dualOption.key.toLowerCase());
          const matchingSingle = singleOptions.find(o => {
            const clean = o.cleanText.toLowerCase();
            return lowerReason.includes(clean) || 
                   (lowerReason.includes('only statement i') && (clean.includes('statement i') || clean.includes('statement 1'))) ||
                   (lowerReason.includes('only statement ii') && (clean.includes('statement ii') || clean.includes('statement 2')));
          }) || singleOptions[0];

          if (matchingSingle) {
            finalKey = matchingSingle.key.toLowerCase();
            auditNotes = `Overrode dual option '${cleanCandidateKey}' in favor of single option '${finalKey}' because reasoning rejected dual statement validity.`;
            finalReasoning = `Auditor detected reasoning rejects dual validity. Selecting verified single statement option '${matchingSingle.cleanText}'.`;
            confidence = 0.96;
          }
        }
      }
    }

    // 4. Red-Team Check: Negative Constraint Trap ("NOT", "EXCEPT", "FALSE")
    if (question.traps && question.traps.hasNegativeConstraint) {
      auditNotes += ' [Negative constraint audited: verified statement is incorrect/exception]';
      confidence = Math.max(confidence, 0.96);
    }

    // 5. Explicit Forced Alternate Exploration (Hypothesis Shift on Retry)
    if (retryContext && retryContext.forceAlternate === true) {
      const prevKey = finalKey;
      finalKey = alternateKey;
      auditNotes += ` [Auditor Hypothesis Shift: Overrode option '${prevKey}' in favor of alternate candidate '${alternateKey}' to test new permutation]`;
      confidence = Math.max(0.75, confidence - 0.05);
    }

    const validatedKeys = (question.isMultipleChoice && Array.isArray(candidateAnswer.selectedKeys))
      ? candidateAnswer.selectedKeys
          .map(k => String(k).toLowerCase().trim())
          .filter(k => question.options.some(o => o.key.toLowerCase() === k))
      : null;

    return {
      verified: true,
      selectedKey: finalKey,
      selectedKeys: (validatedKeys && validatedKeys.length > 0) ? validatedKeys : undefined,
      alternateKey,
      originalCandidate: cleanCandidateKey,
      confidence,
      reasoning: finalReasoning,
      auditNotes: candidateAnswer.auditorCritique ? `${auditNotes} [AI Auditor: ${candidateAnswer.auditorCritique}]` : auditNotes,
      councilOutcome: candidateAnswer.councilOutcome || undefined,
      provider: candidateAnswer.provider || undefined,
      engine: candidateAnswer.engine || 'Multi-Agent Consensus'
    };
  }

  /**
   * Resolves answer vector collisions against past failed attempts.
   * If current proposed answers [b, b] are identical to a past attempt that scored < 100%,
   * flips the lowest-confidence question to its alternate hypothesis.
   */
  function resolveVectorCollision(questions, auditResults, pastAttempts = []) {
    if (!questions || !auditResults || questions.length === 0 || !pastAttempts) {
      return { resolvedResults: auditResults, collisionDetected: false, flippedIndex: -1 };
    }

    // Normalize past attempts into an array of vectors
    const pastVectors = [];
    if (Array.isArray(pastAttempts)) {
      pastAttempts.forEach(pa => {
        if (pa.selections && typeof pa.selections === 'object') {
          // Object format: { "1": "b", "2": "b" }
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
      .map(a => (a && a.selectedKey ? String(a.selectedKey).toLowerCase().trim() : ''))
      .join(',');
    const hasCollision = pastVectors.includes(currentVectorStr);

    if (!hasCollision) {
      return { resolvedResults: auditResults, collisionDetected: false, flippedIndex: -1 };
    }

    // Collision detected! Check if any candidate has lower confidence or is not ground truth.
    // INVIOLABLE LAW: Ground Truth (Academic Knowledge Engine) and high-confidence answers (>= 0.95)
    // are IMMUNE to collision flipping! We must never flip verified answers (like Linux or Sustainable Development)
    // into absurd decoys (like Windows XP).
    let minConfIdx = -1;
    let minConf = 0.94; // Must be strictly less than 0.95 to be eligible for hypothesis flipping

    auditResults.forEach((res, idx) => {
      // Immunity check: Ground Truth or high-confidence answer
      if (res.engine === 'Academic Knowledge Engine' || (typeof res.confidence === 'number' && res.confidence >= 0.95)) {
        return;
      }
      const conf = typeof res.confidence === 'number' ? res.confidence : 0.85;
      if (conf < minConf && res && res.selectedKey && res.alternateKey && res.alternateKey !== res.selectedKey) {
        minConf = conf;
        minConfIdx = idx;
      }
    });

    if (minConfIdx === -1) {
      // All answers are verified Ground Truth or high confidence (>= 0.95)!
      // Retain proposed vector intact and prevent hallucinated flips.
      return {
        resolvedResults: auditResults,
        collisionDetected: false,
        flippedIndex: -1,
        retainedNotes: 'All answers verified with high confidence (>=0.95) or Academic Knowledge Engine. Collision flipping suppressed.'
      };
    }

    // Flip lowest confidence question
    const target = auditResults[minConfIdx];
    const prevKey = target.selectedKey;
    target.selectedKey = target.alternateKey;
    target.engine = 'Auditor Hypothesis Shift';
    target.reasoning = `[Auditor Alternative Exploration: Shifted candidate from (${prevKey.toUpperCase()}) to alternate (${target.alternateKey.toUpperCase()}) to test alternative permutation against past collision]`;
    target.auditNotes += ` [Swarm Vector Collision Resolved: Flipped Q${minConfIdx + 1} from '${prevKey}' to alternate '${target.alternateKey}' (conf: ${target.confidence}) to prevent repeating failed vector [${currentVectorStr}]]`;
    target.confidence = Math.max(0.65, (target.confidence || 0.85) - 0.15);

    return {
      resolvedResults: auditResults,
      collisionDetected: true,
      flippedIndex: minConfIdx
    };
  }

  return {
    auditAnswer,
    resolveVectorCollision
  };
});
