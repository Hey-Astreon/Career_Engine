#!/usr/bin/env node
/* Zero-dependency Stride API Auth, CORS & Secret Hygiene Static Gate */
'use strict';

const fs = require('fs');
const path = require('path');

const strideRoot = path.resolve(__dirname, '..');
const apiRoot = path.join(strideRoot, 'src', 'app', 'api');
const srcRoot = path.join(strideRoot, 'src');

// Explicit allowlist of intentionally unauthenticated route handlers with justifications.
// Note: OPTIONS preflight handlers are implicitly allowed everywhere.
const PUBLIC_ROUTES = {
  'auth/[...nextauth]/route.ts': {
    methods: ['GET', 'POST'],
    reason: 'NextAuth authentication handler (owns credential/OAuth flow).',
  },
  'auth/register/route.ts': {
    methods: ['POST'],
    reason: 'Public account sign-up endpoint (bcrypt password hashing).',
  },
  'autopilot/auth/route.ts': {
    methods: ['POST'],
    reason: 'StridePilot extension sign-in endpoint exchanging credentials for bearer token.',
    allowWildcardWriteCors: true,
  },
  'autopilot/schema-cache/route.ts': {
    methods: ['GET'],
    reason: 'Read-only cached ATS form selector patterns (no PII); POST requires auth.',
  },
  'diagnostics/provider-endpoints/route.ts': {
    methods: ['GET'],
    reason: 'Read-only provider endpoint latency/failure aggregates (no PII).',
  },
  'jobs/[id]/description/route.ts': {
    methods: ['GET'],
    reason: 'Read-only public job description reader with strict HTTPS approved host allowlist.',
  },
  'public/metrics/route.ts': {
    methods: ['GET'],
    reason: 'Public landing-page aggregate counts.',
  },
  'sources/health/route.ts': {
    methods: ['GET'],
    reason: 'Read-only scraper source health status.',
  },
};

const AUTH_TOKENS_RE = /\b(getServerSession|verifyAutopilotToken|CRON_SECRET|STUDYPILOT_API_SECRET|NextAuth)\b/;
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function listFilesRecursive(dir, filterFn) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full, filterFn));
    else if (entry.isFile() && (!filterFn || filterFn(full))) out.push(full);
  }
  return out.sort();
}

function findMatchingParen(source, openIdx) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTick = false;
  for (let i = openIdx; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '\\' && (inSingle || inDouble || inTick)) {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble && !inTick) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !inTick) inDouble = !inDouble;
    else if (ch === '`' && !inSingle && !inDouble) inTick = !inTick;
    else if (!inSingle && !inDouble && !inTick) {
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function extractHandlerBody(source, method) {
  const re = new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\b`);
  const m = re.exec(source);
  if (!m) return null;
  const openParen = source.indexOf('(', m.index);
  if (openParen === -1) return '';
  const closeParen = findMatchingParen(source, openParen);
  if (closeParen === -1) return '';
  let i = source.indexOf('{', closeParen);
  if (i === -1) return '';
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTick = false;
  let inLineComment = false;
  let inBlockComment = false;
  const start = i;
  for (; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (!inSingle && !inDouble && !inTick) {
      if (ch === '/' && next === '/') {
        inLineComment = true;
        i += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i += 1;
        continue;
      }
    }
    if (ch === '\\' && (inSingle || inDouble || inTick)) {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble && !inTick) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !inTick) inDouble = !inDouble;
    else if (ch === '`' && !inSingle && !inDouble) inTick = !inTick;
    else if (!inSingle && !inDouble && !inTick) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return source.slice(start, i + 1);
      }
    }
  }
  return source.slice(start);
}

function detectExportedMethods(source) {
  const methods = new Set();
  for (const m of HTTP_METHODS) {
    if (new RegExp(`export\\s+(?:async\\s+)?function\\s+${m}\\b`).test(source)) methods.add(m);
    if (new RegExp(`export\\s+const\\s+${m}\\b`).test(source)) methods.add(m);
    if (new RegExp(`export\\s*\\{[^}]*\\bas\\s+${m}\\b`).test(source)) methods.add(m);
  }
  return [...methods];
}

