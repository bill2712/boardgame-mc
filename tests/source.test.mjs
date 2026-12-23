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
  const CANTONESE = /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞]|而家|邊個|估中|估詞|估完|幾多|未有自訂|鬥快|粒骰|太細|最細|識穿/;
  for (const f of files) {
    if (f.endsWith('t2s-map.js')) continue;
    // Only the Chinese half of tx(zh, en) pairs and plain Chinese strings matter; English never matches.
    const m = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').match(CANTONESE);
    assert.equal(m, null, `${f}: "${m?.[0]}"`);
  }
});

test('the Simplified Chinese map knows every Chinese character the app uses', () => {
  const known = new Set(readFileSync('tests/t2s-chars.txt', 'utf8'));
  const missing = new Set();
  for (const f of files) {
    if (f.endsWith('t2s-map.js')) continue;
    for (const ch of readFileSync(f, 'utf8')) if (/[\u3400-\u9fff]/.test(ch) && !known.has(ch)) missing.add(ch);
  }
  assert.equal([...missing].join(''), '', 'run: npm i --no-save opencc-js && node scripts/gen-t2s.mjs');
});

test('players are never "he" or "she"', () => {
  // 他／她 for a player assumes a gender: use 對方, the role name or rephrase. Allowed: 其他, 他們, 他人,
  // the guitar (結他／吉他) and the two named legends Mordred and Oberon, whose card text says 他.
  const GENDERED = /(?<![其結吉])他(?![們人])|她/;
  for (const f of files) {
    if (f.endsWith('t2s-map.js')) continue;
    const text = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/梅林看不到他|也不認識他/g, '');
    const m = text.match(GENDERED);
    assert.equal(m, null, `${f}: "${text.slice(Math.max(0, m?.index - 12), m?.index + 6)}"`);
  }
});

test('service worker caches every script', () => {
  const sw = readFileSync('sw.js', 'utf8');
  for (const f of files) if (f !== 'sw.js') assert.ok(sw.includes(`'${f}'`), `${f} missing from sw.js`);
});

test('deception deals 4 means and 4 clues to everyone at the maximum player count', async () => {
  const { MEANS, CLUES, deception } = await import('../js/room/games/deception.js');
  const need = (deception.max - 1) * 4; // the Forensic Scientist gets no cards
  assert.ok(MEANS.length >= need, `MEANS ${MEANS.length} < ${need}`);
  assert.ok(CLUES.length >= need, `CLUES ${CLUES.length} < ${need}`);
  assert.equal(new Set(MEANS.map((m) => m[0])).size, MEANS.length, 'duplicate means');
});

test('every button the text tells you to tap really exists', () => {
  // 按「X」 must name a real label, or players hunt for a button that is not there.
  const TAP = /按(?:一下)?「([^」]+)」/g;
  const src = files.map((f) => readFileSync(f, 'utf8')).join('\n');
  const labels = src.replace(TAP, '');
  const missing = new Set();
  for (const [, name] of src.matchAll(TAP)) {
    for (const part of name.replace('（你的名字）', ' {n}').split(' › ')) {
      const text = part.replace(/^[^\p{L}\p{N}]+/u, ''); // the icon is often a separate piece: '🏁', '結算'
      if (!labels.includes(text)) missing.add(part);
    }
  }
  assert.deepEqual([...missing], []);
});
