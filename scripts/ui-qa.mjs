#!/usr/bin/env node
/**
 * ui-qa.mjs — Zero-new-dep Playwright UI/UX, A11y & Viewport Verification Gate
 *
 * Modes:
 *   node Stride/scripts/ui-qa.mjs --self-test
 *   node Stride/scripts/ui-qa.mjs --coco [--out <dir>] [--report-only]
 *   node Stride/scripts/ui-qa.mjs --url <http://...> [--out <dir>] [--report-only]
 *
 * Flags:
 *   --out <dir>      Screenshot output dir (defaults to OS temp dir, never Stride/)
 *   --report-only    Always exit 0 while printing full defect report
 *   --channel <name> Browser channel override (chrome | msedge | chromium)
 *   --json           Print raw JSON report only
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const STATIC_MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
};

function startStaticServer(rootDir) {
  const normalizedRoot = path.resolve(rootDir);
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
        let pathname = decodeURIComponent(reqUrl.pathname);
        if (pathname === "/") pathname = "/index.html";
        if (pathname.includes("\0")) {
          res.writeHead(400);
          res.end("Bad Request");
          return;
        }
        const candidate = path.resolve(normalizedRoot, "." + pathname);
        if (candidate !== normalizedRoot && !candidate.startsWith(normalizedRoot + path.sep)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        let targetFile = candidate;
        if (fs.existsSync(targetFile) && fs.statSync(targetFile).isDirectory()) {
          targetFile = path.join(targetFile, "index.html");
        }
        if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
          if (pathname === "/favicon.ico") {
            res.writeHead(204);
            res.end();
            return;
          }
          res.writeHead(404);
          res.end("Not Found");
          return;
        }
        const ext = path.extname(targetFile).toLowerCase();
        res.writeHead(200, { "Content-Type": STATIC_MIME[ext] || "application/octet-stream" });
        fs.createReadStream(targetFile).pipe(res);
      } catch {
        res.writeHead(400);
        res.end("Bad Request");
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        close: () =>
          new Promise((done) => {
            if (typeof server.closeAllConnections === "function") server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HUB_ROOT = path.resolve(__dirname, "..", "..");

const BAD_FIXTURE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>UI QA Bad Fixture</title>
  <style>
    body { margin: 0; font-family: Arial, sans-serif; background: #ffffff; }
    .wide { width: 2200px; height: 24px; background: #eaf1ff; color: #142033; }
    .muted { color: #728096; background: #ffffff; font-size: 14px; }
    button { width: 32px; height: 32px; outline: none; }
  </style>
</head>
<body>
  <div class="wide">Horizontal overflow fixture</div>
  <div onclick="window.__x = 1">Non-semantic clickable</div>
  <button type="button"><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14"/></svg></button>
  <p class="muted">Low contrast text sample (4.0:1)</p>
  <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" width="12" height="12" />
</body>
</html>`;

const GOOD_FIXTURE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>UI QA Good Fixture</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 16px; font-family: Arial, sans-serif; background: #ffffff; color: #142033; }
    p { margin: 0 0 12px; font-size: 15px; color: #142033; background: #ffffff; }
    button { min-width: 36px; min-height: 36px; background: #142033; color: #ffffff; border: 0; border-radius: 6px; }
    button:focus-visible, a:focus-visible { outline: 3px solid #1d5fd1; outline-offset: 2px; }
  </style>
</head>
<body>
  <main>
    <p>High contrast accessible copy.</p>
    <button type="button" aria-label="Save changes">
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" fill="#ffffff"/></svg>
    </button>
    <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" width="12" height="12" alt="Spacer icon" />
  </main>
</body>
</html>`;

function parseArgs(argv) {
  const opts = {
    mode: null,
    url: null,
    outDir: path.join(os.tmpdir(), "stride-ui-qa"),
    reportOnly: false,
    channel: null,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--self-test") opts.mode = "self-test";
    else if (arg === "--coco") opts.mode = "coco";
    else if (arg === "--url") {
      opts.mode = "url";
      opts.url = argv[++i] || null;
    } else if (arg === "--out") {
      opts.outDir = argv[++i] || opts.outDir;
    } else if (arg === "--channel") {
      opts.channel = argv[++i] || null;
    } else if (arg === "--report-only") {
      opts.reportOnly = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--help" || arg === "-h") {
      opts.mode = "help";
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function usage() {
  console.log(
    [
      "Usage:",
      "  node Stride/scripts/ui-qa.mjs --self-test",
      "  node Stride/scripts/ui-qa.mjs --coco [--out <dir>] [--report-only] [--channel chrome|msedge|chromium] [--json]",
      "  node Stride/scripts/ui-qa.mjs --url <http://...> [--out <dir>] [--report-only] [--channel chrome|msedge|chromium] [--json]",
    ].join("\n")
  );
}

async function launchBrowser(requestedChannel) {
  const candidates = requestedChannel
    ? [requestedChannel === "chromium" ? undefined : requestedChannel]
    : ["chrome", "msedge", undefined];
  let lastErr = null;
  for (const ch of candidates) {
    try {
      const browser = await chromium.launch(
        ch ? { headless: true, channel: ch } : { headless: true }
      );
      return { browser, channel: ch || "chromium" };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Failed to launch headless browser (${candidates.map((c) => c || "chromium").join(", ")}): ${lastErr?.message || lastErr}`
  );
}

/**
 * In-page DOM, viewport, a11y, focus-visible & WCAG 2.1 contrast audit.
 */
