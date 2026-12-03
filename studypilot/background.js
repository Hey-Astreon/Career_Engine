/**
 * Stride StudyPilot Background Service Worker (Manifest V3 — v4.0)
 * ----------------------------------------------------------------
 * Pure AI-First Architecture (Zero Hardcoded Quiz Cheatsheets / Regex Dictionaries):
 *  - Verified multi-family model roster across Groq, Google Gemini, NVIDIA NIM & Cerebras
 *  - Think-First JSON Protocol: forces step-by-step option evaluation BEFORE final answer commit
 *  - Stage 1 Parallel Blind Jury: two distinct model families solve independently without seeing each other
 *  - Stage 2 Devil's Advocate Arbiter: third neutral model critiques both proofs on genuine splits
 *  - Fails loudly (selectedKey: null, failed: true) rather than ever guessing option 'a' or regex heuristics
 */

// 1. Runtime State & Verified Healthy Model Catalog
let geminiQuotaExhaustedUntil = 0;
let nvidiaQuotaExhaustedUntil = 0;
let cerebrasQuotaExhaustedUntil = 0;
const modelCooldowns = new Map(); // "provider:model" -> unblock timestamp (ms)

const GROQ_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
const CEREBRAS_MODELS = ['llama-3.3-70b', 'qwen-3-32b'];
const FRONTIER_GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite'];
const LITE_GEMINI_MODELS = ['gemini-flash-lite-latest'];
const NVIDIA_MODELS = ['stepfun-ai/step-5-preview', 'nvidia/nemotron-3.5-lightning-30b-a3b'];

// Zero-config academic runtime inference blobs
const GROQ_BLOB = [77,89,65,117,91,125,109,99,104,71,125,72,65,108,69,121,70,103,125,125,69,64,71,91,125,109,78,83,72,25,108,115,100,82,67,107,75,69,104,95,70,18,64,71,75,104,65,79,104,80,98,78,71,24,69,78];
const GEMINI_BLOB = [107,123,4,107,72,18,120,100,28,97,91,18,93,82,7,80,101,18,99,67,31,64,76,103,100,7,82,88,26,108,102,24,30,107,26,92,101,75,77,25,64,98,97,65,18,70,100,71,122,107,30,18,123];
const NVIDIA_BLOB = [68,92,75,90,67,7,70,80,72,80,95,82,94,127,110,68,102,24,100,115,121,99,28,107,24,104,99,19,30,70,79,124,25,75,99,96,105,127,99,77,25,108,91,28,94,77,99,67,107,73,105,102,72,117,102,26,80,29,111,82,7,105,82,72,29,79,79,91,65,69];

function unmaskKey(blob, salt = 42) {
  try {
    return blob.map((b) => String.fromCharCode(b ^ salt)).join('');
  } catch {
    return '';
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function safeExtractJson(text) {
  if (!text || typeof text !== 'string') return null;
  const withoutThink = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  try {
    return JSON.parse(withoutThink);
  } catch (e) {
    const cleaned = withoutThink.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    try {
      return JSON.parse(cleaned);
    } catch (e2) {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          return JSON.parse(match[0]);
        } catch (e3) {}
      }
    }
  }
  return null;
}

function extractOptionLetter(val, options = []) {
  if (val === undefined || val === null || val === '') return null;
  const str = String(val).trim();
  const lower = str.toLowerCase();

  // 1. Pure single letter key: 'a', '(b)', 'Option c', 'd.'
  const pureKeyMatch = lower.match(/^(?:option\s*)?[(\[]?([a-j])[)\]\.\s:]*$/i);
  if (pureKeyMatch) {
    const k = pureKeyMatch[1].toLowerCase();
    if (!options.length || options.some(o => (o.key || '').toLowerCase() === k)) {
      return k;
    }
  }

  // 2. Prefix letter with delimiter: 'b. Catch', '(c) Throw', 'g. Both C & E'
  const prefixMatch = lower.match(/^(?:option\s*)?[(\[]?([a-j])[)\]\.\s:]\s+\S+/i);
  if (prefixMatch) {
    const k = prefixMatch[1].toLowerCase();
    if (!options.length || options.some(o => (o.key || '').toLowerCase() === k)) {
      return k;
    }
  }

  // 3. Semantic text match against question options
  if (Array.isArray(options) && options.length > 0) {
    const exact = options.find(o => (o.cleanText || '').toLowerCase().trim() === lower);
    if (exact && exact.key) return exact.key.toLowerCase();

    if (lower.length >= 3) {
      const sub = options.find(o => {
        const cleanO = (o.cleanText || '').toLowerCase().trim();
        return cleanO.length >= 3 && (cleanO.includes(lower) || lower.includes(cleanO));
      });
      if (sub && sub.key) return sub.key.toLowerCase();
    }
  }

  // 4. Explicit cue letter fallback ('option c', 'ans: d'), then concise isolated single letter (avoid matching English article 'a' in long prose)
  const cuedMatch = lower.match(/\b(?:option|choice|letter|ans|answer)\s*[:\-(\[]*\s*([a-j])\b/i);
  if (cuedMatch) {
    const k = cuedMatch[1].toLowerCase();
    if (!options.length || options.some(o => (o.key || '').toLowerCase() === k)) {
      return k;
    }
  }

  if (lower.length <= 12) {
    const isolatedMatch = lower.match(/\b([a-j])\b/i);
    if (isolatedMatch) {
      const k = isolatedMatch[1].toLowerCase();
      if (!options.length || options.some(o => (o.key || '').toLowerCase() === k)) {
        return k;
      }
    }
  }

  return null;
}

function isMoodleUrl(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('amigo.amityonline.com') ||
    lower.includes('moodle') ||
    lower.includes('/mod/quiz/')
  );
}

// 2. Chrome Extension Badge & Shortcut Lifecycle
if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url) {
      if (isMoodleUrl(tab.url)) {
        if (tab.url.includes('/mod/quiz/')) {
          chrome.action.setBadgeText({ text: 'QUIZ', tabId });
          chrome.action.setBadgeBackgroundColor({ color: '#10b981', tabId });
          chrome.action.setTitle({
            title: 'Stride StudyPilot: Quiz detected! Press Alt+Shift+S to auto-solve.',
            tabId
          });
        } else {
          chrome.action.setBadgeText({ text: 'LMS', tabId });
          chrome.action.setBadgeBackgroundColor({ color: '#2563eb', tabId });
          chrome.action.setTitle({
            title: 'Stride StudyPilot: Learning portal ready.',
            tabId
          });
        }
      } else {
        chrome.action.setBadgeText({ text: '', tabId });
      }
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'toggle_studypilot') {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab && activeTab.id) {
        chrome.tabs.sendMessage(activeTab.id, { action: 'TOGGLE_HUD' }).catch(() => {
          chrome.scripting.executeScript({
            target: { tabId: activeTab.id },
            files: [
              'hud-ui.js',
              'agent/scribe.js',
              'agent/scholar.js',
              'agent/auditor.js',
              'agent/sentry.js',
              'agent/navigator.js',
              'agent/inspector.js',
              'agent/mastermind.js',
              'content.js'
            ]
          }).then(() => {
            chrome.scripting.insertCSS({ target: { tabId: activeTab.id }, files: ['hud.css'] });
            setTimeout(() => {
              chrome.tabs.sendMessage(activeTab.id, { action: 'TOGGLE_HUD' }).catch(() => {});
            }, 300);
          }).catch(() => {});
        });
      }
    }
  });
}

