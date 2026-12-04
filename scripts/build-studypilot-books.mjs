#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BOOKS_DIR = path.join(ROOT_DIR, 'Books semester 3');
const OUT_DIR = path.join(ROOT_DIR, 'studypilot', 'knowledge');

const CHUNK_SIZE = 750;
const CHUNK_OVERLAP = 120;

function cleanPageText(rawText, title) {
  let text = String(rawText || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  // Strip repeating Amity University Online footer/header boilerplate
  text = text.replace(/\bAmity\s+University\s+Online\b/gi, ' ');
  text = text.replace(/\bNotes\s+Amity\s+University\s+Online\b/gi, ' ');

  // Strip "<Course Title> <pageNumber> Notes" or "<pageNumber> Notes" headers
  if (title) {
    const escapedTitle = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const titleHeaderRegex = new RegExp(`${escapedTitle}\\s+\\d{1,3}\\s+Notes\\b`, 'gi');
    text = text.replace(titleHeaderRegex, ' ');
  }
  text = text.replace(/\b\d{1,3}\s+Notes\b/gi, ' ');
  text = text.replace(/\bNotes\s+\d{1,3}\b/gi, ' ');
  text = text.replace(/\bPage\s+\d{1,3}(?:\s+of\s+\d{1,3})?\b/gi, ' ');

  return text.replace(/\s+/g, ' ').trim();
}

function chunkPageText(text, pageNum, chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
  if (!text || text.length < 30) return [];
  if (text.length <= chunkSize) {
    return [{ p: pageNum, t: text }];
  }

  const chunks = [];
  let start = 0;
  const stepMin = Math.max(200, chunkSize - overlap);

  while (start < text.length) {
    let end = Math.min(text.length, start + chunkSize);

    // Snap end to nearest sentence or word boundary if not at end of text
    if (end < text.length) {
      const slice = text.slice(start, end);
      const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('; '));
      const lastSpace = slice.lastIndexOf(' ');
      if (lastPeriod > chunkSize * 0.55) {
        end = start + lastPeriod + 1;
      } else if (lastSpace > chunkSize * 0.6) {
        end = start + lastSpace;
      }
    }

    const piece = text.slice(start, end).trim();
    if (piece.length >= 25) {
      chunks.push({ p: pageNum, t: piece });
    }

    if (end >= text.length) break;
    const nextStart = Math.max(start + stepMin, end - overlap);
    // Align nextStart to next word boundary
    const nextSpace = text.indexOf(' ', nextStart);
    start = nextSpace !== -1 && nextSpace < end ? nextSpace + 1 : nextStart;
  }

  return chunks;
}

async function processPdf(filePath, fileName) {
  const codeMatch = fileName.match(/\(([A-Za-z]{2,6}\d{2,4})\)/);
  const code = codeMatch ? codeMatch[1].toUpperCase() : fileName.replace(/\.pdf$/i, '').toUpperCase();
  const slug = code.toLowerCase();
  const title = fileName.replace(/\s*\([^)]+\).*$/i, '').trim();

  const data = new Uint8Array(fs.readFileSync(filePath));
  const loadingTask = pdfjsLib.getDocument({ data, verbosity: 0 });
  const doc = await loadingTask.promise;

  const chunks = [];
  let totalChars = 0;

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const textContent = await page.getTextContent();
    const raw = textContent.items.map((item) => item.str || '').join(' ');
    const cleaned = cleanPageText(raw, title);
    if (!cleaned) continue;
    totalChars += cleaned.length;
    const pageChunks = chunkPageText(cleaned, p);
    for (const c of pageChunks) {
      chunks.push(c);
    }
  }

  const outPayload = {
    code,
    title,
    sourceFile: fileName,
    pageCount: doc.numPages,
    charCount: totalChars,
    chunkCount: chunks.length,
    chunks,
  };

  const outPath = path.join(OUT_DIR, `${slug}.json`);
  fs.writeFileSync(outPath, JSON.stringify(outPayload), 'utf8');

  return {
    code,
    title,
    file: `${slug}.json`,
    sourceFile: fileName,
    pageCount: doc.numPages,
    charCount: totalChars,
    chunkCount: chunks.length,
  };
}

async function main() {
  if (!fs.existsSync(BOOKS_DIR)) {
    console.error(`Books directory not found: ${BOOKS_DIR}`);
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const pdfFiles = fs.readdirSync(BOOKS_DIR)
    .filter((f) => f.toLowerCase().endsWith('.pdf'))
    .sort();

  if (pdfFiles.length === 0) {
    console.error(`No PDF files found in ${BOOKS_DIR}`);
    process.exit(1);
  }

  const books = [];
  for (const fileName of pdfFiles) {
    const filePath = path.join(BOOKS_DIR, fileName);
    const meta = await processPdf(filePath, fileName);
    books.push(meta);
    console.log(`[books] Indexed ${meta.code} (${meta.title}): ${meta.pageCount} pages, ${meta.chunkCount} chunks, ${meta.charCount} chars -> ${meta.file}`);
  }

  const indexPayload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    books,
  };
  fs.writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify(indexPayload, null, 2), 'utf8');
  console.log(`[books] Wrote index.json with ${books.length} textbooks.`);
}

main().catch((err) => {
  console.error('[books] Fatal error:', err);
  process.exit(1);
});