async function auditCurrentPage(page) {
  return page.evaluate(() => {
    const findings = [];

    function describeEl(el) {
      const tag = el.tagName.toLowerCase();
      const id = el.id ? `#${el.id}` : "";
      const cls =
        typeof el.className === "string" && el.className.trim()
          ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
          : "";
      return `${tag}${id}${cls}`;
    }

    function isVisible(el) {
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        parseFloat(style.opacity) === 0
      ) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }

    function parseRgba(str) {
      if (!str || str === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
      const m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
      if (!m) return null;
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] === undefined ? 1 : Number(m[4]),
      };
    }

    function blend(fg, bg) {
      const a = fg.a + bg.a * (1 - fg.a);
      if (a <= 0) return { r: 255, g: 255, b: 255, a: 1 };
      return {
        r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
        g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
        b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
        a,
      };
    }

    function relLum(c) {
      const toLin = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * toLin(c.r) + 0.7152 * toLin(c.g) + 0.0722 * toLin(c.b);
    }

    function contrastRatio(c1, c2) {
      const l1 = relLum(c1);
      const l2 = relLum(c2);
      const hi = Math.max(l1, l2);
      const lo = Math.min(l1, l2);
      return (hi + 0.05) / (lo + 0.05);
    }

    function toHex(c) {
      const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
      return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
    }

    function effectiveBg(el) {
      const layers = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const bg = parseRgba(window.getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0) {
          layers.push(bg);
          if (bg.a >= 0.999) break;
        }
        cur = cur.parentElement;
      }
      // Composite from deepest ancestor up over default white browser canvas.
      let acc = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        acc = blend(layers[i], acc);
      }
      return acc;
    }

    // 1. Horizontal overflow
    const scrollW = document.documentElement.scrollWidth;
    const innerW = window.innerWidth;
    if (scrollW > innerW + 1) {
      findings.push({
        type: "overflow",
        selector: "document",
        detail: `scrollWidth (${scrollW}px) > innerWidth (${innerW}px)`,
      });
    }

    // 2. Non-semantic clickable elements (<div|span|li onclick>)
    for (const el of document.querySelectorAll("div[onclick], span[onclick], li[onclick]")) {
      findings.push({
        type: "non-semantic-onclick",
        selector: describeEl(el),
        detail: `role=${el.getAttribute("role") || "none"}, tabindex=${el.getAttribute("tabindex") || "none"}`,
      });
    }

    // 3. Icon-only buttons without accessible name
    for (const btn of document.querySelectorAll("button")) {
      if (!isVisible(btn)) continue;
      const ariaLabel = (btn.getAttribute("aria-label") || "").trim();
      const labelledBy = (btn.getAttribute("aria-labelledby") || "").trim();
      let labelledByText = "";
      if (labelledBy) {
        labelledByText = labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent?.trim() || "")
          .join(" ")
          .trim();
      }
      const title = (btn.getAttribute("title") || "").trim();
      const text = (btn.innerText || btn.textContent || "").trim();
      const imgAlt = Array.from(btn.querySelectorAll("img"))
        .map((img) => (img.getAttribute("alt") || "").trim())
        .filter(Boolean)
        .join(" ");
      const svgTitle = Array.from(btn.querySelectorAll("svg title"))
        .map((t) => (t.textContent || "").trim())
        .filter(Boolean)
        .join(" ");
      if (!ariaLabel && !labelledByText && !title && !text && !imgAlt && !svgTitle) {
        findings.push({
          type: "missing-button-name",
          selector: describeEl(btn),
          detail: "Visible <button> lacks aria-label, aria-labelledby, title, text, img[alt], or svg title",
        });
      }
    }

    // 4. <img> missing alt attribute
    for (const img of document.querySelectorAll("img")) {
      if (!img.hasAttribute("alt")) {
        findings.push({
          type: "missing-img-alt",
          selector: describeEl(img),
          detail: `src=${(img.getAttribute("src") || "").slice(0, 60)}`,
        });
      }
    }

    // 5. :focus-visible stylesheet rule presence
    let hasFocusVisible = false;
    function scanRules(rules) {
      if (!rules) return;
      for (const rule of rules) {
        if (hasFocusVisible) return;
        if (rule.selectorText && rule.selectorText.includes(":focus-visible")) {
          hasFocusVisible = true;
          return;
        }
        if (rule.cssRules) {
          scanRules(rule.cssRules);
        }
      }
    }
    for (const sheet of document.styleSheets) {
      try {
        scanRules(sheet.cssRules);
      } catch {
        // Cross-origin stylesheet; skip safely
      }
      if (hasFocusVisible) break;
    }
    if (!hasFocusVisible) {
      findings.push({
        type: "missing-focus-visible",
        selector: "document.styleSheets",
        detail: "No :focus-visible selector found in accessible stylesheets",
      });
    }

    // 6. Computed WCAG 2.1 contrast on visible direct-text elements
    const skipTags = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "TITLE", "OPTION", "HEAD", "META"]);
    const contrastSeen = new Set();
    for (const el of document.querySelectorAll("body *")) {
      if (skipTags.has(el.tagName)) continue;
      if (el.closest("[aria-hidden='true']")) continue;
      if (el.hasAttribute("disabled") || el.closest("button[disabled], input[disabled], select[disabled]")) continue;
      if (!isVisible(el)) continue;

      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.nodeValue || "")
        .join(" ")
        .trim();
      if (!directText) continue;

      const style = window.getComputedStyle(el);
      const fgRaw = parseRgba(style.color);
      if (!fgRaw || fgRaw.a === 0) continue;
      const bg = effectiveBg(el);
      const fg = fgRaw.a < 1 ? blend(fgRaw, bg) : fgRaw;
      const ratio = contrastRatio(fg, bg);
      const fontSize = parseFloat(style.fontSize) || 16;
      const fontWeight = parseInt(style.fontWeight, 10) || 400;
      const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      const threshold = isLarge ? 3.0 : 4.5;

      if (ratio + 0.001 < threshold) {
        const key = `${describeEl(el)}|${toHex(fg)}|${toHex(bg)}`;
        if (contrastSeen.has(key)) continue;
        contrastSeen.add(key);
        findings.push({
          type: "low-contrast",
          selector: describeEl(el),
          detail: `${ratio.toFixed(2)}:1 < ${threshold.toFixed(1)}:1 (${toHex(fg)} on ${toHex(bg)}, ${fontSize.toFixed(1)}px/${fontWeight}) "${directText.slice(0, 32)}"`,
        });
      }
    }

    return {
      url: window.location.href,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scrollWidth: scrollW,
      hasFocusVisible,
      findings,
    };
  });
}

