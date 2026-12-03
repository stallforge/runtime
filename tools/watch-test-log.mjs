#!/usr/bin/env node
// Follows a node:test log file and prints timing between results.
// Usage: node tools/watch-test-log.mjs <logfile>
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve(process.argv[2] ?? '/tmp/test-pg-live.log');
const started = Date.now();
let last = started;
let passes = 0;
let fails = 0;
let skips = 0;
let offset = 0;
/** @type {string} */
let pending = '';

const fmt = (ms) => {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m${Math.round((ms % 60_000) / 1000)}s`;
};

const handleLine = (line) => {
  const now = Date.now();
  const gap = now - last;
  const total = now - started;
  if (/^✔/.test(line) || /^ok /.test(line) || (/^(# Subtest:|ℹ).*$/.test(line) === false && /^[✔✓]/.test(line))) {
    /* fallthrough */
  }
  if (line.startsWith('✔') || line.startsWith('✓')) {
    passes += 1;
    last = now;
    console.log(`[+${fmt(gap)} | total ${fmt(total)} | pass ${passes} fail ${fails} skip ${skips}] ${line}`);
    return;
  }
  if (line.startsWith('✖') || line.startsWith('✗') || line.startsWith('not ok ')) {
    fails += 1;
    last = now;
    console.log(`[+${fmt(gap)} | total ${fmt(total)} | pass ${passes} fail ${fails} skip ${skips}] ${line}`);
    return;
  }
  if (/\bskip(ped)?\b/i.test(line) && (line.startsWith('-') || line.includes('# SKIP') || line.includes('not run'))) {
    skips += 1;
    last = now;
    console.log(`[+${fmt(gap)} | total ${fmt(total)} | pass ${passes} fail ${fails} skip ${skips}] ${line}`);
    return;
  }
  if (
    line.startsWith('# Subtest:') ||
    line.startsWith('▶') ||
    line.startsWith('ℹ') ||
    line.startsWith('failing tests:') ||
    line.startsWith('Error') ||
    line.includes('duration_ms')
  ) {
    console.log(`[total ${fmt(total)}] ${line}`);
  }
};

console.log(`watching ${file}`);
const tick = () => {
  if (!fs.existsSync(file)) return;
  const stat = fs.statSync(file);
  if (stat.size < offset) offset = 0;
  if (stat.size === offset) {
    const idle = Date.now() - last;
    if (idle >= 30_000 && idle % 30_000 < 1100) {
      console.log(
        `[idle ${fmt(idle)} | total ${fmt(Date.now() - started)} | pass ${passes} fail ${fails} skip ${skips}] still waiting…`,
      );
    }
    return;
  }
  const fd = fs.openSync(file, 'r');
  try {
    const length = stat.size - offset;
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, offset);
    offset = stat.size;
    pending += buf.toString('utf8');
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.replace(/\r$/, '');
      if (trimmed) handleLine(trimmed);
    }
  } finally {
    fs.closeSync(fd);
  }
};

setInterval(tick, 1000);
tick();
