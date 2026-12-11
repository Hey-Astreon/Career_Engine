/**
 * Stride StudyPilot Background Service Worker (Manifest V3 — v6.0)
 * ----------------------------------------------------------------
 * Textbook-Grounded + Adaptive Cross-Family Verification Architecture:
 *  - Bundled Semester-III PDF textbooks indexed in knowledge/*.json + BM25/phrase retriever
 *  - 1-call Textbook-Grounded Primary Solve when verbatim quote verified + >=0.90 confidence
 *  - Conditional 2nd-opinion cross-family Jury + Devil's Advocate Arbiter when unquoted, <0.90, or multi-mark
 *  - Fails loudly (selectedKey: null, failed: true) rather than ever guessing option 'a'
 */

if (typeof importScripts === 'function' && typeof StudyPilotRetriever === 'undefined') {
  try {
    importScripts('knowledge/retriever.js');
  } catch (e) {
    console.warn('[StudyPilot Background] Retriever importScripts skipped:', e && e.message);
  }
}

function getStudyPilotRetriever() {
  if (typeof StudyPilotRetriever !== 'undefined' && StudyPilotRetriever) return StudyPilotRetriever;
  if (typeof require === 'function') {
    try { return require('./knowledge/retriever.js'); } catch (e) {}
  }
  return null;
}

let textbookIndexCache = null;
let textbookIndexPromise = null;
const textbookDataCache = new Map();
const textbookDataPromises = new Map();

async function loadTextbookIndex() {
  if (textbookIndexCache) return textbookIndexCache;
  if (textbookIndexPromise) return textbookIndexPromise;
  if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function' && typeof fetch === 'function') {
    textbookIndexPromise = (async () => {
      try {
        const res = await fetch(chrome.runtime.getURL('knowledge/index.json'));
        if (res && res.ok) {
          textbookIndexCache = await res.json();
          return textbookIndexCache;
        }
      } catch (e) {}
      return null;
    })().finally(() => { textbookIndexPromise = null; });
    return textbookIndexPromise;
  }
  return null;
}

async function loadCourseTextbook(courseContext) {
  const idx = await loadTextbookIndex();
  const retriever = getStudyPilotRetriever();
  if (!idx || !Array.isArray(idx.books) || !retriever) return null;
  const meta = retriever.matchBookMeta(courseContext, idx.books);
  if (!meta || !meta.file) return null;
  if (textbookDataCache.has(meta.code)) return textbookDataCache.get(meta.code);
  if (textbookDataPromises.has(meta.code)) return textbookDataPromises.get(meta.code);
  if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function' && typeof fetch === 'function') {
    const p = (async () => {
      try {
        const res = await fetch(chrome.runtime.getURL(`knowledge/${meta.file}`));
        if (res && res.ok) {
          const book = await res.json();
          textbookDataCache.set(meta.code, book);
          return book;
        }
      } catch (e) {}
      return null;
    })().finally(() => { textbookDataPromises.delete(meta.code); });
    textbookDataPromises.set(meta.code, p);
    return p;
  }
  return null;
}

// 1. Runtime State & Verified Healthy Model Catalog
let geminiQuotaExhaustedUntil = 0;
let nvidiaQuotaExhaustedUntil = 0;
let cerebrasQuotaExhaustedUntil = 0;
const modelCooldowns = new Map(); // "provider:model" -> unblock timestamp (ms)
const model429Strikes = new Map(); // "provider:model" -> consecutive 429 count