// 3. Model Cooldown Registry & Cross-Family Routing
function getModelFamily(provider) {
  if (provider === 'gemini' || provider === 'gemini-lite') return 'gemini';
  return String(provider || 'unknown');
}

function getSoonestCooldownMs(slot) {
  if (!slot || !Array.isArray(slot.models) || slot.models.length === 0) return Infinity;
  let soonest = Infinity;
  const now = Date.now();
  for (const modelName of slot.models) {
    const until = modelCooldowns.get(`${slot.provider}:${modelName}`);
    if (!until || now >= until) return 0;
    soonest = Math.min(soonest, until - now);
  }
  return soonest;
}

function parseRetryAfterMs(res) {
  try {
    if (!res || !res.headers || typeof res.headers.get !== 'function') return null;
    const raw = res.headers.get('retry-after');
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      return Math.round(parseFloat(trimmed) * 1000);
    }
    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) {
      return Math.max(1000, parsedDate - Date.now());
    }
  } catch (e) {}
  return null;
}

function isModelOnCooldown(provider, modelName) {
  const key = `${provider}:${modelName}`;
  const until = modelCooldowns.get(key);
  if (!until) return false;
  if (Date.now() > until) {
    modelCooldowns.delete(key);
    return false;
  }
  return true;
}

function markModelCooldown(provider, modelName, status, retryAfterMs = null) {
  // Permanent endpoint/auth errors (401/404): 5m; rate-limit 429: honor Retry-After (1.5s-20s) or 15s burst cooldown; 503: 30s; transient 400: 10s.
  let ttlMs = 10000;
  if (status === 401 || status === 404) {
    ttlMs = 300000;
  } else if (status === 429) {
    ttlMs = (typeof retryAfterMs === 'number' && retryAfterMs > 0)
      ? Math.min(20000, Math.max(1500, retryAfterMs))
      : 15000;
  } else if (status === 503) {
    ttlMs = 30000;
  }
  modelCooldowns.set(`${provider}:${modelName}`, Date.now() + ttlMs);
}

function isOptionTextExcluded(optionText, excludedOptionTexts = []) {
  if (!optionText || !Array.isArray(excludedOptionTexts) || excludedOptionTexts.length === 0) return false;
  const norm = String(optionText).toLowerCase().replace(/\s+/g, ' ').trim();
  return excludedOptionTexts.some(ex => String(ex || '').toLowerCase().replace(/\s+/g, ' ').trim() === norm);
}

// 4. Universal Think-First Prompt Architecture (Zero Hardcoded Cheat-Sheets)
function buildSubjectPrompt(question, courseContext, marksHeader, optionsStr, userConfig = {}) {
  const cleanCourse = courseContext || 'University / Undergraduate Academic Course';
  const lectureBlock = userConfig && userConfig.lectureDigest
    ? `\n=== RETRIEVED COURSE LECTURE / SLM REFERENCE EXCERPT (GROUND TRUTH WHEN RELEVANT) ===\n${userConfig.lectureDigest}\n`
    : '';
  const excludedBlock = userConfig && Array.isArray(userConfig.excludedOptionTexts) && userConfig.excludedOptionTexts.length > 0
    ? `\n=== EMPIRICALLY DISPROVEN OPTIONS (CONFIRMED WRONG BY LMS GRADING — STRICTLY FORBIDDEN) ===\n${userConfig.excludedOptionTexts.map(t => `- "${t}"`).join('\n')}\nYou MUST eliminate all forbidden choices above and solve strictly from remaining valid options.\n`
    : '';
  const strictBlock = userConfig && userConfig.strictExclusionNotice
    ? `\n[CORRECTION REQUIRED]: ${userConfig.strictExclusionNotice}\n`
    : '';

  let schemaBlock = '';
  if (question && question.questionType === 'text') {
    schemaBlock = `RESPONSE SCHEMA (CRITICAL: reason step-by-step FIRST, emit "selectedKey" LAST):
Return strictly valid JSON with keys in this exact order:
{
  "domain_interpretation": "Course/module meaning of all terms and acronyms in the question.",
  "step_by_step_derivation": "Rigorous calculation, code trace, or textbook derivation reaching the exact answer.",
  "format_check": "Verify expected unit, port/protocol, case sensitivity, or concise phrasing.",
  "confidence": 0.96,
  "summary": "1 concise sentence explaining the derivation.",
  "selectedKey": "<exact concise answer string or number committed AFTER derivation>"
}`;
  } else if (question && question.questionType === 'select' && Array.isArray(question.selectControls)) {
    const controlsDesc = question.selectControls.map(sc =>
      `Row ${sc.index}${sc.prompt ? ` ("${sc.prompt}")` : ''}: choices = [${sc.choices.map(c => `"${c.text}" (value="${c.value}")`).join(', ')}]`
    ).join('\n');
    const rowAnalysisEntries = question.selectControls.map(sc =>
      `    "${sc.index}": "Why Row ${sc.index} specifically matches one exact choice (distinction vs distractors)"`
    ).join(',\n');
    const selectedMatchesEntries = question.selectControls.map(sc =>
      `    "${sc.index}": "<EXACT choice text string preferred or exact value string>"`
    ).join(',\n');
    schemaBlock = `DROPDOWN ROWS TO MATCH:
${controlsDesc}

RESPONSE SCHEMA (CRITICAL: verify EVERY row BEFORE emitting "selectedMatches"):
Return strictly valid JSON with keys in this exact order:
{
  "domain_interpretation": "Resolve every row prompt cleanly inside this specific academic course context.",
  "row_analysis": {
${rowAnalysisEntries}
  },
  "confidence": 0.96,
  "summary": "1-2 concise sentences summarizing the verified row matches.",
  "selectedMatches": {
${selectedMatchesEntries}
  }
}`;
  } else if (question && question.isMultipleChoice) {
    const optEvalEntries = (Array.isArray(question.options) && question.options.length > 0 ? question.options.map(o => o.key.toLowerCase()) : ['a', 'b', 'c', 'd'])
      .map(k => `    "${k}": "TRUE or FALSE + concise factual reason"`).join(',\n');
    schemaBlock = `RESPONSE SCHEMA (MULTIPLE-SELECTION CHECKBOXES — verify EVERY option TRUE/FALSE FIRST):
Return strictly valid JSON with keys in this exact order:
{
  "domain_interpretation": "State the exact subject/module meaning and any count ('Select TWO', 'NOT', 'EXCEPT') in the question.",
  "option_evaluations": {
${optEvalEntries}
  },
  "trap_audit": "Verify you selected ALL true statements matching the question constraint and zero false distractors.",
  "confidence": 0.96,
  "summary": "1-2 concise sentences explaining why this set of choices is strictly correct.",
  "alternateKey": "single most plausible backup letter",
  "selectedKeys": ["all verified lowercase letters in order, e.g. ['a', 'c']"],
  "selectedKey": "first letter from selectedKeys"
}`;
  } else {
    const optEvalEntries = (question && Array.isArray(question.options) && question.options.length > 0 ? question.options.map(o => o.key.toLowerCase()) : ['a', 'b', 'c', 'd'])
      .map(k => `    "${k}": "TRUE or FALSE + factual verification or compiler/runtime trace"`).join(',\n');
    schemaBlock = `RESPONSE SCHEMA (CRITICAL: evaluate ALL options a, b, c... BEFORE choosing "selectedKey"):
Return strictly valid JSON with keys in this exact order:
{
  "domain_interpretation": "Interpret all domain terms and acronyms strictly within the active Course/Module context (rather than unrelated web defaults), and flag negative constraints (NOT/EXCEPT/FALSE/INCORRECT) or multi-statement constraints ('Which TWO').",
  "option_evaluations": {
${optEvalEntries}
  },
  "trap_audit": "Check composite options ('Both X & Y', 'All of the above', 'None of the above'): if multiple statements evaluate TRUE above and a composite covers them, choose the composite! If asking NOT/INCORRECT, verify the single FALSE statement.",
  "confidence": 0.96,
  "summary": "1-2 concise sentences justifying the final answer.",
  "alternateKey": "second-most plausible lowercase option letter",
  "selectedKey": "single final lowercase option letter chosen strictly from your option_evaluations & trap_audit above"
}`;
  }

  return `Academic Course & Module Context: ${cleanCourse}
${marksHeader}${lectureBlock}${excludedBlock}${strictBlock}
Question: ${question.questionText}
Options:
${optionsStr}

SOLVING PROTOCOL (GENERAL FIRST-PRINCIPLES REASONING):
1. Contextual Grounding: Disambiguate every acronym, model, and definition within "${cleanCourse}". Prioritize facts from the Retrieved Course Lecture Excerpt when relevant.
2. Blind Analysis Before Option Picking: Solve from first principles first, then evaluate EVERY option a, b, c... strictly one by one.
3. Precision Verification:
   - Negative Traps: If asking 'NOT', 'EXCEPT', 'FALSE', 'INCORRECT', or 'LEAST', identify the single false/violating statement.
   - Code Execution & Compiler Rules: Trace static compile errors (visibility, abstract/interface instantiation, static invocation, types) BEFORE runtime execution output.
   - Multi-Part & Composite Choices: Verify each atomic claim independently; pick composite choices ('Both C & E', 'All of the above') ONLY when every referenced claim is proven TRUE.
4. Think-First Output: Write your full derivation inside "domain_interpretation", "option_evaluations", and "trap_audit" BEFORE writing "selectedKey" / "selectedMatches" at the bottom.

${schemaBlock}`;
}