function findAuthHelperNames(source) {
  // Collect local helper functions whose bodies reference a real auth token primitive.
  const helpers = new Set();
  const fnRe = /(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/g;
  let m;
  while ((m = fnRe.exec(source)) !== null) {
    const name = m[1];
    if (HTTP_METHODS.includes(name) || name === 'OPTIONS') continue;
    const start = source.indexOf('{', m.index);
    if (start === -1) continue;
    const slice = source.slice(start, start + 2400);
    if (AUTH_TOKENS_RE.test(slice)) helpers.add(name);
  }
  return helpers;
}

const errors = [];
const auditedRoutes = [];
const routeFiles = listFilesRecursive(apiRoot, (f) => path.basename(f) === 'route.ts');

for (const full of routeFiles) {
  const rel = path.relative(apiRoot, full).replace(/\\/g, '/');
  const source = fs.readFileSync(full, 'utf8');
  const methods = detectExportedMethods(source);
  const helpers = findAuthHelperNames(source);
  const allow = PUBLIC_ROUTES[rel];
  const hasWildcardCors = /["']Access-Control-Allow-Origin["']\s*[:=]\s*["']\*["']/.test(source);
  const hasDecryptPassword = /\bdecryptPassword\b/.test(source);

  if (hasWildcardCors && hasDecryptPassword) {
    errors.push(`${rel}: Access-Control-Allow-Origin: * paired with decryptPassword`);
  }

  for (const method of methods) {
    const isAllowlisted = Boolean(allow && allow.methods.includes(method));
    const body = extractHandlerBody(source, method);
    const checkScope = body === null ? source : body;

    let hasAuth = AUTH_TOKENS_RE.test(checkScope);
    if (!hasAuth && helpers.size > 0) {
      for (const h of helpers) {
        if (new RegExp(`\\b${h}\\s*\\(`).test(checkScope)) {
          hasAuth = true;
          break;
        }
      }
    }

    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    if (!hasAuth && !isAllowlisted) {
      errors.push(`${rel} [${method}]: missing auth guard (getServerSession/verifyAutopilotToken/CRON_SECRET/STUDYPILOT_API_SECRET) and not allowlisted`);
    }
    if (hasWildcardCors && isMutating && !hasAuth && !(allow && allow.allowWildcardWriteCors)) {
      errors.push(`${rel} [${method}]: Access-Control-Allow-Origin: * on unauthenticated mutating handler`);
    }
  }

  auditedRoutes.push(rel);
}

// Static secret & LLM URL hygiene across Stride/src/
const srcFiles = listFilesRecursive(srcRoot, (f) => /\.(?:ts|tsx)$/.test(f));
for (const full of srcFiles) {
  const rel = path.relative(strideRoot, full).replace(/\\/g, '/');
  const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

    // Allow explicit test-only fallbacks guarded within surrounding context.
    const ctx = lines.slice(Math.max(0, i - 8), Math.min(lines.length, i + 2)).join('\n');
    const isTestGuarded = /\b(isTestEnv|VITEST|NODE_ENV\s*===\s*["']test["'])\b/.test(ctx);

    if (/\?\?\s*["']fallback/i.test(line) && !isTestGuarded) {
      errors.push(`${rel}:${i + 1}: hardcoded ?? "fallback..." secret/default outside test-only guard`);
    }
    if (/\|\|\s*["'][^"']*secret[^"']*["']/i.test(line) && !isTestGuarded) {
      errors.push(`${rel}:${i + 1}: hardcoded || "...secret..." fallback outside test-only guard`);
    }
    if (/generativelanguage\.googleapis\.com[^\n"'`]*\?key=/i.test(line)) {
      errors.push(`${rel}:${i + 1}: LLM API key passed in URL query string (?key=); use x-goog-api-key header`);
    }
  }
}

// Verify production DB fail-fast guard in src/lib/db.ts
const dbPath = path.join(srcRoot, 'lib', 'db.ts');
if (fs.existsSync(dbPath)) {
  const dbSource = fs.readFileSync(dbPath, 'utf8');
  const hasProdFailFast =
    /phase-production-build/.test(dbSource) &&
    /NODE_ENV\s*===\s*["']production["']/.test(dbSource) &&
    /throw\s+new\s+Error\b/.test(dbSource);
  if (!hasProdFailFast) {
    errors.push('src/lib/db.ts: missing production fail-fast throw when TURSO_DATABASE_URL is absent (exempting tests and phase-production-build)');
  }
} else {
  errors.push('src/lib/db.ts: file not found');
}

console.log('=== Stride API Auth & Security Static Gate ===');
console.log(`Routes audited: ${auditedRoutes.length} | Allowlisted public entries: ${Object.keys(PUBLIC_ROUTES).length}`);
for (const [route, meta] of Object.entries(PUBLIC_ROUTES)) {
  console.log(`  ALLOW ${route} [${meta.methods.join(',')}] — ${meta.reason}`);
}

if (errors.length > 0) {
  console.log(`\nERRORS (${errors.length}):`);
  for (const e of errors) console.log(`  - ${e}`);
  process.exit(1);
}
console.log('\nPASS: Zero API auth / CORS / secret hygiene errors found.');