const GROQ_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
const CEREBRAS_MODELS = ['llama-3.3-70b', 'gpt-oss-120b'];
const FRONTIER_GEMINI_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-2.5-flash', 'gemini-3-flash-preview'];
const LITE_GEMINI_MODELS = ['gemini-3.1-flash-lite-preview', 'gemini-flash-lite-latest'];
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
  const withoutThink = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
  if (!withoutThink) return null;
  try {
    return JSON.parse(withoutThink);
  } catch (e) {
    const cleaned = withoutThink.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    try {
      return JSON.parse(cleaned);
    } catch (e2) {
      // String-aware balanced-brace scan for top-level JSON objects
      let depth = 0;
      let startIdx = -1;
      let inString = false;
      let escaped = false;
      for (let i = 0; i < cleaned.length; i++) {
        const ch = cleaned[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\' && inString) {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (inString) continue;
        if (ch === '{') {
          if (depth === 0) startIdx = i;
          depth++;
        } else if (ch === '}' && depth > 0) {
          depth--;
          if (depth === 0 && startIdx !== -1) {
            const candidate = cleaned.slice(startIdx, i + 1);
            try {
              const parsed = JSON.parse(candidate);
              if (parsed && typeof parsed === 'object') return parsed;
            } catch (e3) {}
            startIdx = -1;
          }
        }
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

// 2. Chrome Extension Badge, Hot-Reload Reinjection & Shortcut Lifecycle
const LMS_HOST_PATTERNS = [
  '*://amigo.amityonline.com/*',
  '*://*.amityonline.com/*',
  '*://*.moodle.com/*',
  '*://*.moodlecloud.com/*',
  '*://*.moodle.org/*'
];

const CONTENT_SCRIPT_FILES = [
  'hud-ui.js',
  'agent/scribe.js',
  'agent/scholar.js',
  'agent/auditor.js',
  'agent/sentry.js',
  'agent/navigator.js',
  'agent/inspector.js',
  'agent/mastermind.js',
  'content.js'
];

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onInstalled && chrome.tabs && chrome.scripting) {
  chrome.runtime.onInstalled.addListener(async () => {
    try {
      const openTabs = await chrome.tabs.query({ url: LMS_HOST_PATTERNS });
      for (const tab of openTabs) {
        if (!tab || !tab.id) continue;
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: CONTENT_SCRIPT_FILES
        }).catch(() => {});
        chrome.scripting.insertCSS({
          target: { tabId: tab.id },
          files: ['hud.css']
        }).catch(() => {});
      }
    } catch (e) {}
  });
}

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
            files: CONTENT_SCRIPT_FILES
          }).then(() => {
            chrome.scripting.insertCSS({ target: { tabId: activeTab.id }, files: ['hud.css'] }).catch(() => {});
            setTimeout(() => {
              chrome.tabs.sendMessage(activeTab.id, { action: 'SHOW_HUD', forceOpen: true }).catch(() => {});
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

function getSoonestActiveModelCooldownMs(slots, maxWaitMs = 16000) {
  if (!Array.isArray(slots)) return Infinity;
  let best = Infinity;
  const now = Date.now();
  for (const slot of slots) {
    if (!slot || !Array.isArray(slot.models)) continue;
    for (const modelName of slot.models) {
      const until = modelCooldowns.get(`${slot.provider}:${modelName}`);
      if (until && until > now) {
        const rem = until - now;
        if (rem <= maxWaitMs && rem < best) best = rem;
      }
    }
  }
  return best;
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
  // Permanent endpoint/auth/quota/payload errors (401/402/403/404/413): 5m; rate-limit 429: honor Retry-After (1.5s-15s) or 8s burst cooldown; 502/503/504: 20s; bad_json (422): 45s; transient 400: 10s.
  let ttlMs = 10000;
  if (status === 401 || status === 402 || status === 403 || status === 404 || status === 413) {
    ttlMs = 300000;
    if (status === 402 || status === 403) {
      if (provider === 'gemini' || provider === 'gemini-lite') geminiQuotaExhaustedUntil = Date.now() + 300000;
      if (provider === 'cerebras') cerebrasQuotaExhaustedUntil = Date.now() + 300000;
      if (provider === 'nvidia') nvidiaQuotaExhaustedUntil = Date.now() + 300000;
    }
  } else if (status === 429) {
    const key = `${provider}:${modelName}`;
    const strikes = (model429Strikes.get(key) || 0) + 1;
    model429Strikes.set(key, strikes);
    const baseTtl = (typeof retryAfterMs === 'number' && retryAfterMs > 0)
      ? Math.min(15000, Math.max(1500, retryAfterMs))
      : 8000;
    ttlMs = strikes >= 3 ? 180000 : (strikes === 2 ? 60000 : baseTtl);
  } else if (status === 422) {
    ttlMs = 45000;
  } else if (status === 502 || status === 503 || status === 504) {
    ttlMs = 20000;
  }
  modelCooldowns.set(`${provider}:${modelName}`, Date.now() + ttlMs);
}

function isOptionTextExcluded(optionText, excludedOptionTexts = []) {
  if (!optionText || !Array.isArray(excludedOptionTexts) || excludedOptionTexts.length === 0) return false;
  const norm = String(optionText).toLowerCase().replace(/\s+/g, ' ').trim();
  return excludedOptionTexts.some(ex => String(ex || '').toLowerCase().replace(/\s+/g, ' ').trim() === norm);
}

// 3B. Safe Deterministic Symbolic & Mathematical Verification Helper (Zero eval, Zero Hardcoded Answers)
function safeParseMathExpr(exprRaw) {
  const s = String(exprRaw || '').replace(/\s+/g, '');
  if (!s || s.length > 64 || /[^0-9+\-*/().^]/.test(s)) return null;
  let pos = 0;
  function parseExpr() {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }
  function parseTerm() {
    let left = parsePower();
    if (left === null) return null;
    while (pos < s.length && (s[pos] === '*' || s[pos] === '/')) {
      const op = s[pos++];
      const right = parsePower();
      if (right === null || (op === '/' && right === 0)) return null;
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }
  function parsePower() {
    let base = parseFactor();
    if (base === null) return null;
    if (pos < s.length && s[pos] === '^') {
      pos++;
      const exp = parsePower();
      if (exp === null || Math.abs(exp) > 32) return null;
      return Math.pow(base, exp);
    }
    return base;
  }
  function parseFactor() {
    if (s[pos] === '(') {
      pos++;
      const inner = parseExpr();
      if (s[pos] !== ')') return null;
      pos++;
      return inner;
    }
    if (s[pos] === '-') {
      pos++;
      const neg = parseFactor();
      return neg === null ? null : -neg;
    }
    const start = pos;
    while (pos < s.length && /[0-9.]/.test(s[pos])) pos++;
    if (pos === start) return null;
    const num = Number(s.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  }
  const val = parseExpr();
  return pos === s.length && Number.isFinite(val) ? val : null;
}

function runSymbolicVerificationChecks(question) {
  if (!question || !question.questionText) return '';
  const text = String(question.questionText);
  const facts = [];

  // A. Exact power-of-2 bit-width conversions (address spaces, cache sets, block offsets, CIDR hosts)
  const pow2Matches = Array.from(text.matchAll(/\b(\d{2,7})[\s\-]*(?:sets?|blocks?|bytes?|words?|pages?|frames?|entries|ways?)\b/gi));
  const seenVals = new Set();
  for (const m of pow2Matches) {
    const n = parseInt(m[1], 10);
    if (n > 0 && (n & (n - 1)) === 0 && !seenVals.has(n)) {
      seenVals.add(n);
      facts.push(`${n} = 2^${Math.round(Math.log2(n))} (${Math.round(Math.log2(n))} bits)`);
    }
  }
  const addrMatch = text.match(/\b(\d{1,3})-bit\s+(?:physical|virtual|logical|memory|ip)?\s*address/i);
  if (addrMatch && seenVals.size >= 2) {
    const totalBits = parseInt(addrMatch[1], 10);
    const bitTerms = Array.from(seenVals).filter(v => v >= 2 && v <= 65536).map(v => Math.round(Math.log2(v)));
    if (bitTerms.length >= 2) {
      const sumSub = bitTerms.reduce((a, b) => a + b, 0);
      if (sumSub < totalBits) {
        facts.push(`Remaining bits = ${totalBits} - (${bitTerms.join(' + ')}) = ${totalBits - sumSub}`);
      }
    }
  }

  // B. Explicit hex / binary literals
  const hexMatches = Array.from(new Set(text.match(/\b0x[0-9a-f]{1,8}\b/gi) || []));
  hexMatches.slice(0, 4).forEach(hx => facts.push(`${hx} = ${parseInt(hx, 16)} decimal`));
  const binMatches = Array.from(new Set(text.match(/\b0b[01]{2,16}\b/gi) || []));
  binMatches.slice(0, 4).forEach(bn => facts.push(`${bn} = ${parseInt(bn.slice(2), 2)} decimal`));

  // C. Explicit parenthesized/operator numeric expressions
  const exprMatches = text.match(/(?:\(*\s*\d+(?:\.\d+)?\s*(?:[\+\-\*\/\^]\s*\(*\s*\d+(?:\.\d+)?\s*\)*){1,5})/g) || [];
  exprMatches.slice(0, 3).forEach(ex => {
    const compacted = ex.replace(/\s+/g, '');
    if (/^\d+(?:\-\d+)+$/.test(compacted)) return; // skip hyphenated ranges or dates like 2026-12-03
    const res = safeParseMathExpr(ex);
    if (res !== null) facts.push(`${compacted} = ${Number.isInteger(res) ? res : Number(res.toFixed(4))}`);
  });

  // D. Propositional contrapositive identity guard
  if (/contrapositive/i.test(text)) {
    facts.push('Logical identity: Contrapositive of (A -> B) is strictly (!B -> !A); converse is (B -> A); inverse is (!A -> !B).');
  }

  // E. Deterministic IPv4 / CIDR Subnetting Calculator (subnet mask, usable hosts, network & broadcast)
  const ipCidrMatch = text.match(/\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\s*\/\s*(\d{1,2})\b/);
  const slashPrefixMatch = !ipCidrMatch && /\b(?:subnet|cidr|host|hosts|mask|broadcast|network|ipv4|block)\b/i.test(text)
    ? text.match(/(?:^|[\s(])\/(\d{1,2})\b/)
    : null;
  const prefixLen = ipCidrMatch ? parseInt(ipCidrMatch[2], 10) : (slashPrefixMatch ? parseInt(slashPrefixMatch[1], 10) : null);
  if (prefixLen !== null && prefixLen >= 1 && prefixLen <= 32) {
    const hostBits = 32 - prefixLen;
    const totalAddrs = Math.pow(2, hostBits);
    const usableHosts = hostBits >= 2 ? totalAddrs - 2 : (hostBits === 1 ? 2 : 1);
    const maskInt = prefixLen === 0 ? 0 : (0xffffffff << hostBits) >>> 0;
    const toIp = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
    const maskStr = toIp(maskInt);
    if (ipCidrMatch) {
      const octets = ipCidrMatch[1].split('.').map(Number);
      if (octets.length === 4 && octets.every(o => o >= 0 && o <= 255)) {
        const ipInt = (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
        const netInt = (ipInt & maskInt) >>> 0;
        const bcastInt = (netInt | (~maskInt >>> 0)) >>> 0;
        const firstUsable = hostBits >= 2 ? toIp((netInt + 1) >>> 0) : toIp(netInt);
        const lastUsable = hostBits >= 2 ? toIp((bcastInt - 1) >>> 0) : toIp(bcastInt);
        facts.push(`CIDR ${ipCidrMatch[1]}/${prefixLen}: mask=${maskStr}, hostBits=${hostBits}, totalAddrs=${totalAddrs}, usableHosts=${usableHosts}, network=${toIp(netInt)}, range=${firstUsable}-${lastUsable}, broadcast=${toIp(bcastInt)}`);
      }
    } else if (prefixLen >= 8 && prefixLen <= 30) {
      facts.push(`Prefix /${prefixLen}: mask=${maskStr}, hostBits=${hostBits}, totalAddrs=${totalAddrs}, usableHosts=${usableHosts}`);
    }
  }

  // F. Deterministic Computational Statistics Calculator (mean, median, mode, quartiles, IQR, variance, SD)
  const hasStatsIntent = /\b(?:mean|average|median|mode|variance|standard\s*deviation|std\s*dev|quartile|iqr|interquartile|range|coefficient\s+of\s+variation|skewness|observations?|data\s*set)\b/i.test(text);
  if (hasStatsIntent) {
    // Strip IPv4 addresses and ISO dates so we never misparse them as datasets
    const sanitizedForStats = text
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?:\s*\/\s*\d{1,2})?\b/g, ' ')
      .replace(/\b\d{4}-\d{1,2}-\d{1,2}\b/g, ' ');
    const listMatch = sanitizedForStats.match(/(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){2,29})/);
    const nums = listMatch
      ? listMatch[1].split(',').map(s => Number(s.trim())).filter(Number.isFinite)
      : [];
    if (nums.length >= 3 && nums.length <= 30) {
      const n = nums.length;
      const sorted = [...nums].sort((a, b) => a - b);
      const sum = nums.reduce((a, b) => a + b, 0);
      const mean = sum / n;
      const medianOf = (arr) => {
        const m = arr.length;
        if (m === 0) return 0;
        const mid = Math.floor(m / 2);
        return m % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
      };
      const median = medianOf(sorted);
      const half = Math.floor(n / 2);
      const q1 = medianOf(sorted.slice(0, half));
      const q3 = medianOf(sorted.slice(n % 2 === 0 ? half : half + 1));
      const iqr = q3 - q1;
      const range = sorted[n - 1] - sorted[0];

      const freq = new Map();
      let maxFreq = 0;
      nums.forEach(v => {
        const c = (freq.get(v) || 0) + 1;
        freq.set(v, c);
        if (c > maxFreq) maxFreq = c;
      });
      const modes = maxFreq > 1 ? Array.from(freq.entries()).filter(([, c]) => c === maxFreq).map(([v]) => v) : [];
      const modeStr = modes.length > 0 ? modes.join(',') : 'none';

      const sqDiff = nums.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0);
      const popVar = sqDiff / n;
      const popSD = Math.sqrt(popVar);
      const sampleVar = n > 1 ? sqDiff / (n - 1) : 0;
      const sampleSD = Math.sqrt(sampleVar);
      const fmt = (v) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(4))));

      facts.push(
        `Stats(n=${n}): sum=${fmt(sum)}, mean=${fmt(mean)}, median=${fmt(median)}, mode=${modeStr}, min=${fmt(sorted[0])}, max=${fmt(sorted[n - 1])}, range=${fmt(range)}, Q1=${fmt(q1)}, Q3=${fmt(q3)}, IQR=${fmt(iqr)}, popVar=${fmt(popVar)}, popSD=${fmt(popSD)}, sampleVar=${fmt(sampleVar)}, sampleSD=${fmt(sampleSD)}`
      );
    }
  }

  return facts.length > 0 ? facts.join(' | ') : '';
}

function verifyQuoteGrounded(rawQuote, lectureDigest) {
  const q = String(rawQuote || '').trim().replace(/^["'\u201C\u201D]+|["'\u201C\u201D]+$/g, '');
  if (!q || /^none$/i.test(q) || q.length < 14 || !lectureDigest) {
    return { quote: '', verified: false };
  }
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const nQuote = norm(q);
  const nLecture = norm(lectureDigest);
  if (!nQuote || nQuote.length < 12) return { quote: '', verified: false };
  if (nLecture.includes(nQuote)) {
    return { quote: q.slice(0, 220), verified: true };
  }
  const words = nQuote.split(' ').filter(w => w.length >= 4);
  if (words.length >= 3) {
    const hits = words.filter(w => nLecture.includes(w));
    if (hits.length >= Math.max(3, Math.ceil(words.length * 0.72))) {
      return { quote: q.slice(0, 220), verified: true };
    }
  }
  return { quote: '', verified: false };
}

// 4. Universal Think-First Prompt Architecture (Zero Hardcoded Cheat-Sheets)
function buildSubjectPrompt(question, courseContext, marksHeader, optionsStr, userConfig = {}) {
  const cleanCourse = courseContext || 'University / Undergraduate Academic Course';
  const symbolicFacts = runSymbolicVerificationChecks(question);
  const mathBlock = symbolicFacts
    ? `\n=== DETERMINISTIC VERIFICATION WORKSHEET (COMPUTED FACTS) ===\n${symbolicFacts}\n`
    : '';
  const lectureBlock = userConfig && userConfig.lectureDigest
    ? `\n=== RETRIEVED COURSE LECTURE / SLM REFERENCE EXCERPT (GROUND TRUTH WHEN RELEVANT) ===\n${userConfig.lectureDigest}\n`
    : '';
  const caseStudyBlock = question && question.caseStudyContext
    ? `\n=== CASE STUDY / INFORMATION PASSAGE ===\n${question.caseStudyContext}\n`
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
  "textbook_page": null,
  "lecture_quote": "EXACT verbatim substring copied from Retrieved Course Lecture Excerpt that proves the answer, or 'NONE'",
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
  "textbook_page": null,
  "lecture_quote": "EXACT verbatim substring copied from Retrieved Course Lecture Excerpt that proves the answer, or 'NONE'",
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
  "textbook_page": null,
  "lecture_quote": "EXACT verbatim substring copied from Retrieved Course Lecture Excerpt that proves the answer, or 'NONE'",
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
  "textbook_page": null,
  "lecture_quote": "EXACT verbatim substring copied from Retrieved Course Lecture Excerpt that proves the answer, or 'NONE'",
  "summary": "1-2 concise sentences justifying the final answer.",
  "alternateKey": "second-most plausible lowercase option letter",
  "selectedKey": "single final lowercase option letter chosen strictly from your option_evaluations & trap_audit above"
}`;
  }

  return `Academic Course & Module Context: ${cleanCourse}
${marksHeader}${mathBlock}${caseStudyBlock}${lectureBlock}${excludedBlock}${strictBlock}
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
  const rawLectureQuote = parsed.lecture_quote || parsed.lecture_grounding || '';
  const parsedPageNum = parsed.textbook_page !== undefined && parsed.textbook_page !== null && !Number.isNaN(Number(parsed.textbook_page))
    ? Number(parsed.textbook_page)
    : null;
  const fullProof = {
    domain_interpretation: parsed.domain_interpretation || '',
    analysis: analysisSnapshot,
    trap_audit: parsed.trap_audit || '',
    lecture_quote: rawLectureQuote,
    textbook_page: parsedPageNum,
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
      lectureQuote: /^none$/i.test(String(rawLectureQuote || '').trim()) ? '' : String(rawLectureQuote || '').trim(),
      textbookPage: parsedPageNum,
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
      lectureQuote: /^none$/i.test(String(rawLectureQuote || '').trim()) ? '' : String(rawLectureQuote || '').trim(),
      textbookPage: parsedPageNum,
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
      lectureQuote: /^none$/i.test(String(rawLectureQuote || '').trim()) ? '' : String(rawLectureQuote || '').trim(),
      textbookPage: parsedPageNum,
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
    lectureQuote: /^none$/i.test(String(rawLectureQuote || '').trim()) ? '' : String(rawLectureQuote || '').trim(),
    textbookPage: parsedPageNum,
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
  const textFreq = new Map();
  options.forEach(o => {
    const norm = String(o && o.cleanText || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (norm) textFreq.set(norm, (textFreq.get(norm) || 0) + 1);
  });
  const chosenKeys = (question.isMultipleChoice && Array.isArray(result.selectedKeys) && result.selectedKeys.length > 0)
    ? result.selectedKeys
    : [result.selectedKey];
  return chosenKeys.some(k => {
    const opt = options.find(o => o.key.toLowerCase() === String(k || '').toLowerCase());
    if (!opt) return false;
    const norm = String(opt.cleanText || '').toLowerCase().replace(/\s+/g, ' ').trim();
    // Never reject by text when multiple options share the exact same text (e.g. duplicate AMIGO choices)
    if ((textFreq.get(norm) || 0) > 1) return false;
    return isOptionTextExcluded(opt.cleanText, excludedTexts);
  });
}

// 6. Resilient Raw Model Network Caller
async function invokeRawJsonCall({ provider, modelName, systemPrompt, userPrompt, images = [], apiKey, timeoutMs = 10000, diagnostics = [] }) {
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
      const parts = [{ text: combinedPrompt }];
      if (Array.isArray(images) && images.length > 0) {
        images.slice(0, 2).forEach(im => {
          if (im && im.data && im.mimeType) {
            parts.push({ inlineData: { mimeType: im.mimeType, data: im.data } });
          }
        });
      }
      bodyObj = {
        contents: [{ parts }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.0, maxOutputTokens: 2048 }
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

    // If strict response_format was rejected (400), retry cleanly as plain text JSON once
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
      const data = await Promise.race([
        res.json(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Body read timeout')), timeoutMs))
      ]);
      let rawContent = '';
      if (provider === 'gemini' || provider === 'gemini-lite') {
        const parts = Array.isArray(data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts)
          ? data.candidates[0].content.parts
          : [];
        // Gemini 2.5 Flash may emit internal { thought: true } parts ahead of the JSON output parts
        rawContent = parts
          .filter(p => p && !p.thought && typeof p.text === 'string')
          .map(p => p.text)
          .join('')
          .trim();
      } else {
        const msg = data && data.choices && data.choices[0] && data.choices[0].message;
        rawContent = (msg && msg.content) || '';
        if (!rawContent && msg && msg.reasoning_content) {
          const fallbackParsed = safeExtractJson(msg.reasoning_content);
          if (fallbackParsed && (fallbackParsed.selectedKey || fallbackParsed.selectedKeys || fallbackParsed.selectedMatches || fallbackParsed.winnerKey || fallbackParsed.winnerKeys)) {
            rawContent = msg.reasoning_content;
          }
        }
      }

      if (rawContent) {
        const parsed = safeExtractJson(rawContent);
        if (parsed) {
          model429Strikes.delete(`${provider}:${modelName}`);
          diagnostics.push(`${provider}/${modelName}:ok`);
          return { parsed, provider, modelName };
        }
      }
      diagnostics.push(`${provider}/${modelName}:bad_json`);
      markModelCooldown(provider, modelName, 422);
    } else {
      diagnostics.push(`${provider}/${modelName}:${res.status}`);
      if ([400, 401, 402, 403, 404, 413, 429, 502, 503, 504].includes(res.status)) {
        const retryAfterMs = res.status === 429 ? parseRetryAfterMs(res) : null;
        markModelCooldown(provider, modelName, res.status, retryAfterMs);
      }
      console.warn(`[StudyPilot Background] ${provider} (${modelName}) returned status: ${res.status}`);
    }
  } catch (err) {
    diagnostics.push(`${provider}/${modelName}:err(${err.message || 'timeout'})`);
    if (err && (err.name === 'AbortError' || /abort|timeout/i.test(err.message || ''))) {
      modelCooldowns.set(`${provider}:${modelName}`, Date.now() + 15000);
    }
    console.warn(`[StudyPilot Background] ${provider} (${modelName}) error: ${err.message}`);
  }
  return null;
}

function getProviderSlots(userConfig = {}) {
  return [
    { provider: 'groq', models: GROQ_MODELS, apiKey: userConfig.groqApiKey || unmaskKey(GROQ_BLOB), timeoutMs: 10000 },
    { provider: 'gemini', models: FRONTIER_GEMINI_MODELS, apiKey: (Date.now() > geminiQuotaExhaustedUntil) ? (userConfig.geminiApiKey || unmaskKey(GEMINI_BLOB)) : '', timeoutMs: 13000 },
    { provider: 'cerebras', models: CEREBRAS_MODELS, apiKey: (Date.now() > cerebrasQuotaExhaustedUntil) ? (userConfig.cerebrasApiKey || '') : '', timeoutMs: 8500 },
    { provider: 'nvidia', models: NVIDIA_MODELS, apiKey: (Date.now() > nvidiaQuotaExhaustedUntil) ? (userConfig.nvidiaApiKey || unmaskKey(NVIDIA_BLOB)) : '', timeoutMs: 11000 },
    { provider: 'gemini-lite', models: LITE_GEMINI_MODELS, apiKey: (Date.now() > geminiQuotaExhaustedUntil) ? (userConfig.geminiApiKey || unmaskKey(GEMINI_BLOB)) : '', timeoutMs: 10000 }
  ].filter(slot => Boolean(slot.apiKey));
}

async function solveViaSlot(slot, systemPrompt, userPrompt, question, diagnostics, excludedTexts, excludedModelPairs, deadlineTs, maxModels, onRejected) {
  if (!slot) return null;
  const limit = maxModels || slot.models.length;
  const questionImages = (question && Array.isArray(question.images)) ? question.images : [];
  let tried = 0;
  for (const modelName of slot.models) {
    if (tried >= limit) break;
    if (slot.provider === 'nvidia' && Date.now() < nvidiaQuotaExhaustedUntil) break;
    const remainingMs = deadlineTs - Date.now();
    if (remainingMs < 1500) {
      diagnostics.push('budget_deadline_reached');
      return null;
    }
    if (excludedModelPairs && excludedModelPairs.has(`${slot.provider}:${modelName}`)) continue;
    tried++;
    const raw = await invokeRawJsonCall({
      provider: slot.provider,
      modelName,
      systemPrompt,
      userPrompt,
      images: questionImages,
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
        if (typeof onRejected === 'function') onRejected(normalized);
      }
    }
  }
  return null;
}

async function runFirstAvailableProvider(slots, systemPrompt, userPrompt, diagnostics, excludeList = [], deadlineTs = Date.now() + 28000, question = null, excludedTexts = [], callOptions = {}) {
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
      const remainingMs = deadlineTs - Date.now();
      if (remainingMs < 1500) {
        diagnostics.push('budget_deadline_reached');
        return null;
      }
      if (excludedModelPairs.has(`${slot.provider}:${modelName}`)) continue;
      const raw = await invokeRawJsonCall({
        provider: slot.provider,
        modelName,
        systemPrompt,
        userPrompt,
        images: (question && Array.isArray(question.images)) ? question.images : [],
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
          if (normalized) {
            diagnostics.push(`${slot.provider}/${modelName}:excluded_pick_rejected`);
            if (callOptions && typeof callOptions.onRejected === 'function') {
              callOptions.onRejected(normalized);
            }
            if (diagnostics.filter(d => d.endsWith(':excluded_pick_rejected')).length >= 3) {
              return null;
            }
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

function attachProofMetadata(result, question, lectureDigest = '', symbolicFacts = '', topBookPages = []) {
  if (!result || result.failed) return result;
  const qCheck = verifyQuoteGrounded(result.lectureQuote || (result.proof && result.proof.lecture_quote) || '', lectureDigest);
  const lectureQuote = qCheck.verified ? qCheck.quote : '';
  const lectureQuoteVerified = Boolean(qCheck.verified);
  const symbolicVerified = Boolean(symbolicFacts && symbolicFacts.length > 0);
  const skepticStatus = result.skepticStatus || 'not-run';

  let textbookPage = result.textbookPage || (result.proof && result.proof.textbook_page) || null;
  if (!textbookPage && lectureQuote && lectureDigest) {
    const idx = lectureDigest.toLowerCase().indexOf(lectureQuote.slice(0, 32).toLowerCase());
    if (idx !== -1) {
      const prefix = lectureDigest.slice(Math.max(0, idx - 180), idx);
      const pageMatches = prefix.match(/\[Textbook p\.(\d+)\]/g);
      if (pageMatches && pageMatches.length > 0) {
        const last = pageMatches[pageMatches.length - 1].match(/\d+/);
        if (last) textbookPage = Number(last[0]);
      }
    }
  }
  if (!textbookPage && lectureQuoteVerified && Array.isArray(topBookPages) && topBookPages.length > 0) {
    textbookPage = topBookPages[0];
  }

  const hasWeakSignal = result.juryQuality === 'same-family' ||
    (result.juryQuality === 'single-frontier' && !lectureQuoteVerified && !symbolicVerified) ||
    result.councilOutcome === 'split-keep-primary' ||
    skepticStatus === 'challenged-unresolved';

  let proofGrade = 'VERIFIED';
  if (hasWeakSignal) {
    proofGrade = 'NEEDS_REVIEW';
  } else if (lectureQuoteVerified || symbolicVerified || skepticStatus === 'confirmed' || skepticStatus === 'escalated-kept' || skepticStatus === 'escalated-flipped') {
    proofGrade = (lectureQuoteVerified || symbolicVerified) ? 'PROVEN' : 'VERIFIED';
  }

  return {
    ...result,
    lectureQuote,
    lectureQuoteVerified,
    textbookPage,
    symbolicVerified,
    skepticStatus,
    proofGrade
  };
}

async function resolveEffectiveDigest(courseContext, question, existingDigest = '') {
  let effectiveDigest = existingDigest || '';
  let textbookMeta = null;
  let topBookPages = [];
  try {
    const book = await loadCourseTextbook(courseContext);
    const retriever = getStudyPilotRetriever();
    if (book && Array.isArray(book.chunks) && retriever) {
      textbookMeta = { code: book.code, title: book.title, pageCount: book.pageCount };
      const retrieved = retriever.retrieveTextbookContext(book.chunks, question, 2200);
      if (retrieved && retrieved.contextText) {
        topBookPages = retrieved.topPages || [];
        effectiveDigest = effectiveDigest
          ? `${effectiveDigest}\n\n${retrieved.contextText}`.slice(0, 3000)
          : retrieved.contextText;
      }
    }
  } catch (e) {}
  return { effectiveDigest, textbookMeta, topBookPages };
}

async function executeBackgroundAiSolve(question, courseContext, userConfig = {}) {
  const isWeighted = Boolean(question && question.marks && question.marks >= 2);
  const deadlineTs = Date.now() + (isWeighted ? 52000 : 45000);
  const options = Array.isArray(question && question.options) ? question.options : [];
  const excludedTexts = Array.isArray(userConfig.excludedOptionTexts) ? userConfig.excludedOptionTexts : [];

  if (!question) {
    return { failed: true, selectedKey: null, confidence: 0, reasoning: 'Missing question payload.', engine: 'AI Cascade Unavailable' };
  }
  if (question.questionType !== 'text' && question.questionType !== 'select' && options.length === 0) {
    return { failed: true, selectedKey: null, confidence: 0, reasoning: 'Question has 0 answer options (non-question Information block).', engine: 'AI Cascade Unavailable' };
  }

  // Textbook-First Retrieval: auto-query bundled Semester-III PDF textbook when available
  const { effectiveDigest, textbookMeta, topBookPages } = await resolveEffectiveDigest(
    courseContext,
    question,
    (userConfig && userConfig.lectureDigest) || ''
  );

  const effectiveConfig = { ...userConfig, lectureDigest: effectiveDigest };

  const optionsPayload = options.map(o => ({ key: o.key, text: o.cleanText }));
  const optionsStr = optionsPayload.length > 0
    ? optionsPayload.map(o => `(${o.key}) ${o.text}${isOptionTextExcluded(o.text, excludedTexts) ? ' [CONFIRMED WRONG BY LMS GRADING — STRICTLY DO NOT PICK]' : ''}`).join('\n')
    : '(Dropdown matching or short-answer question)';
  const marksHeader = (question.marks && question.marks >= 2)
    ? `[Worth ${question.marks} Marks — High-Weight Exam Question: Verify Every Subtle Distinction]\n`
    : '';

  const diagnostics = [];
  const slots = getProviderSlots(effectiveConfig);
  const hasImages = Array.isArray(question.images) && question.images.length > 0;
  if (hasImages) {
    const visionRank = (p) => (p === 'gemini' ? 0 : (p === 'gemini-lite' ? 1 : 2));
    slots.sort((a, b) => visionRank(a.provider) - visionRank(b.provider));
  }
  const symbolicFacts = runSymbolicVerificationChecks(question);
  const prompt = buildSubjectPrompt(question, courseContext, marksHeader, optionsStr, effectiveConfig);
  const blindSystem = hasImages
    ? 'You are an elite university subject-matter expert solving an academic exam with attached diagram/chart images. Inspect the attached image(s) carefully (axes, values, labels, quartiles, nodes, edges) alongside provided textbook excerpts. Output strictly valid JSON matching the requested schema, completing step-by-step option analysis BEFORE committing to the final answer field at the end.'
    : 'You are an elite university subject-matter expert solving an academic exam from first principles and provided textbook excerpts. Output strictly valid JSON matching the requested schema, completing step-by-step option analysis BEFORE committing to the final answer field at the end.';

  // Stage 1: Textbook-First 1-Call Primary Solve
  const slotA = slots[0] || null;
  const slotB = slots[1] || null;

  // Weight-First Quota Protection: on multi-mark high-stakes questions, wait briefly for Frontier cooldown
  if (effectiveConfig && effectiveConfig.isHighStakes && slotA) {
    const soonestWait = getSoonestCooldownMs(slotA);
    const maxPatienceMs = isWeighted ? 12500 : 4500;
    if (soonestWait > 0 && soonestWait <= maxPatienceMs && Date.now() + soonestWait + 12000 < deadlineTs) {
      await new Promise(r => setTimeout(r, soonestWait + 120));
    }
  }

  let lastRejectedJuror = null;
  let jurorA = await solveViaSlot(slotA, blindSystem, prompt, question, diagnostics, excludedTexts, null, deadlineTs, undefined, (r) => {
    if (!lastRejectedJuror) lastRejectedJuror = r;
  });

  // If Primary Slot A failed (429/503/timeout/excluded), sweep remaining slots cleanly
  if (!jurorA && slots.length > 1 && Date.now() + 2500 < deadlineTs && diagnostics.filter(d => d.endsWith(':excluded_pick_rejected')).length < 3) {
    const backupHit = await runFirstAvailableProvider(slots.slice(1), blindSystem, prompt, diagnostics, [], deadlineTs, question, excludedTexts, {
      onRejected: (r) => { if (!lastRejectedJuror) lastRejectedJuror = r; }
    });
    if (backupHit && backupHit.normalized) {
      jurorA = backupHit.normalized;
    }
  }

  // If rate-limited (429/cooldown) with budget left, wait out the shortest Retry-After burst (up to 2 passes) and recover cleanly
  for (let recoveryPass = 0; recoveryPass < 2 && !jurorA; recoveryPass++) {
    if (!diagnostics.some(d => d.endsWith(':429') || d.endsWith(':cooldown') || d.endsWith(':bad_json'))) break;
    const soonestAny = getSoonestActiveModelCooldownMs(slots, 16000);
    if (Number.isFinite(soonestAny) && soonestAny > 0 && Date.now() + soonestAny + 5000 < deadlineTs) {
      await new Promise(r => setTimeout(r, soonestAny + 250));
      const recovered = await runFirstAvailableProvider(slots, blindSystem, prompt, diagnostics, [], deadlineTs, question, excludedTexts);
      if (recovered && recovered.normalized) {
        jurorA = recovered.normalized;
      }
    } else {
      break;
    }
  }

  // Strictly handle constrained retry if ALL returned picks were empirically disproven on retries
  if (!jurorA && excludedTexts.length > 0 && Date.now() + 3000 < deadlineTs) {
    const strictPrompt = buildSubjectPrompt(question, courseContext, marksHeader, optionsStr, {
      ...effectiveConfig,
      strictExclusionNotice: `All prior model attempts chose an option ALREADY CONFIRMED WRONG (${excludedTexts.join(', ')}). Evaluate ONLY the remaining valid options cleanly.`
    });
    const constrained = await runFirstAvailableProvider(slots, blindSystem, strictPrompt, diagnostics, [], deadlineTs, question, excludedTexts, {
      onRejected: (r) => { if (!lastRejectedJuror) lastRejectedJuror = r; }
    });
    if (constrained && constrained.normalized) {
      jurorA = constrained.normalized;
    }
  }

  // Ultimate Anti-Deadlock Guard: if models answered :ok but local excludedTexts rejected every answer, accept AI consensus instead of crashing
  if (!jurorA && lastRejectedJuror && diagnostics.some(d => d.endsWith(':excluded_pick_rejected'))) {
    jurorA = {
      ...lastRejectedJuror,
      councilOutcome: 'constraint-override',
      reasoning: `${lastRejectedJuror.reasoning || ''} [Constraint-Override: local elimination conflicted with AI consensus]`.trim()
    };
  }

  // All live cloud providers failed -> fail loudly! NEVER guess option 'a' or static regex trivia!
  if (!jurorA) {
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

  const finishSolve = async (winnerObj) => {
    let resolved = winnerObj;
    const shouldSkeptic = Boolean(effectiveConfig && effectiveConfig.runSkepticAudit && Date.now() + 3500 < deadlineTs);
    if (shouldSkeptic && resolved && !resolved.failed) {
      resolved = await executeSkepticAudit({
        question,
        courseContext,
        candidate: resolved,
        lectureDigest: effectiveDigest,
        symbolicFacts,
        excludedOptionTexts: excludedTexts,
        config: effectiveConfig
      }, deadlineTs);
    }
    const attached = attachProofMetadata(resolved, question, effectiveDigest, symbolicFacts, topBookPages);
    if (textbookMeta) {
      attached.textbookCode = textbookMeta.code;
    }
    return attached;
  };

  // Check if 1-call Textbook-Grounded Primary Solve is already PROVEN & high-confidence.
  // NEVER skip Cross-Family 2nd Opinion on negative traps (NOT/EXCEPT/FALSE), composite options (All/None/Both of the above),
  // or when the model's own summary contradicts its selectedKey!
  const primaryQuoteCheck = verifyQuoteGrounded(
    jurorA.lectureQuote || (jurorA.proof && jurorA.proof.lecture_quote) || '',
    effectiveDigest
  );
  const primaryConf = typeof jurorA.confidence === 'number' ? jurorA.confidence : 0;
  const hasNegativeTrap = /\b(?:not|except|false|incorrect|least|never|neither|wrong)\b/i.test(question.questionText || '');
  const allOfAboveOpt = options.find(o => /\b(?:all\s+of\s+the\s+above|all\s+listed\s+options)\b/i.test(o.cleanText || ''));
  const hasCompositeOption = Boolean(allOfAboveOpt) || options.some(o => /\b(?:none\s+of\s+the\s+above|both\s+[a-d]\s*(?:&|and)\s*[a-d])\b/i.test(o.cleanText || ''));
  const summaryBlob = `${jurorA.reasoning || ''} ${(jurorA.proof && jurorA.proof.trap_audit) || ''}`;
  const hasSummaryContradiction = Boolean(
    allOfAboveOpt &&
    jurorA.selectedKey !== allOfAboveOpt.key.toLowerCase() &&
    /\b(?:all\s+(?:listed\s+)?options|all\s+of\s+the\s+above|all\s+(?:three|four)\s+(?:options|statements)|every\s+option)\b/i.test(summaryBlob)
  );
  const minConfForSingleCall = (effectiveConfig && effectiveConfig.isHighStakes) ? 0.96 : 0.90;
  const needsCrossCheck = !primaryQuoteCheck.verified || primaryConf < minConfForSingleCall || isWeighted || hasNegativeTrap || hasCompositeOption || hasSummaryContradiction || Boolean(effectiveConfig && effectiveConfig.forceJury);

  if (!needsCrossCheck) {
    jurorA.councilOutcome = 'textbook-proven';
    jurorA.juryQuality = 'textbook-proven';
    jurorA.engine = `Textbook-Grounded (${jurorA.provider})`;
    jurorA.providerDiagnostics = diagnostics;
    return finishSolve(jurorA);
  }

  // Conditional 2nd-opinion cross-family verification when unquoted, borderline (<0.90), or multi-mark
  const findReplacementJuror = async (existingJuror) => {
    const existingFamily = getModelFamily(existingJuror.provider);
    let triedSlotB = false;
    if (slotB && getModelFamily(slotB.provider) !== existingFamily) {
      triedSlotB = true;
      const hitB = await solveViaSlot(slotB, blindSystem, prompt, question, diagnostics, excludedTexts, null, deadlineTs);
      if (hitB) return hitB;
    }
    const startIdx = triedSlotB ? 2 : 1;
    for (let sIdx = startIdx; sIdx < slots.length; sIdx++) {
      const candidateSlot = slots[sIdx];
      if (!candidateSlot || getModelFamily(candidateSlot.provider) === existingFamily) continue;
      const cap = candidateSlot.provider === 'nvidia' ? 1 : 2;
      const hit = await solveViaSlot(candidateSlot, blindSystem, prompt, question, diagnostics, excludedTexts, null, deadlineTs, cap);
      if (hit) return hit;
    }
    for (let sIdx = startIdx; sIdx < slots.length; sIdx++) {
      const candidateSlot = slots[sIdx];
      if (!candidateSlot || candidateSlot.provider === existingJuror.provider) continue;
      const hit = await solveViaSlot(candidateSlot, blindSystem, prompt, question, diagnostics, excludedTexts, null, deadlineTs, 2);
      if (hit) return hit;
    }
    return null;
  };

  let jurorB = null;
  if (Date.now() + 2500 < deadlineTs) {
    jurorB = await findReplacementJuror(jurorA);
  }

  // Only one provider family responded
  if (!jurorB) {
    jurorA.councilOutcome = 'single-frontier';
    jurorA.juryQuality = 'single-frontier';
    jurorA.providerDiagnostics = diagnostics;
    return finishSolve(jurorA);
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
    return finishSolve(jurorA);
  }

  // Stage 2: Disagreement Detected! Independent 3rd-Model Devil's Advocate Arbiter critiques BOTH blind proofs!
  if (Date.now() + 2500 < deadlineTs) {
    const lectureBlock = effectiveDigest
      ? `\nCOURSE TEXTBOOK / LECTURE EXCERPT:\n${effectiveDigest}\n`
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
      return finishSolve(winner);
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
  return finishSolve(preferred);
}

// 7C. StudyPilot v5.0 Agent 3 AI Adversarial Skeptic (Falsifier + Steelman + Supreme Court Escalation)
async function executeSkepticAudit(payload = {}, deadlineOverride = null) {
  const {
    question,
    courseContext = '',
    candidate = null,
    lectureDigest = '',
    symbolicFacts = '',
    excludedOptionTexts = [],
    config = {}
  } = payload;

  if (!question || !candidate || candidate.failed) {
    return candidate || { failed: true, selectedKey: null, reasoning: 'Missing candidate for Skeptic audit.' };
  }

  const deadlineTs = deadlineOverride || (Date.now() + 26000);
  const diagnostics = [];
  const slots = getProviderSlots(config);
  const options = Array.isArray(question.options) ? question.options : [];
  const computedFacts = symbolicFacts || runSymbolicVerificationChecks(question);
  const resolvedDigestInfo = (lectureDigest && lectureDigest.includes('[Textbook p.'))
    ? { effectiveDigest: lectureDigest, topBookPages: [] }
    : await resolveEffectiveDigest(courseContext, question, lectureDigest);
  const skDigest = resolvedDigestInfo.effectiveDigest;
  const skBookPages = resolvedDigestInfo.topBookPages;
  const mathBlock = computedFacts ? `\nDETERMINISTIC MATH WORKSHEET:\n${computedFacts}\n` : '';
  const lectureBlock = skDigest
    ? `\nRETRIEVED COURSE TEXTBOOK / LECTURE EXCERPT:\n${skDigest}\n`
    : '';

  const candSig = getCanonicalAnswerSignature(candidate, question);
  const optionsStr = options.length > 0
    ? options.map(o => `(${o.key}) ${o.cleanText}`).join('\n')
    : (Array.isArray(question.selectControls)
      ? question.selectControls.map(sc => `Row ${sc.index} ("${sc.prompt}"): [${sc.choices.map(c => c.text).join(', ')}]`).join('\n')
      : '(Short-answer prompt)');
  const candText = question.questionType === 'select'
    ? JSON.stringify(candidate.selectedMatches || '')
    : (question.isMultipleChoice && Array.isArray(candidate.selectedKeys)
      ? candidate.selectedKeys.map(k => `(${k.toUpperCase()})`).join('+')
      : `(${String(candidate.selectedKey || '').toUpperCase()}) ${((options.find(o => o.key.toLowerCase() === String(candidate.selectedKey || '').toLowerCase()) || {}).cleanText) || ''}`);

  let skepticSchema = `{
  "attack_on_chosen": "Try to prove the chosen answer WRONG via counterexamples, exceptions, negative wording (NOT/EXCEPT), or course text.",
  "rejected_options_steelman": "Strongest honest argument for each unselected option; check if ANY unselected option fits better.",
  "lecture_quote": "EXACT verbatim substring copied from Retrieved Course Lecture Excerpt that settles the answer, or 'NONE'",
  "challenged": false,
  "confidence": 0.95,
  "betterKey": "lowercase option letter ONLY if challenged=true, else ''"
}`;
  if (question.questionType === 'text') {
    skepticSchema = `{
  "attack_on_chosen": "...",
  "lecture_quote": "...",
  "challenged": false,
  "confidence": 0.95,
  "betterKey": "<exact corrected answer string ONLY if challenged=true, else ''>"
}`;
  } else if (question.isMultipleChoice) {
    skepticSchema = `{
  "attack_on_chosen": "...",
  "rejected_options_steelman": "...",
  "lecture_quote": "...",
  "challenged": false,
  "confidence": 0.95,
  "betterKeys": ["all verified lowercase option letters if challenged=true"],
  "betterKey": "primary letter if challenged=true"
}`;
  } else if (question.questionType === 'select') {
    skepticSchema = `{
  "attack_on_chosen": "...",
  "lecture_quote": "...",
  "challenged": false,
  "confidence": 0.95,
  "betterMatches": {"0": "<exact corrected choice text>"}
}`;
  }

  const skepticPrompt = `Academic Course: ${courseContext || 'University Academic Assessment'} (${question.marks || 1} Marks)
${mathBlock}${lectureBlock}Question: ${question.questionText}
Options / Controls:
${optionsStr}

TENTATIVE ANSWER TO FALSIFY (${candidate.engine || 'Jury'}):
${candText}
Jury Summary: ${candidate.reasoning || ''}

ROLE (Hostile Adversarial Academic Examiner):
Assume the tentative answer above MIGHT contain a hidden blunder (a misread NOT/EXCEPT/FALSE, wrong definition, quantifier trap like always/only/never, compiler rule, or math error).
1. Ruthlessly try to DISPROVE ${candText}.
2. Steelman the alternatives.
3. Set "challenged": true ONLY if you find a clear concrete error and can defend a strictly superior answer with confidence >= 0.85. Otherwise set "challenged": false and quote supporting proof.
Return strictly valid JSON:
${skepticSchema}`;

  const skepticSys = 'You are an Adversarial Academic Skeptic. Your job is to expose hidden errors even when prior AI models agreed. Return strictly valid JSON.';
  const excludeCand = candidate.provider && candidate.modelName ? [{ provider: candidate.provider, modelName: candidate.modelName }] : [];
  const skHit = await runFirstAvailableProvider(slots, skepticSys, skepticPrompt, diagnostics, excludeCand, deadlineTs, null, [], {});
  const skParsed = skHit && (skHit.parsed || (skHit.raw && skHit.raw.parsed));

  if (!skParsed) {
    return attachProofMetadata({
      ...candidate,
      skepticStatus: 'unavailable',
      skepticNotes: 'Adversarial Skeptic unavailable or timed out.'
    }, question, skDigest, computedFacts, skBookPages);
  }

  const skProvider = (skHit && (skHit.provider || (skHit.raw && skHit.raw.provider))) || 'ai';
  const skModel = (skHit && (skHit.modelName || (skHit.raw && skHit.raw.modelName))) || '';
  const skQuote = skParsed.lecture_quote && !/^none$/i.test(String(skParsed.lecture_quote).trim())
    ? String(skParsed.lecture_quote).trim()
    : '';
  const bestQuote = verifyQuoteGrounded(skQuote, skDigest).verified ? skQuote : (candidate.lectureQuote || '');

  const isChallenged = skParsed.challenged === true && (typeof skParsed.confidence !== 'number' || skParsed.confidence >= 0.85);
  if (!isChallenged) {
    return attachProofMetadata({
      ...candidate,
      lectureQuote: bestQuote,
      confidence: Math.max(candidate.confidence || 0.94, 0.98),
      skepticStatus: 'confirmed',
      skepticNotes: skParsed.attack_on_chosen || 'Adversarial Skeptic tried to disprove this choice and found zero flaws.',
      engine: `${candidate.engine || 'Blind Jury'} + Skeptic✓ (${skProvider})`
    }, question, skDigest, computedFacts, skBookPages);
  }

  // Normalize Skeptic's counter-proposal cleanly
  const counterRaw = {
    ...skParsed,
    selectedKey: skParsed.betterKey || skParsed.alternateKey || skParsed.winnerKey,
    selectedKeys: skParsed.betterKeys || skParsed.alternateKeys || skParsed.winnerKeys,
    selectedMatches: skParsed.betterMatches || skParsed.alternateMatches || skParsed.winnerMatches,
    lecture_quote: bestQuote || skParsed.lecture_quote,
    summary: skParsed.attack_on_chosen || skParsed.rejected_options_steelman
  };
  const counterNorm = normalizeSolvedResult(counterRaw, question, `Skeptic (${skProvider})`, skProvider, skModel);
  const counterSig = getCanonicalAnswerSignature(counterNorm, question);

  if (!counterNorm || !counterSig || counterSig === candSig || isResultDisproven(counterNorm, question, excludedOptionTexts)) {
    return attachProofMetadata({
      ...candidate,
      lectureQuote: bestQuote,
      skepticStatus: 'confirmed',
      skepticNotes: skParsed.attack_on_chosen || 'Skeptic counter-check converged on the same answer.',
      engine: `${candidate.engine || 'Blind Jury'} + Skeptic✓ (${skProvider})`
    }, question, skDigest, computedFacts, skBookPages);
  }

  // Supreme Court Tie-Break between Jury (cand) vs Skeptic (counterNorm)
  if (Date.now() + 2500 < deadlineTs) {
    const supremePrompt = `Academic Course: ${courseContext || 'University Academic Assessment'} (${question.marks || 1} Marks)
${mathBlock}${lectureBlock}Question: ${question.questionText}
Options:
${optionsStr}

CASE A (Original Jury — ${candidate.engine || 'Jury'}):
Chosen: ${candText}
Reasoning: ${candidate.reasoning || ''}

CASE B (Adversarial Skeptic Challenge — ${skProvider}):
Chosen: ${question.questionType === 'select' ? JSON.stringify(counterNorm.selectedMatches) : `(${String(counterNorm.selectedKey).toUpperCase()})`}
Attack Proof: ${skParsed.attack_on_chosen || ''}
Alternative Case: ${skParsed.rejected_options_steelman || ''}

ROLE (Supreme Court Academic Tie-Breaker):
Determine objectively whether Case A erred (as Case B claims) or whether Case B overthought/misread and Case A is right.
Return strictly valid JSON validating the final winning answer (` + (question.questionType === 'text' ? '"winnerKey"' : question.questionType === 'select' ? '"selectedMatches"' : question.isMultipleChoice ? '"winnerKeys", "winnerKey"' : '"winnerKey"') + `, "decisive_reasoning", "lecture_quote", "confidence").`;

    const supSys = 'You are the Final Supreme Academic Court adjudicating between a Blind Jury and a Hostile Skeptic Critic. Return strictly valid JSON.';
    const supExcl = [
      ...(candidate.provider && candidate.modelName ? [{ provider: candidate.provider, modelName: candidate.modelName }] : []),
      ...(skProvider && skModel ? [{ provider: skProvider, modelName: skModel }] : [])
    ];
    const supHit = await runFirstAvailableProvider(slots, supSys, supremePrompt, diagnostics, supExcl, deadlineTs, question, excludedOptionTexts, {});
    if (supHit && supHit.normalized) {
      const winner = supHit.normalized;
      const winSig = getCanonicalAnswerSignature(winner, question);
      const flipped = winSig !== candSig;
      const supParsed = (supHit.raw && supHit.raw.parsed) || {};
      return attachProofMetadata({
        ...winner,
        selectedKey: winner.selectedKey,
        selectedKeys: winner.selectedKeys,
        selectedMatches: winner.selectedMatches,
        alternateKey: flipped ? candidate.selectedKey : counterNorm.selectedKey,
        lectureQuote: winner.lectureQuote || bestQuote,
        reasoning: supParsed.decisive_reasoning || winner.reasoning,
        confidence: typeof supParsed.confidence === 'number' ? supParsed.confidence : 0.99,
        councilOutcome: flipped ? 'skeptic-flipped' : 'skeptic-upheld',
        juryQuality: 'arbitrated',
        skepticStatus: flipped ? 'escalated-flipped' : 'escalated-kept',
        skepticNotes: flipped
          ? `Skeptic caught error in ${candText} -> Supreme Court upgraded to ${String(winner.selectedKey).toUpperCase()}: ${skParsed.attack_on_chosen || ''}`
          : `Supreme Court upheld ${candText} over Skeptic challenge.`,
        engine: flipped
          ? `⚡ Skeptic Flip (${winner.provider})`
          : `${candidate.engine || 'Jury'} + Supreme✓ (${winner.provider})`,
        providerDiagnostics: diagnostics
      }, question, skDigest, computedFacts, skBookPages);
    }
  }

  return attachProofMetadata({
    ...candidate,
    alternateKey: counterNorm.selectedKey || candidate.alternateKey,
    lectureQuote: bestQuote,
    skepticStatus: 'challenged-unresolved',
    skepticNotes: `Skeptic challenged ${candText} -> ${String(counterNorm.selectedKey).toUpperCase()} (${skParsed.attack_on_chosen || ''}); Supreme tie-breaker timed out.`
  }, question, skDigest, computedFacts, skBookPages);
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
  const { effectiveDigest: deltaDigest } = await resolveEffectiveDigest(courseContext, question, lectureDigest);
  const options = Array.isArray(question.options) ? question.options : [];
  const optionsStr = options.length > 0
    ? options.map(o => `(${o.key}) ${o.cleanText}`).join('\n')
    : (Array.isArray(question.selectControls)
      ? question.selectControls.map(sc => `Row ${sc.index} ("${sc.prompt}"): [${sc.choices.map(c => c.text).join(', ')}]`).join('\n')
      : '(Short-answer prompt)');
  const lectureBlock = deltaDigest
    ? `\n=== RETRIEVED COURSE TEXTBOOK / LECTURE EXCERPT ===\n${deltaDigest}\n`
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
    const proofTxt = String(parsed.contradiction_proof || '').trim();
    const hasConcreteProof = proofTxt.length >= 20 && !/^none\b/i.test(proofTxt);
    const isContra = parsed.contradicted === true && hasConcreteProof && (typeof parsed.confidence !== 'number' || parsed.confidence >= 0.94);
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

// 8. Long-Lived Port & Message Listeners for MV3 Stability (Zero 30s Idle Drops)
async function dispatchAiAction(action, payload = {}) {
  const withHardDeadline = (promise, limitMs, fallbackObj) => {
    let timer = null;
    return Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(fallbackObj), limitMs);
      })
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  };

  if (action === 'AUDIT_DELTA_CANDIDATES') {
    const result = await withHardDeadline(
      executeDeltaAuditChallenge(payload || {}),
      34000,
      { action: 'keep_prior', contradicted: false, reason: 'Delta audit hard-deadline reached.' }
    );
    return { success: true, result };
  }
  if (action === 'CHALLENGE_ANSWER_SKEPTIC') {
    const result = await withHardDeadline(
      executeSkepticAudit(payload || {}),
      34000,
      { failed: true, selectedKey: null, confidence: 0, reasoning: 'Skeptic audit hard-deadline reached.', engine: 'AI Cascade Timeout' }
    );
    return { success: Boolean(result && !result.failed), result };
  }
  if (action === 'SOLVE_QUESTION_SWARM') {
    const { question, courseContext, config } = payload || {};
    const result = await withHardDeadline(
      executeBackgroundAiSolve(question, courseContext, config),
      52000,
      {
        failed: true,
        selectedKey: null,
        confidence: 0,
        error: 'AI Cascade timed out after 52s (cloud providers slow or rate-limited). Retry once.',
        reasoning: 'AI Cascade timed out after 52s (cloud providers slow or rate-limited). Retry once.',
        engine: 'AI Cascade Timeout'
      }
    );
    return { success: Boolean(result && !result.failed), result, error: result && result.error };
  }
  return { success: false, error: `Unknown action: ${action}` };
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onConnect) {
  chrome.runtime.onConnect.addListener((port) => {
    if (!port || port.name !== 'studypilot-ai-stream') return;
    let alive = true;
    port.onDisconnect.addListener(() => { alive = false; });
    port.onMessage.addListener((msg) => {
      if (!msg || msg.action === 'PING') {
        if (alive) {
          try { port.postMessage({ action: 'PONG', ts: Date.now() }); } catch (e) {}
        }
        return;
      }
      const { requestId, action, payload } = msg;
      dispatchAiAction(action, payload)
        .then((res) => {
          if (alive) {
            try { port.postMessage({ requestId, ...res }); } catch (e) {}
          }
        })
        .catch((err) => {
          if (alive) {
            try {
              port.postMessage({
                requestId,
                success: false,
                error: (err && err.message) || 'Background AI port execution failed',
                result: {
                  failed: true,
                  selectedKey: null,
                  confidence: 0,
                  reasoning: (err && err.message) || 'Background AI port threw unexpected exception.',
                  engine: 'AI Cascade Unavailable'
                }
              });
            } catch (e) {}
          }
        });
    });
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'GET_TEXTBOOK_STATUS') {
      (async () => {
        const idx = await loadTextbookIndex();
        const retriever = getStudyPilotRetriever();
        const books = (idx && Array.isArray(idx.books)) ? idx.books : [];
        if (request.courseContext && retriever) {
          const match = retriever.matchBookMeta(request.courseContext, books);
          sendResponse({
            available: Boolean(match),
            match: match ? { code: match.code, title: match.title, pageCount: match.pageCount, chunkCount: match.chunkCount } : null,
            booksCount: books.length
          });
          return;
        }
        sendResponse({
          available: books.length > 0,
          books: books.map((b) => ({ code: b.code, title: b.title, pageCount: b.pageCount, chunkCount: b.chunkCount })),
          booksCount: books.length
        });
      })().catch(() => sendResponse({ available: false, books: [], booksCount: 0 }));
      return true;
    }

    if (request.action === 'AUDIT_DELTA_CANDIDATES' || request.action === 'CHALLENGE_ANSWER_SKEPTIC' || request.action === 'SOLVE_QUESTION_SWARM') {
      dispatchAiAction(request.action, request.payload || {})
        .then((res) => sendResponse(res))
        .catch((err) => {
          console.error(`[StudyPilot Background] ${request.action} error:`, err);
          sendResponse({
            success: false,
            error: (err && err.message) || 'Background solve failed',
            result: {
              failed: true,
              selectedKey: null,
              confidence: 0,
              reasoning: (err && err.message) || 'Background solve threw unexpected exception.',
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
    runSymbolicVerificationChecks,
    verifyQuoteGrounded,
    loadTextbookIndex,
    loadCourseTextbook,
    executeBackgroundAiSolve,
    executeDeltaAuditChallenge,
    executeSkepticAudit,
    GROQ_MODELS,
    CEREBRAS_MODELS,
    FRONTIER_GEMINI_MODELS,
    LITE_GEMINI_MODELS,
    NVIDIA_MODELS,
    resetProviderCooldowns: () => {
      modelCooldowns.clear();
      model429Strikes.clear();
      geminiQuotaExhaustedUntil = 0;
      nvidiaQuotaExhaustedUntil = 0;
      cerebrasQuotaExhaustedUntil = 0;
    }
  };
}