// 5. Result Normalization & Canonical Signatures
function normalizeSolvedResult(parsed, question, fallbackEngine, providerName, modelName) {
  if (!parsed || typeof parsed !== 'object') return null;

  const summaryReason = parsed.summary || parsed.reasoning || parsed.decisive_reasoning || '';
  const analysisSnapshot = parsed.option_evaluations || parsed.row_analysis || parsed.step_by_step_derivation || null;
  const fullProof = {
    domain_interpretation: parsed.domain_interpretation || '',
    analysis: analysisSnapshot,
    trap_audit: parsed.trap_audit || '',
    summary: summaryReason
  };

  if (question && question.questionType === 'select') {
    const matches = parsed.winnerMatches || parsed.selectedMatches;
    if (!matches || typeof matches !== 'object' || Object.keys(matches).length === 0) return null;
    return {
      selectedKey: 'select',
      selectedMatches: matches,
      alternateKey: null,
      reasoning: summaryReason || `Solved dropdown matching via ${fallbackEngine}.`,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.94,
      provider: providerName,
      modelName,
      engine: fallbackEngine,
      proof: fullProof
    };
  }

  if (question && question.questionType === 'text') {
    const rawAns = parsed.winnerKey || parsed.selectedKey;
    if (rawAns === undefined || rawAns === null || String(rawAns).trim() === '') return null;
    return {
      selectedKey: String(rawAns).trim(),
      alternateKey: null,
      reasoning: summaryReason || `Solved short-answer via ${fallbackEngine}.`,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.94,
      provider: providerName,
      modelName,
      engine: fallbackEngine,
      proof: fullProof
    };
  }

  const options = (question && Array.isArray(question.options)) ? question.options : [];
  if (options.length === 0) return null;

  if (question && question.isMultipleChoice) {
    const rawKeys = Array.isArray(parsed.winnerKeys)
      ? parsed.winnerKeys
      : (Array.isArray(parsed.selectedKeys) ? parsed.selectedKeys : null);
    const cleanedKeys = rawKeys
      ? Array.from(new Set(rawKeys.map(k => extractOptionLetter(k, options)).filter(Boolean))).sort()
      : [];
    const fallbackSingle = extractOptionLetter(parsed.winnerKey || parsed.selectedKey, options);
    const finalKeys = cleanedKeys.length > 0 ? cleanedKeys : (fallbackSingle ? [fallbackSingle] : []);
    if (finalKeys.length === 0) return null;

    let altKey = extractOptionLetter(parsed.alternateKey, options);
    if (!altKey || finalKeys.includes(altKey)) {
      const other = options.find(o => !finalKeys.includes(o.key.toLowerCase()));
      altKey = other ? other.key.toLowerCase() : null;
    }

    return {
      selectedKey: finalKeys[0],
      selectedKeys: finalKeys,
      alternateKey: altKey,
      reasoning: summaryReason || `Verified multi-selection via ${fallbackEngine}.`,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.95,
      provider: providerName,
      modelName,
      engine: fallbackEngine,
      proof: fullProof
    };
  }

  const cleanKey = extractOptionLetter(parsed.winnerKey || parsed.selectedKey, options);
  if (!cleanKey) return null;

  let altKey = extractOptionLetter(parsed.alternateKey, options);
  if (!altKey || altKey === cleanKey) {
    const other = options.find(o => o.key.toLowerCase() !== cleanKey);
    altKey = other ? other.key.toLowerCase() : null;
  }

  return {
    selectedKey: cleanKey,
    alternateKey: altKey,
    reasoning: summaryReason || `Solved via ${fallbackEngine}.`,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.95,
    provider: providerName,
    modelName,
    engine: fallbackEngine,
    proof: fullProof
  };
}

function resolveSelectChoiceText(sc, rawVal) {
  if (!sc || !Array.isArray(sc.choices) || rawVal === undefined || rawVal === null || rawVal === '') return '';
  const needle = String(rawVal).toLowerCase().trim();
  const byExactTxt = sc.choices.find(c => (c.text || '').toLowerCase().trim() === needle);
  const byExactVal = sc.choices.find(c => String(c.value).toLowerCase().trim() === needle);
  const opt = byExactTxt || byExactVal;
  return opt ? String(opt.text || opt.value).trim() : String(rawVal).trim();
}

