// Whole-source checks that the per-game tests cannot see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'vendor') walk(p); } else if (f.endsWith('.js')) files.push(p);
  }
})('js');
files.push('sw.js');

test('every browser script parses (also the DOM-only ones the unit tests never import)', () => {
  for (const f of files) {
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { assert.fail(`${f}: ${e.stderr}`); }
  }
});

test('Chinese text is standard written Chinese', () => {
  const CANTONESE = /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞]|而家|邊個|估中|估詞|估完|幾多|未有自訂|鬥快|粒骰/;
  for (const f of files) {
    if (f.endsWith('t2s-map.js')) continue;
    // Only the Chinese half of tx(zh, en) pairs and plain Chinese strings matter; English never matches.
    const m = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').match(CANTONESE);
    assert.equal(m, null, `${f}: "${m?.[0]}"`);
  }
});

test('service worker caches every script', () => {
  const sw = readFileSync('sw.js', 'utf8');
  for (const f of files) if (f !== 'sw.js') assert.ok(sw.includes(`'${f}'`), `${f} missing from sw.js`);
});