async function auditTarget(browser, targetUrl, viewports, options = {}) {
  const results = [];
  if (options.saveScreenshots) {
    fs.mkdirSync(options.outDir, { recursive: true });
  }
  const slug = options.slug || "target";

  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: vp });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 200));
    });
    page.on("pageerror", (err) => {
      pageErrors.push((err?.message || String(err)).slice(0, 200));
    });

    try {
      if (options.htmlContent !== undefined) {
        await page.setViewportSize(vp);
        await page.setContent(options.htmlContent, { waitUntil: "domcontentloaded" });
      } else {
        await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
        await page.waitForTimeout(400);
      }

      const audit = await auditCurrentPage(page);
      for (const msg of consoleErrors) {
        audit.findings.push({ type: "console-error", selector: "console", detail: msg });
      }
      for (const msg of pageErrors) {
        audit.findings.push({ type: "page-error", selector: "window", detail: msg });
      }

      let screenshotPath = null;
      if (options.saveScreenshots) {
        screenshotPath = path.join(options.outDir, `${slug}-${vp.width}x${vp.height}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: false });
      }

      results.push({ ...audit, screenshotPath });
    } finally {
      await context.close();
    }
  }
  return results;
}

function summarizeFindings(results) {
  const counts = {};
  let total = 0;
  for (const r of results) {
    for (const f of r.findings) {
      counts[f.type] = (counts[f.type] || 0) + 1;
      total++;
    }
  }
  return { total, counts };
}

function printReport(label, channel, results, asJson) {
  const summary = summarizeFindings(results);
  if (asJson) {
    console.log(JSON.stringify({ label, channel, summary, results }, null, 2));
    return summary;
  }

  console.log(`\n[ui-qa] ${label} (browser: ${channel})`);
  console.log(`Total findings: ${summary.total}`);
  if (summary.total > 0) {
    const breakdown = Object.entries(summary.counts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
    console.log(`Breakdown: ${breakdown}`);
  }
  for (const r of results) {
    console.log(
      `\n  Viewport ${r.viewport.width}x${r.viewport.height} (scrollWidth=${r.scrollWidth}, focusVisible=${r.hasFocusVisible})`
    );
    if (r.screenshotPath) console.log(`  Screenshot: ${r.screenshotPath}`);
    if (r.findings.length === 0) {
      console.log("    PASS: 0 findings");
      continue;
    }
    const grouped = {};
    for (const f of r.findings) {
      (grouped[f.type] ||= []).push(f);
    }
    for (const [type, list] of Object.entries(grouped)) {
      console.log(`    [${type}] (${list.length})`);
      for (const item of list.slice(0, 12)) {
        console.log(`      - ${item.selector}: ${item.detail}`);
      }
      if (list.length > 12) {
        console.log(`      ... (+${list.length - 12} more)`);
      }
    }
  }
  return summary;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.mode || opts.mode === "help") {
    usage();
    process.exit(opts.mode === "help" ? 0 : 2);
  }
  if (opts.mode === "url" && !opts.url) {
    console.error("Error: --url requires an http(s) URL");
    process.exit(2);
  }

  const { browser, channel } = await launchBrowser(opts.channel);
  try {
    if (opts.mode === "self-test") {
      const requiredBad = [
        "overflow",
        "non-semantic-onclick",
        "missing-button-name",
        "low-contrast",
        "missing-img-alt",
        "missing-focus-visible",
      ];
      const badRes = await auditTarget(browser, null, [{ width: 390, height: 844 }], {
        htmlContent: BAD_FIXTURE_HTML,
        saveScreenshots: false,
        slug: "self-test-bad",
      });
      const goodRes = await auditTarget(browser, null, [{ width: 390, height: 844 }], {
        htmlContent: GOOD_FIXTURE_HTML,
        saveScreenshots: false,
        slug: "self-test-good",
      });

      const badTypes = new Set(badRes[0].findings.map((f) => f.type));
      const missed = requiredBad.filter((t) => !badTypes.has(t));
      const goodCount = goodRes[0].findings.length;

      if (opts.json) {
        console.log(
          JSON.stringify(
            {
              channel,
              requiredBad,
              detectedBad: Array.from(badTypes),
              missed,
              goodFindings: goodRes[0].findings,
            },
            null,
            2
          )
        );
      } else {
        console.log(`[ui-qa] self-test (browser: ${channel})`);
        console.log(`  Bad fixture detected (${badTypes.size}/${requiredBad.length}): ${Array.from(badTypes).join(", ")}`);
        console.log(`  Good fixture findings: ${goodCount}`);
        if (missed.length > 0) console.error(`  FAIL missed classes: ${missed.join(", ")}`);
        if (goodCount > 0) console.error(`  FAIL good fixture unexpected: ${JSON.stringify(goodRes[0].findings)}`);
      }
      if (missed.length > 0 || goodCount > 0) process.exit(1);
      if (!opts.json) console.log("  PASS: All 6 defect classes caught and clean fixture passed.");
      process.exit(0);
    }

    if (opts.mode === "coco") {
      const cocoDir = path.resolve(HUB_ROOT, "Coco AI");
      const cocoHtml = path.join(cocoDir, "index.html");
      if (!fs.existsSync(cocoHtml)) {
        throw new Error(`Coco AI HTML not found at ${cocoHtml}`);
      }
      const staticSrv = await startStaticServer(cocoDir);
      let results;
      try {
        results = await auditTarget(
          browser,
          `http://127.0.0.1:${staticSrv.port}/index.html`,
          [
            { width: 1280, height: 800 },
            { width: 420, height: 720 },
          ],
          { saveScreenshots: true, outDir: opts.outDir, slug: "coco" }
        );
      } finally {
        await staticSrv.close();
      }
      const summary = printReport("Coco AI/index.html", channel, results, opts.json);
      process.exit(!opts.reportOnly && summary.total > 0 ? 1 : 0);
    }

    if (opts.mode === "url") {
      const results = await auditTarget(
        browser,
        opts.url,
        [
          { width: 390, height: 844 },
          { width: 1280, height: 800 },
        ],
        { saveScreenshots: true, outDir: opts.outDir, slug: "url" }
      );
      const summary = printReport(opts.url, channel, results, opts.json);
      process.exit(!opts.reportOnly && summary.total > 0 ? 1 : 0);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(`[ui-qa] Fatal: ${err?.message || err}`);
  process.exit(1);
});