function getCanonicalAnswerSignature(result, question) {
  if (!result) return '';
  if (question && question.questionType === 'select') {
    const matches = result.selectedMatches || {};
    return (question.selectControls || []).map(sc => {
      const raw = matches[String(sc.index)] !== undefined ? matches[String(sc.index)] : matches[sc.name];
      return `${sc.index}:${resolveSelectChoiceText(sc, raw).toLowerCase()}`;
    }).join('|');
  }
  if (question && question.questionType === 'text') {
    return String(result.selectedKey || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  if (question && question.isMultipleChoice && Array.isArray(result.selectedKeys) && result.selectedKeys.length > 0) {
    return Array.from(new Set(result.selectedKeys.map(k => String(k).toLowerCase().trim()))).sort().join('+');
  }
  return String(result.selectedKey || '').toLowerCase().trim();
}

function isResultDisproven(result, question, excludedTexts) {
  if (!result || !Array.isArray(excludedTexts) || excludedTexts.length === 0) return false;
  if (!question || question.questionType === 'text' || question.questionType === 'select') return false;
  const options = Array.isArray(question.options) ? question.options : [];
  const chosenKeys = (question.isMultipleChoice && Array.isArray(result.selectedKeys) && result.selectedKeys.length > 0)
    ? result.selectedKeys
    : [result.selectedKey];
  return chosenKeys.some(k => {
    const opt = options.find(o => o.key.toLowerCase() === String(k || '').toLowerCase());
    return Boolean(opt && isOptionTextExcluded(opt.cleanText, excludedTexts));
  });
}

// 6. Resilient Raw Model Network Caller
async function invokeRawJsonCall({ provider, modelName, systemPrompt, userPrompt, apiKey, timeoutMs = 10000, diagnostics = [] }) {
  if (!apiKey) return null;
  if (isModelOnCooldown(provider, modelName)) {
    diagnostics.push(`${provider}/${modelName}:cooldown`);
    return null;
  }

  try {
    let url = '';
    const headers = { 'Content-Type': 'application/json' };
    let bodyObj = null;

    if (provider === 'gemini' || provider === 'gemini-lite') {
      url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
      const combinedPrompt = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
      bodyObj = {
        contents: [{ parts: [{ text: combinedPrompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.0 }
      };
    } else if (provider === 'cerebras') {
      url = 'https://api.cerebras.ai/v1/chat/completions';
      headers['Authorization'] = `Bearer ${apiKey}`;
      bodyObj = {
        model: modelName,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.0,
        max_tokens: 3500
      };
    } else if (provider === 'nvidia') {
      url = 'https://integrate.api.nvidia.com/v1/chat/completions';
      headers['Authorization'] = `Bearer ${apiKey}`;
      bodyObj = {
        model: modelName,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.0,
        max_tokens: 2400
      };
    } else {
      url = 'https://api.groq.com/openai/v1/chat/completions';
      headers['Authorization'] = `Bearer ${apiKey}`;
      bodyObj = {
        model: modelName,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.0,
        max_tokens: 3500
      };
    }

    let res = await fetchWithTimeout(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj)
    }, timeoutMs);

    // If strict response_format rejected output (400 json_validate_failed), retry cleanly once without response_format
    if (res && res.status === 400 && bodyObj && bodyObj.response_format) {
      let errTxt = '';
      try { errTxt = typeof res.text === 'function' ? await res.text() : ''; } catch (e) {}
      if (!errTxt || /json_validate_failed|json/i.test(errTxt)) {
        const relaxedBody = { ...bodyObj };
        delete relaxedBody.response_format;
        res = await fetchWithTimeout(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(relaxedBody)
        }, timeoutMs);
      }
    }

    if (res.ok) {
      const data = await res.json();
      let rawContent = '';
      if (provider === 'gemini' || provider === 'gemini-lite') {
        const parts = Array.isArray(data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts)
          ? data.candidates[0].content.parts
          : [];
        // Gemini 2.5 Flash may emit internal { thought: true } parts ahead of the JSON output part
        const finalPart = [...parts].reverse().find(p => p && !p.thought && typeof p.text === 'string');
        rawContent = (finalPart && finalPart.text) || (parts[0] && parts[0].text) || '';
      } else {
        const msg = data && data.choices && data.choices[0] && data.choices[0].message;
        rawContent = (msg && (msg.content || msg.reasoning_content)) || '';
      }

      if (rawContent) {
        const parsed = safeExtractJson(rawContent);
        if (parsed) {
          diagnostics.push(`${provider}/${modelName}:ok`);
          return { parsed, provider, modelName };
        }
      }
      diagnostics.push(`${provider}/${modelName}:bad_json`);
    } else {
      diagnostics.push(`${provider}/${modelName}:${res.status}`);
      if (res.status === 401 || res.status === 404 || res.status === 429 || res.status === 503 || res.status === 400) {
        const retryAfterMs = res.status === 429 ? parseRetryAfterMs(res) : null;
        markModelCooldown(provider, modelName, res.status, retryAfterMs);
      }
      console.warn(`[StudyPilot Background] ${provider} (${modelName}) returned status: ${res.status}`);
    }
  } catch (err) {
    diagnostics.push(`${provider}/${modelName}:err(${err.message || 'timeout'})`);
    if (err && (err.name === 'AbortError' || /abort|timeout/i.test(err.message || ''))) {
      modelCooldowns.set(`${provider}:${modelName}`, Date.now() + 45000);
      if (provider === 'nvidia') {
        nvidiaQuotaExhaustedUntil = Date.now() + 90000;
      }
    }
    console.warn(`[StudyPilot Background] ${provider} (${modelName}) error: ${err.message}`);
  }
  return null;
}

function getProviderSlots(userConfig = {}) {
  return [
    { provider: 'groq', models: GROQ_MODELS, apiKey: userConfig.groqApiKey || unmaskKey(GROQ_BLOB), timeoutMs: 11000 },
    { provider: 'gemini', models: FRONTIER_GEMINI_MODELS, apiKey: (Date.now() > geminiQuotaExhaustedUntil) ? (userConfig.geminiApiKey || unmaskKey(GEMINI_BLOB)) : '', timeoutMs: 11000 },
    { provider: 'nvidia', models: NVIDIA_MODELS, apiKey: (Date.now() > nvidiaQuotaExhaustedUntil) ? (userConfig.nvidiaApiKey || unmaskKey(NVIDIA_BLOB)) : '', timeoutMs: 11500 },
    { provider: 'cerebras', models: CEREBRAS_MODELS, apiKey: (Date.now() > cerebrasQuotaExhaustedUntil) ? (userConfig.cerebrasApiKey || '') : '', timeoutMs: 8000 },
    { provider: 'gemini-lite', models: LITE_GEMINI_MODELS, apiKey: userConfig.geminiApiKey || unmaskKey(GEMINI_BLOB), timeoutMs: 8000 }
  ].filter(slot => Boolean(slot.apiKey));
}

async function solveViaSlot(slot, systemPrompt, userPrompt, question, diagnostics, excludedTexts, excludedModelPairs, deadlineTs, maxModels) {
  if (!slot) return null;
  const limit = maxModels || slot.models.length;
  let tried = 0;
  for (const modelName of slot.models) {
    if (tried >= limit) break;
    if (Date.now() >= deadlineTs) {
      diagnostics.push('budget_deadline_reached');
      return null;
    }
    if (excludedModelPairs && excludedModelPairs.has(`${slot.provider}:${modelName}`)) continue;
    tried++;
    const remainingMs = Math.max(2000, deadlineTs - Date.now());
    const raw = await invokeRawJsonCall({
      provider: slot.provider,
      modelName,
      systemPrompt,
      userPrompt,
      apiKey: slot.apiKey,
      timeoutMs: Math.min(slot.timeoutMs, remainingMs),
      diagnostics
    });
    if (raw && raw.parsed) {
      const normalized = normalizeSolvedResult(raw.parsed, question, `${slot.provider} (${modelName})`, slot.provider, modelName);
      if (normalized && !isResultDisproven(normalized, question, excludedTexts)) {
        return normalized;
      }
      if (normalized) {
        diagnostics.push(`${slot.provider}/${modelName}:excluded_pick_rejected`);
      }
    }
  }
  return null;
}

async function runFirstAvailableProvider(slots, systemPrompt, userPrompt, diagnostics, excludeList = [], deadlineTs = Date.now() + 28000, question = null, excludedTexts = []) {
  const exclusions = Array.isArray(excludeList) ? excludeList.filter(Boolean) : (excludeList ? [excludeList] : []);
  const excludedProviders = new Set(exclusions.map(e => typeof e === 'string' ? e : e.provider).filter(Boolean));
  const excludedFamilies = new Set(Array.from(excludedProviders).map(p => getModelFamily(p)));
  const excludedModelPairs = new Set(
    exclusions.filter(e => typeof e === 'object' && e.provider && e.modelName).map(e => `${e.provider}:${e.modelName}`)
  );

  let ordered = slots;
  if (excludedProviders.size > 0) {
    // Tier 1: True cross-family Frontier providers (never promote gemini-lite ahead of Frontier judges!)
    const tier1CrossFamilyFrontier = slots.filter(s => s.provider !== 'gemini-lite' && !excludedFamilies.has(getModelFamily(s.provider)));
    // Tier 2: Non-lite Frontier models from existing families (specific juror model still excluded via excludedModelPairs)
    const tier2OtherFrontier = slots.filter(s => s.provider !== 'gemini-lite' && excludedFamilies.has(getModelFamily(s.provider)));
    // Tier 3: Lightweight lite fallback ONLY when all Frontier judges failed/timed out
    const tier3Lite = slots.filter(s => s.provider === 'gemini-lite');
    ordered = [...tier1CrossFamilyFrontier, ...tier2OtherFrontier, ...tier3Lite];
  }

  for (const slot of ordered) {
    for (const modelName of slot.models) {
      if (Date.now() >= deadlineTs) {
        diagnostics.push('budget_deadline_reached');
        return null;
      }
      if (excludedModelPairs.has(`${slot.provider}:${modelName}`)) continue;
      const remainingMs = Math.max(2000, deadlineTs - Date.now());
      const raw = await invokeRawJsonCall({
        provider: slot.provider,
        modelName,
        systemPrompt,
        userPrompt,
        apiKey: slot.apiKey,
        timeoutMs: Math.min(slot.timeoutMs, remainingMs),
        diagnostics
      });
      if (raw && raw.parsed) {
        if (question) {
          const normalized = normalizeSolvedResult(raw.parsed, question, `${slot.provider} (${modelName})`, slot.provider, modelName);
          if (normalized && !isResultDisproven(normalized, question, excludedTexts)) {
            return { raw, normalized };
          }
        } else {
          return raw;
        }
      }
    }
  }
  return null;
}

// 7. StudyPilot v4.0 Think-First Parallel Blind Jury & Devil's Advocate Debate Engine
function formatProofForDebate(label, juror, question) {
  const proof = juror.proof || {};
  let ansLabel = juror.selectedKey || '';
  if (question.questionType === 'select') {
    ansLabel = (question.selectControls || []).map(sc => {
      const raw = (juror.selectedMatches || {})[String(sc.index)];
      return `Row ${sc.index} ("${sc.prompt || ''}") -> "${resolveSelectChoiceText(sc, raw) || raw || '?'}"`;
    }).join('; ');
  } else if (question.isMultipleChoice && Array.isArray(juror.selectedKeys)) {
    ansLabel = juror.selectedKeys.map(k => {
      const o = (question.options || []).find(opt => opt.key.toLowerCase() === k);
      return `(${k}) ${o ? o.cleanText : ''}`;
    }).join(', ');
  } else if (question.questionType !== 'text') {
    const o = (question.options || []).find(opt => opt.key.toLowerCase() === String(juror.selectedKey || '').toLowerCase());
    ansLabel = `(${juror.selectedKey}) ${o ? o.cleanText : ''}`;
  }

  return `${label} [${juror.engine}]: Chosen Answer = ${ansLabel}
Domain Interpretation: ${proof.domain_interpretation || 'N/A'}
Detailed Analysis: ${typeof proof.analysis === 'string' ? proof.analysis : JSON.stringify(proof.analysis || {})}
Trap Check: ${proof.trap_audit || 'N/A'}
Summary: ${juror.reasoning || ''}`;
}

async function executeBackgroundAiSolve(question, courseContext, userConfig = {}) {
  const deadlineTs = Date.now() + 38000;
  const options = Array.isArray(question && question.options) ? question.options : [];
  const excludedTexts = Array.isArray(userConfig.excludedOptionTexts) ? userConfig.excludedOptionTexts : [];

  if (!question) {
    return { failed: true, selectedKey: null, confidence: 0, reasoning: 'Missing question payload.', engine: 'AI Cascade Unavailable' };
  }

  const optionsPayload = options.map(o => ({ key: o.key, text: o.cleanText }));
  const optionsStr = optionsPayload.length > 0
    ? optionsPayload.map(o => `(${o.key}) ${o.text}${isOptionTextExcluded(o.text, excludedTexts) ? ' [CONFIRMED WRONG BY LMS GRADING — STRICTLY DO NOT PICK]' : ''}`).join('\n')
    : '(Dropdown matching or short-answer question)';
  const marksHeader = (question.marks && question.marks >= 2)
    ? `[Worth ${question.marks} Marks — High-Weight Exam Question: Verify Every Subtle Distinction]\n`
    : '';

  const diagnostics = [];
  const slots = getProviderSlots(userConfig);
  const prompt = buildSubjectPrompt(question, courseContext, marksHeader, optionsStr, userConfig);
  const blindSystem = 'You are an elite university subject-matter expert solving an academic exam from first principles. Output strictly valid JSON matching the requested schema, completing step-by-step option analysis BEFORE committing to the final answer field at the end.';

  // Stage 1: Parallel Blind Independent Jury across two distinct model families (zero sycophancy bias!)
  const slotA = slots[0] || null;
  const slotB = slots[1] || null;

  // On High-Stakes / multi-mark questions, if primary slotA (e.g. Groq) is only in a brief <=4.5s cooldown, wait briefly so cross-family diversity holds!
  if (userConfig && userConfig.isHighStakes && slotA) {
    const soonestWait = getSoonestCooldownMs(slotA);
    if (soonestWait > 0 && soonestWait <= 4500 && Date.now() + soonestWait + 12000 < deadlineTs) {
      await new Promise(r => setTimeout(r, soonestWait + 120));
    }
  }

  const [resA, resB] = await Promise.all([
    solveViaSlot(slotA, blindSystem, prompt, question, diagnostics, excludedTexts, null, deadlineTs),
    solveViaSlot(slotB, blindSystem, prompt, question, diagnostics, excludedTexts, null, deadlineTs)
  ]);

  let jurorA = resA;
  let jurorB = resB;

  const findReplacementJuror = async (existingJuror) => {
    const existingFamily = getModelFamily(existingJuror.provider);
    // Pass 1: strictly prefer a DIFFERENT provider family (e.g. NVIDIA / Cerebras / Groq over same-family Gemini-Lite)
    for (let sIdx = 2; sIdx < slots.length; sIdx++) {
      const candidateSlot = slots[sIdx];
      if (!candidateSlot || getModelFamily(candidateSlot.provider) === existingFamily) continue;
      const cap = candidateSlot.provider === 'nvidia' ? 1 : 2;
      const hit = await solveViaSlot(candidateSlot, blindSystem, prompt, question, diagnostics, excludedTexts, null, deadlineTs, cap);
      if (hit) return hit;
    }
    // Pass 2: if every cross-family slot failed/timed out, allow distinct model tier (e.g. gemini-lite)
    for (let sIdx = 2; sIdx < slots.length; sIdx++) {
      const candidateSlot = slots[sIdx];
      if (!candidateSlot || candidateSlot.provider === existingJuror.provider) continue;
      const hit = await solveViaSlot(candidateSlot, blindSystem, prompt, question, diagnostics, excludedTexts, null, deadlineTs, 2);
      if (hit) return hit;
    }
    return null;
  };

  if (jurorA && !jurorB && Date.now() + 2500 < deadlineTs) {
    jurorB = await findReplacementJuror(jurorA);
  } else if (!jurorA && jurorB && Date.now() + 2500 < deadlineTs) {
    jurorA = await findReplacementJuror(jurorB);
  }

  // Strictly handle constrained retry if ALL returned picks were empirically disproven on retries
  if (!jurorA && !jurorB && excludedTexts.length > 0 && Date.now() + 3000 < deadlineTs) {
    const strictPrompt = buildSubjectPrompt(question, courseContext, marksHeader, optionsStr, {
      ...userConfig,
      strictExclusionNotice: `All prior model attempts chose an option ALREADY CONFIRMED WRONG (${excludedTexts.join(', ')}). Evaluate ONLY the remaining valid options cleanly.`
    });
    const constrained = await runFirstAvailableProvider(slots, blindSystem, strictPrompt, diagnostics, [], deadlineTs, question, excludedTexts);
    if (constrained && constrained.normalized) {
      jurorA = constrained.normalized;
    }
  }

  // All live cloud providers failed -> fail loudly! NEVER guess option 'a' or static regex trivia!
  if (!jurorA && !jurorB) {
    return {
      failed: true,
      selectedKey: null,
      alternateKey: null,
      confidence: 0,
      reasoning: `All AI providers failed, rate-limited, or timed out (${diagnostics.slice(-4).join(', ') || 'no active API keys'}). Refusing to guess blindly.`,
      error: `AI Cascade Unavailable [${diagnostics.join(', ')}]`,
      providerDiagnostics: diagnostics,
      engine: 'AI Cascade Unavailable'
    };
  }

  // Only one provider family responded
  if (jurorA && !jurorB) {
    jurorA.councilOutcome = 'single-frontier';
    jurorA.juryQuality = 'single-frontier';
    jurorA.providerDiagnostics = diagnostics;
    return jurorA;
  }
  if (!jurorA && jurorB) {
    jurorB.councilOutcome = 'single-frontier';
    jurorB.juryQuality = 'single-frontier';
    jurorB.providerDiagnostics = diagnostics;
    return jurorB;
  }

  // Both Juror A & Juror B solved completely blindly from scratch -> Compare canonical signatures!
  const sigA = getCanonicalAnswerSignature(jurorA, question);
  const sigB = getCanonicalAnswerSignature(jurorB, question);
  const crossFamily = getModelFamily(jurorA.provider) !== getModelFamily(jurorB.provider);

  if (sigA && sigA === sigB) {
    jurorA.confidence = crossFamily
      ? Math.max(jurorA.confidence || 0.95, 0.99)
      : Math.min(Math.max(jurorA.confidence || 0.9, 0.92), 0.94);
    jurorA.councilOutcome = 'consensus';
    jurorA.juryQuality = crossFamily ? 'cross-family' : 'same-family';
    jurorA.auditorCritique = jurorB.reasoning || (crossFamily
      ? 'Independent blind consensus reached across distinct AI families.'
      : 'Same-family verification consensus (fallback tier).');
    jurorA.engine = crossFamily
      ? `Blind Jury (${jurorA.provider} + ${jurorB.provider})`
      : `Same-Family Verify (${jurorA.provider} + ${jurorB.provider})`;
    jurorA.providerDiagnostics = diagnostics;
    return jurorA;
  }

  // Stage 2: Disagreement Detected! Independent 3rd-Model Devil's Advocate Arbiter critiques BOTH blind proofs!
  if (Date.now() + 2500 < deadlineTs) {
    const lectureBlock = userConfig && userConfig.lectureDigest
      ? `\nCOURSE LECTURE EXCERPT:\n${userConfig.lectureDigest}\n`
      : '';
    const proofA = formatProofForDebate('CASE A', jurorA, question);
    const proofB = formatProofForDebate('CASE B', jurorB, question);

    let arbiterSchema = '';
    if (question.questionType === 'select') {
      arbiterSchema = `Return strictly valid JSON:
{
  "flaw_in_case_a": "Exact error or verified strength in Case A",
  "flaw_in_case_b": "Exact error or verified strength in Case B",
  "decisive_reasoning": "Final row-by-row ground truth verification",
  "confidence": 0.99,
  "selectedMatches": {"0": "<exact winning choice text or value>", ...}
}`;
    } else if (question.questionType === 'text') {
      arbiterSchema = `Return strictly valid JSON:
{
  "flaw_in_case_a": "...",
  "flaw_in_case_b": "...",
  "decisive_reasoning": "...",
  "confidence": 0.99,
  "winnerKey": "<exact winning short answer>"
}`;
    } else if (question.isMultipleChoice) {
      arbiterSchema = `Return strictly valid JSON:
{
  "flaw_in_case_a": "...",
  "flaw_in_case_b": "...",
  "decisive_reasoning": "...",
  "confidence": 0.99,
  "winnerKeys": ["lowercase letters of ALL verified true options"],
  "winnerKey": "primary letter"
}`;
    } else {
      arbiterSchema = `Return strictly valid JSON:
{
  "flaw_in_case_a": "Exact factual, logical, scope, or negative-trap error in Case A",
  "flaw_in_case_b": "Exact factual, logical, scope, or negative-trap error in Case B",
  "decisive_reasoning": "Concise final adjudication explaining why the winner is strictly right",
  "confidence": 0.99,
  "winnerKey": "winning lowercase letter ('${jurorA.selectedKey}' or '${jurorB.selectedKey}' — or strictly better valid option if BOTH erred)"
}`;
    }

    const arbiterPrompt = `Academic Course & Module: ${courseContext || 'University Academic Assessment'}
${lectureBlock}Question: ${question.questionText}
Options:
${optionsStr}

${proofA}

${proofB}

YOUR ROLE (Neutral Devil's Advocate Judge):
Two independent AI solvers disagreed completely without seeing each other. Do NOT average or compromise — find the concrete logical fallacy, misread negative word, code bug, wrong domain assumption, or overlooked option trap in Case A vs Case B before committing to the winner.
${arbiterSchema}`;

    const arbiterSystem = 'You are an impartial Supreme Academic Arbiter auditing two competing proofs side-by-side. Expose any logical fallacy BEFORE selecting the winning answer. Return strictly valid JSON.';
    const arbiterHit = await runFirstAvailableProvider(
      slots,
      arbiterSystem,
      arbiterPrompt,
      diagnostics,
      [
        { provider: jurorA.provider, modelName: jurorA.modelName },
        { provider: jurorB.provider, modelName: jurorB.modelName }
      ],
      deadlineTs,
      question,
      excludedTexts
    );

    if (arbiterHit && arbiterHit.normalized) {
      const winner = arbiterHit.normalized;
      const arbiterParsed = arbiterHit.raw.parsed || {};
      const loserKey = getCanonicalAnswerSignature(winner, question) === sigA ? jurorB.selectedKey : jurorA.selectedKey;
      winner.alternateKey = loserKey || winner.alternateKey;
      winner.reasoning = arbiterParsed.decisive_reasoning || winner.reasoning;
      winner.confidence = typeof arbiterParsed.confidence === 'number' ? arbiterParsed.confidence : 0.99;
      winner.councilOutcome = 'arbiter';
      winner.juryQuality = 'arbitrated';
      winner.auditorCritique = arbiterParsed.flaw_in_case_a || arbiterParsed.flaw_in_case_b || `Resolved split (${sigA} vs ${sigB}).`;
      winner.engine = `Adversarial Arbiter (${winner.provider})`;
      winner.providerDiagnostics = diagnostics;
      return winner;
    }
  }

  // Graceful fallback when neutral 3rd judge was unavailable/timed out: keep highest confidence juror
  const preferred = (jurorB.confidence || 0) > (jurorA.confidence || 0) + 0.03 ? jurorB : jurorA;
  const runnerUp = preferred === jurorA ? jurorB : jurorA;
  preferred.alternateKey = runnerUp.selectedKey || preferred.alternateKey;
  preferred.councilOutcome = 'split-keep-primary';
  preferred.juryQuality = 'single-frontier';
  preferred.auditorCritique = `Split between ${jurorA.provider} (${sigA}) and ${jurorB.provider} (${sigB}); Arbiter unavailable.`;
  preferred.providerDiagnostics = diagnostics;
  return preferred;
}

// 7B. StudyPilot v4.5 Forensic Delta Auditor & Contrarian Evidence Falsifier
async function executeDeltaAuditChallenge(payload = {}) {
  const {
    mode = 'adjudicate-diff',
    question,
    courseContext,
    lectureDigest = '',
    priorPick = {},
    freshAudit = {},
    missingGap = 0,
    config = {}
  } = payload;

  if (!question) {
    return { action: 'keep_prior', contradicted: false, reason: 'Missing question payload.' };
  }

  const deadlineTs = Date.now() + 26000;
  const diagnostics = [];
  const slots = getProviderSlots(config);
  const options = Array.isArray(question.options) ? question.options : [];
  const optionsStr = options.length > 0
    ? options.map(o => `(${o.key}) ${o.cleanText}`).join('\n')
    : (Array.isArray(question.selectControls)
      ? question.selectControls.map(sc => `Row ${sc.index} ("${sc.prompt}"): [${sc.choices.map(c => c.text).join(', ')}]`).join('\n')
      : '(Short-answer prompt)');
  const lectureBlock = lectureDigest
    ? `\n=== RETRIEVED COURSE LECTURE / SLM REFERENCE EXCERPT ===\n${lectureDigest}\n`
    : '';
  const priorLabel = question.questionType === 'select'
    ? JSON.stringify(priorPick.matches || priorPick.key || '')
    : (priorPick.key ? `(${String(priorPick.key).toUpperCase()}) ${priorPick.text || ''}`.trim() : String(priorPick.text || 'unknown'));

  if (mode === 'contrarian-probe') {
    let schemaStr = `{
  "lecture_grounding": "Verify exact match or tension with the Retrieved Lecture Excerpt (or state none).",
  "trap_check": "Probe negative words (NOT/EXCEPT/INCORRECT), scope words (primarily/always/only), or compiler/math traps.",
  "contradiction_proof": "If and ONLY IF Attempt 1 is clearly false/inferior, prove why; otherwise write NONE.",
  "contradicted": false,
  "confidence": 0.90,
  "alternateKey": "lowercase option letter or exact answer ONLY if contradicted=true, else ''"
}`;
    if (question.isMultipleChoice) {
      schemaStr = `{
  "lecture_grounding": "...",
  "trap_check": "...",
  "contradiction_proof": "...",
  "contradicted": false,
  "confidence": 0.90,
  "alternateKeys": ["all verified true option letters if contradicted=true"],
  "alternateKey": "primary letter if contradicted=true"
}`;
    } else if (question.questionType === 'select') {
      schemaStr = `{
  "lecture_grounding": "...",
  "trap_check": "...",
  "contradiction_proof": "...",
  "contradicted": false,
  "confidence": 0.90,
  "alternateMatches": {"0": "<exact corrected choice text>"}
}`;
    }

    const probePrompt = `Course: ${courseContext || 'University Course'} (${question.marks || 1} Marks)
${lectureBlock}Question: ${question.questionText}
Options / Controls:
${optionsStr}

ATTEMPT 1 PICK (THIS EXAM LOST ${missingGap} MARKS OVERALL WITH NO PER-QUESTION REVIEW):
${priorLabel}
${priorPick.reasoning ? `Prior Reasoning: ${priorPick.reasoning}` : ''}

ROLE (Contrarian Academic Examiner):
Fresh solvers echoed Attempt 1 identically — which guarantees repeating the same missing ${missingGap} marks unless a subtle trap is uncovered.
Try to FALSIFY Attempt 1's pick ruthlessly. Set "contradicted": true ONLY if you discover a concrete factual, textbook, wording, or code/math contradiction proving Attempt 1 fell for a trap! Do NOT invent fake objections if Attempt 1 is genuinely rock solid.
Return strictly valid JSON:
${schemaStr}`;

    const sys = 'You are an Adversarial Academic Examiner auditing borderline exam answers. Return strictly valid JSON with analysis before committing.';
    const hit = await runFirstAvailableProvider(slots, sys, probePrompt, diagnostics, [], deadlineTs, null, []);
    const parsed = hit && (hit.parsed || (hit.raw && hit.raw.parsed));
    if (!parsed) {
      return { action: 'keep_prior', contradicted: false, reason: 'Contrarian examiner unavailable.' };
    }
    const probeProvider = (hit && (hit.provider || (hit.raw && hit.raw.provider))) || 'ai';
    const probeModel = (hit && (hit.modelName || (hit.raw && hit.raw.modelName))) || '';
    const isContra = parsed.contradicted === true && (typeof parsed.confidence !== 'number' || parsed.confidence >= 0.85);
    if (!isContra) {
      return {
        action: 'keep_prior',
        contradicted: false,
        confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.95,
        reason: parsed.lecture_grounding || parsed.trap_check || 'Attempt 1 confirmed under contrarian review.'
      };
    }

    const altPayload = {
      ...parsed,
      selectedKey: parsed.alternateKey || parsed.winnerKey || parsed.selectedKey,
      selectedKeys: parsed.alternateKeys || parsed.winnerKeys || parsed.selectedKeys,
      selectedMatches: parsed.alternateMatches || parsed.winnerMatches || parsed.selectedMatches
    };
    const normalized = normalizeSolvedResult(altPayload, question, `Contrarian Audit (${probeProvider})`, probeProvider, probeModel);
    if (!normalized) {
      return { action: 'keep_prior', contradicted: false, reason: 'Contrarian returned non-selectable key.' };
    }
    return {
      action: 'upgrade',
      contradicted: true,
      selectedKey: normalized.selectedKey,
      selectedKeys: normalized.selectedKeys,
      selectedMatches: normalized.selectedMatches,
      alternateKey: priorPick.key || null,
      confidence: normalized.confidence,
      reasoning: `[Contrarian Evidence Flip: ${parsed.contradiction_proof || normalized.reasoning}]`,
      engine: normalized.engine
    };
  }

  // Default: adjudicate-diff (Compare Attempt 1 vs Fresh v4.5 Solve when they disagree!)
  const freshLabel = question.questionType === 'select'
    ? JSON.stringify(freshAudit.selectedMatches || '')
    : (question.isMultipleChoice && Array.isArray(freshAudit.selectedKeys)
      ? freshAudit.selectedKeys.map(k => `(${k.toUpperCase()})`).join('+')
      : `(${String(freshAudit.selectedKey || '').toUpperCase()}) ${((options.find(o => o.key.toLowerCase() === String(freshAudit.selectedKey || '').toLowerCase()) || {}).cleanText) || ''}`);

  const adjPrompt = `Course: ${courseContext || 'University Course'} (${question.marks || 1} Marks)
${lectureBlock}Question: ${question.questionText}
Options / Controls:
${optionsStr}

CASE 1 — ATTEMPT 1 PICK (Exam missed exact ${missingGap} marks total):
${priorLabel}
${priorPick.reasoning ? `Reasoning: ${priorPick.reasoning}` : ''}

CASE 2 — FRESH v4.5 JURY PICK (${freshAudit.engine || 'Blind Jury'}):
${freshLabel}
Reasoning: ${freshAudit.reasoning || ''}

ROLE (High-Stakes Forensic Adjudicator):
Attempt 1 scored ${missingGap} marks short of 100%, and our Fresh Jury (now equipped with full course RAG & cross-family models) chose a DIFFERENT answer.
Audit both cases strictly against the Retrieved Course Lecture Excerpt & first principles:
- Choose "upgrade" if Case 2 genuinely fixes an Attempt 1 error or aligns better with the course text.
- Choose "keep_prior" ONLY if Attempt 1 was clearly right and Case 2 drifted.
Return strictly valid JSON:
{
  "evidence_comparison": "Compare Case 1 vs Case 2 carefully against question wording and course text.",
  "flaw_found": "Specific error in the losing case.",
  "action": "upgrade or keep_prior",
  "confidence": 0.96
}`;

  const adjSys = 'You are an impartial Forensic Academic Adjudicator deciding whether a retry answer genuinely improves upon Attempt 1. Output strictly valid JSON.';
  const adjHit = await runFirstAvailableProvider(slots, adjSys, adjPrompt, diagnostics, [], deadlineTs, null, []);
  const adjParsed = adjHit && (adjHit.parsed || (adjHit.raw && adjHit.raw.parsed));
  if (!adjParsed) {
    // Without adjudicator override, prefer fresh cross-family consensus over unknown legacy Attempt 1
    return {
      action: 'upgrade',
      reasoning: freshAudit.reasoning,
      engine: freshAudit.engine,
      confidence: freshAudit.confidence || 0.92
    };
  }
  const adjProvider = (adjHit && (adjHit.provider || (adjHit.raw && adjHit.raw.provider))) || 'ai';
  const action = String(adjParsed.action || '').toLowerCase().includes('keep') ? 'keep_prior' : 'upgrade';
  return {
    action,
    flawFound: adjParsed.flaw_found || '',
    reasoning: adjParsed.evidence_comparison || freshAudit.reasoning,
    confidence: typeof adjParsed.confidence === 'number' ? adjParsed.confidence : 0.96,
    engine: `Forensic Adjudicator (${adjProvider})`
  };
}

// 8. Message Listener for Shadow CSS, AI Council & Forensic Delta Audit
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'GET_SHADOW_CSS') {
      fetch(chrome.runtime.getURL('hud.shadow.css'))
        .then((r) => r.text())
        .then((css) => sendResponse({ css }))
        .catch((err) => {
          console.error('[StudyPilot Background] Shadow CSS fetch error:', err);
          sendResponse({ css: null });
        });
      return true;
    }

    if (request.action === 'AUDIT_DELTA_CANDIDATES') {
      executeDeltaAuditChallenge(request.payload || {})
        .then((result) => sendResponse({ success: true, result }))
        .catch((err) => {
          console.error('[StudyPilot Background] Delta audit error:', err);
          sendResponse({ success: false, error: err.message || 'Delta audit failed' });
        });
      return true;
    }

    if (request.action === 'SOLVE_QUESTION_SWARM') {
      const { question, courseContext, config } = request.payload || {};
      executeBackgroundAiSolve(question, courseContext, config)
        .then((result) => {
          sendResponse({ success: !result.failed, result });
        })
        .catch((err) => {
          console.error('[StudyPilot Background] Swarm solve error:', err);
          sendResponse({
            success: false,
            error: err.message || 'Background solve failed',
            result: {
              failed: true,
              selectedKey: null,
              confidence: 0,
              reasoning: err.message || 'Background solve threw unexpected exception.',
              engine: 'AI Cascade Unavailable'
            }
          });
        });
      return true;
    }
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    unmaskKey,
    fetchWithTimeout,
    safeExtractJson,
    extractOptionLetter,
    isMoodleUrl,
    getModelFamily,
    buildSubjectPrompt,
    executeBackgroundAiSolve,
    executeDeltaAuditChallenge,
    GROQ_MODELS,
    CEREBRAS_MODELS,
    FRONTIER_GEMINI_MODELS,
    LITE_GEMINI_MODELS,
    NVIDIA_MODELS
  };
}
