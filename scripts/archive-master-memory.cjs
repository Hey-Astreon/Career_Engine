#!/usr/bin/env node
/* Zero-data-loss archiver for CAREER_ENGINE_MASTER_MEMORY_BACKUP.md (dry-run by default; pass --apply to write) */
'use strict';

const fs = require('fs');
const path = require('path');

const strideRoot = path.resolve(__dirname, '..');
const mainPath = path.join(strideRoot, 'CAREER_ENGINE_MASTER_MEMORY_BACKUP.md');
const archiveDir = path.join(strideRoot, 'docs', 'archive');
const archivePath = path.join(archiveDir, 'CAREER_ENGINE_HISTORY_ARCHIVE.md');
const apply = process.argv.includes('--apply');
const keepHeaderLines = 40;
const keepTailLines = 220;

if (!fs.existsSync(mainPath)) {
  console.error(`Not found: ${mainPath}`);
  process.exit(1);
}

const raw = fs.readFileSync(mainPath, 'utf8');
const lines = raw.split(/\r?\n/);

if (lines.length <= keepHeaderLines + keepTailLines + 50) {
  console.log(`SKIP: File already compact (${lines.length} lines).`);
  process.exit(0);
}

const splitEnd = lines.length - keepTailLines;
const header = lines.slice(0, keepHeaderLines);
const middle = lines.slice(keepHeaderLines, splitEnd);
const tail = lines.slice(splitEnd);

// Verify exact partition conservation before touching disk
if (header.length + middle.length + tail.length !== lines.length) {
  console.error('ABORT: Line conservation check failed!');
  process.exit(1);
}

console.log(`Total lines: ${lines.length}`);
console.log(`Keep header: ${header.length} | Archive middle: ${middle.length} | Keep tail: ${tail.length}`);

if (!apply) {
  console.log('DRY RUN: Re-run with --apply to write archive and compact main file.');
  process.exit(0);
}

fs.mkdirSync(archiveDir, { recursive: true });
const archiveContent = [
  '# CAREER_ENGINE / STRIDE — ARCHIVED PHASE HISTORY',
  '',
  `> Archived lines ${keepHeaderLines + 1}..${splitEnd} (${middle.length} lines) from \`CAREER_ENGINE_MASTER_MEMORY_BACKUP.md\` to prevent accidental full-file token bloat.`,
  '',
  ...middle,
  '',
].join('\n');

const pointerBlock = [
  '',
  '---',
  '',
  `> **Archived History:** Lines ${keepHeaderLines + 1}..${splitEnd} (${middle.length} lines) were moved verbatim to [\`docs/archive/CAREER_ENGINE_HISTORY_ARCHIVE.md\`](docs/archive/CAREER_ENGINE_HISTORY_ARCHIVE.md). Read that file only with targeted line ranges/searches when deep historical forensics are needed.`,
  '',
  '---',
  '',
];

fs.writeFileSync(archivePath, archiveContent, 'utf8');
fs.writeFileSync(mainPath, [...header, ...pointerBlock, ...tail].join('\n'), 'utf8');
console.log(`DONE: Wrote ${archivePath} (${middle.length} archived lines) and compacted ${mainPath} (${header.length + pointerBlock.length + tail.length} lines).`);
