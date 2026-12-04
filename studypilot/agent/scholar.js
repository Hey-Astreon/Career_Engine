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
      try {
        const optionsStr = (question.options || []).map(o => `(${o.key}) ${o.cleanText}`).join('\n');
        const prompt = `Course: ${courseContext}\nQuestion: ${question.questionText}\n${optionsStr ? `Options:\n${optionsStr}\n` : ''}\nReturn strictly valid JSON evaluating options before choosing:\n{"option_evaluations":{"a":"...","b":"..."},"summary":"...","alternateKey":"b","selectedKey":"a","confidence":0.92}`;

        const raw = await session.prompt(prompt);
        const stripped = String(raw || '').replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
        const match = stripped.match(/\{[\s\S]*\}/);
        return JSON.parse(match ? match[0] : stripped);
      } finally {
        try { session.destroy(); } catch (e) {}
      }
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

  function formatRuntimeError(rawMsg) {
    const msg = String(rawMsg || '').trim();
    if (/context invalidated|receiving end does not exist/i.test(msg)) {
      return 'StudyPilot was reloaded in edge://extensions. Refresh this tab once (F5) to reconnect — Moodle keeps your saved answers.';
    }
    if (/port closed before a response/i.test(msg)) {
      return 'Background worker connection closed mid-solve (30s MV3 timeout or extension reload). Retry solve once.';
    }
    return msg || 'Background AI worker returned an empty response.';
  }

  // 3. Resilient MV3 Relayer (Long-Lived Keep-Alive Port + sendMessage Fallback + Explicit Diagnostics)
  async function invokeBackgroundAction(action, payload = {}, timeoutMs = 65000) {
    if (typeof chrome === 'undefined' || !chrome.runtime) {
      return { success: false, error: 'Chrome runtime unavailable.' };
    }

    // Prefer persistent port with 4s keep-alive pings so MV3 never terminates SW mid-jury!
    if (typeof chrome.runtime.connect === 'function') {
      const portAttempt = await new Promise((resolve) => {
        let settled = false;
        let keepAlive = null;
        let port = null;
        const cleanup = () => {
          if (keepAlive) clearInterval(keepAlive);
          try { if (port) port.disconnect(); } catch (e) {}
        };
        const safetyTimer = setTimeout(() => {
          if (!settled) {
            settled = true;
            cleanup();
            resolve({ _portRetryable: false, success: false, error: `Background request timed out after ${Math.round(timeoutMs / 1000)}s.` });
          }
        }, timeoutMs);

        try {
          const reqId = `sp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          port = chrome.runtime.connect({ name: 'studypilot-ai-stream' });
          keepAlive = setInterval(() => {
            try { port.postMessage({ action: 'PING' }); } catch (e) {}
          }, 4000);

          port.onMessage.addListener((msg) => {
            if (!msg || msg.action === 'PONG' || msg.requestId !== reqId) return;
            if (!settled) {
              settled = true;
              clearTimeout(safetyTimer);
              cleanup();
              resolve(msg);
            }
          });

          let posted = false;
          port.onDisconnect.addListener(() => {
            if (settled) return;
            settled = true;
            clearTimeout(safetyTimer);
            if (keepAlive) clearInterval(keepAlive);
            const lastErr = (chrome.runtime && chrome.runtime.lastError && chrome.runtime.lastError.message) || '';
            const nonRetryable = /context invalidated|receiving end does not exist/i.test(lastErr) || posted;
            resolve({ _portRetryable: !nonRetryable, success: false, error: formatRuntimeError(lastErr) });
          });

          port.postMessage({ requestId: reqId, action, payload });
          posted = true;
        } catch (err) {
          if (!settled) {
            settled = true;
            clearTimeout(safetyTimer);
            cleanup();
            const errMsg = (err && err.message) || '';
            resolve({ _portRetryable: !/context invalidated|receiving end does not exist/i.test(errMsg), success: false, error: formatRuntimeError(errMsg) });
          }
        }
      });

      if (!portAttempt._portRetryable || (portAttempt && portAttempt.result)) {
        return portAttempt;
      }
    }

    if (typeof chrome.runtime.sendMessage !== 'function') {
      return { success: false, error: 'Chrome messaging API unavailable.' };
    }

    return new Promise((resolve) => {
      let isDone = false;
      const safetyTimer = setTimeout(() => {
        if (!isDone) {
          isDone = true;
          console.warn(`[Scholar] Background relay timed out after ${Math.round(timeoutMs / 1000)}s.`);
          resolve({ success: false, error: `Background AI timed out after ${Math.round(timeoutMs / 1000)}s.` });
        }
      }, timeoutMs);

      try {
        chrome.runtime.sendMessage({ action, payload }, (response) => {
          if (isDone) return;
          isDone = true;
          clearTimeout(safetyTimer);

          const runtimeErrMsg = (chrome.runtime && chrome.runtime.lastError && chrome.runtime.lastError.message) || '';
          if (runtimeErrMsg) {
            console.warn('[Scholar] Chrome runtime message error:', runtimeErrMsg);
          }

          if (response && (response.success || response.result)) {
            resolve(response);
          } else {
            resolve({
              success: false,
              error: runtimeErrMsg
                ? formatRuntimeError(runtimeErrMsg)
                : ((response && response.error) || 'Background worker returned empty response.')
            });
          }
        });
      } catch (err) {
        if (isDone) return;
        isDone = true;
        clearTimeout(safetyTimer);
        console.warn('[Scholar] sendMessage exception:', err);
        resolve({ success: false, error: formatRuntimeError(err && err.message) });
      }
    });
  }

  async function solveWithBackgroundRelay(question, courseContext, config = {}) {
    const response = await invokeBackgroundAction('SOLVE_QUESTION_SWARM', { question, courseContext, config }, 65000);
    if (response && response.success && response.result) {
      return response.result;
    }
    if (response && response.result && !response.result.failed) {
      return response.result;
    }
    return buildExplicitFailure((response && response.error) || (response && response.result && response.result.reasoning) || 'Background AI worker unavailable.');
  }

  async function solveQuestion(question, courseContext, config = {}) {
    const cloudResult = await solveWithBackgroundRelay(question, courseContext, config);
    const hasCloudAnswer = Boolean(
      cloudResult && !cloudResult.failed && (
        cloudResult.selectedKey ||
        (Array.isArray(cloudResult.selectedKeys) && cloudResult.selectedKeys.length > 0) ||
        (cloudResult.selectedMatches && Object.keys(cloudResult.selectedMatches).length > 0)
      )
    );
    if (hasCloudAnswer) {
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
    const response = await invokeBackgroundAction('AUDIT_DELTA_CANDIDATES', payload, 38000);
    if (response && response.success && response.result) {
      return response.result;
    }
    return { action: 'keep_prior', contradicted: false, reason: (response && response.error) || 'Empty audit response.' };
  }

  async function challengeAnswerWithSkeptic(payload = {}) {
    const response = await invokeBackgroundAction('CHALLENGE_ANSWER_SKEPTIC', payload, 38000);
    if (response && response.success && response.result) {
      return response.result;
    }
    return null;
  }

  return {
    solveQuestion,
    auditDeltaCandidates,
    challengeAnswerWithSkeptic
  };
});
