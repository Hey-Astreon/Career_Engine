/**
 * Agent 2: The Scholar (Cloud Jury & Local Inference Relay)
 * --------------------------------------------------------
 * Delegates inference to the MV3 Background Worker's Parallel Blind Jury
 * (Groq + Google Gemini + NVIDIA NIM + Cerebras) using Think-First CoT,
 * falling back to on-device Chrome AI Nano if cloud endpoints are unreachable.
 * Never returns hardcoded quiz answers or guesses option 'a'.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotScholar = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 1. On-Device Chrome Built-in AI (window.ai Gemini Nano)
  async function solveWithLocalGeminiNano(question, courseContext) {
    if (typeof window === 'undefined' || !window.ai || !window.ai.languageModel) {
      return null;
    }
    try {
      const capabilities = await window.ai.languageModel.capabilities();
      if (capabilities.available === 'no') return null;

      const session = await window.ai.languageModel.create({
        systemPrompt: 'You are a university academic subject-matter expert. Analyze every option step-by-step FIRST before picking your final answer. Return valid JSON only.',
        temperature: 0.0,
        topK: 1
      });

      const optionsStr = (question.options || []).map(o => `(${o.key}) ${o.cleanText}`).join('\n');
      const prompt = `Course: ${courseContext}\nQuestion: ${question.questionText}\nOptions:\n${optionsStr}\n\nReturn strictly valid JSON evaluating options before choosing:\n{"option_evaluations":{"a":"...","b":"..."},"summary":"...","alternateKey":"b","selectedKey":"a","confidence":0.92}`;

      const raw = await session.prompt(prompt);
      session.destroy();

      const cleaned = raw.replace(/^```json/i, '').replace(/```$/, '').trim();
      return JSON.parse(cleaned);
    } catch (e) {
      console.warn('[Scholar] Local Gemini Nano fallback:', e);
      return null;
    }
  }

  // 2. Explicit Failure Signal (Zero Hardcoded Answer Dictionaries / Zero Guessing)
  function buildExplicitFailure(errorDetail = '') {
    return {
      failed: true,
      selectedKey: null,
      alternateKey: null,
      reasoning: errorDetail || 'All AI providers unavailable or timed out. Refusing to blindly guess an option.',
      error: errorDetail || 'AI Cascade Unavailable',
      confidence: 0,
      engine: 'AI Cascade Unavailable'
    };
  }

  // 3. Background Relayer (32s Parallel Blind Jury + Devil's Advocate Watchdog)
  async function solveWithBackgroundRelay(question, courseContext, config = {}) {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      return new Promise((resolve) => {
        let isDone = false;
        const safetyTimer = setTimeout(() => {
          if (!isDone) {
            isDone = true;
            console.warn('[Scholar] Background relay timed out after 42s.');
            resolve(buildExplicitFailure('Background AI jury timed out after 42s.'));
          }
        }, 42000);

        try {
          chrome.runtime.sendMessage(
            {
              action: 'SOLVE_QUESTION_SWARM',
              payload: { question, courseContext, config }
            },
            (response) => {
              if (isDone) return;
              isDone = true;
              clearTimeout(safetyTimer);

              if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) {
                console.warn('[Scholar] Chrome runtime message error:', chrome.runtime.lastError.message);
              }

              if (response && response.success && response.result) {
                resolve(response.result);
              } else {
                const errReason = (response && response.error) || 'Background solve returned empty response.';
                console.warn('[Scholar] Background solve unavailable:', response);
                resolve(buildExplicitFailure(errReason));
              }
            }
          );
        } catch (err) {
          if (isDone) return;
          isDone = true;
          clearTimeout(safetyTimer);
          console.warn('[Scholar] sendMessage exception:', err);
          resolve(buildExplicitFailure(err.message || 'Runtime sendMessage failed.'));
        }
      });
    }

    return buildExplicitFailure('Chrome runtime unavailable.');
  }

  async function solveQuestion(question, courseContext, config = {}) {
    const cloudResult = await solveWithBackgroundRelay(question, courseContext, config);
    if (cloudResult && !cloudResult.failed && cloudResult.selectedKey) {
      return cloudResult;
    }

    const nanoResult = await solveWithLocalGeminiNano(question, courseContext);
    if (nanoResult && nanoResult.selectedKey) {
      return {
        ...nanoResult,
        reasoning: nanoResult.summary || nanoResult.reasoning || '',
        engine: 'Gemini Nano (On-Device Fallback)'
      };
    }

    return cloudResult;
  }

  async function auditDeltaCandidates(payload = {}) {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      return new Promise((resolve) => {
        let isDone = false;
        const timer = setTimeout(() => {
          if (!isDone) {
            isDone = true;
            resolve({ action: 'keep_prior', contradicted: false, reason: 'Delta audit timed out.' });
          }
        }, 30000);
        try {
          chrome.runtime.sendMessage(
            { action: 'AUDIT_DELTA_CANDIDATES', payload },
            (response) => {
              if (isDone) return;
              isDone = true;
              clearTimeout(timer);
              if (response && response.success && response.result) {
                resolve(response.result);
              } else {
                resolve({ action: 'keep_prior', contradicted: false, reason: (response && response.error) || 'Empty audit response.' });
              }
            }
          );
        } catch (err) {
          if (isDone) return;
          isDone = true;
          clearTimeout(timer);
          resolve({ action: 'keep_prior', contradicted: false, reason: err.message || 'Runtime sendMessage error.' });
        }
      });
    }
    return { action: 'keep_prior', contradicted: false, reason: 'Chrome runtime unavailable.' };
  }

  async function challengeAnswerWithSkeptic(payload = {}) {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      return new Promise((resolve) => {
        let isDone = false;
        const timer = setTimeout(() => {
          if (!isDone) {
            isDone = true;
            resolve(null);
          }
        }, 32000);
        try {
          chrome.runtime.sendMessage(
            { action: 'CHALLENGE_ANSWER_SKEPTIC', payload },
            (response) => {
              if (isDone) return;
              isDone = true;
              clearTimeout(timer);
              if (response && response.success && response.result) {
                resolve(response.result);
              } else {
                resolve(null);
              }
            }
          );
        } catch (err) {
          if (isDone) return;
          isDone = true;
          clearTimeout(timer);
          resolve(null);
        }
      });
    }
    return null;
  }

  return {
    solveQuestion,
    auditDeltaCandidates,
    challengeAnswerWithSkeptic
  };
});
