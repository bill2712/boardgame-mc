// Every page on a small phone (320px), light and dark, Chinese and English:
// nothing sticks out sideways, all text is readable, no stray "null" shows and nothing logs an error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage, lowContrast, strayText } from './lib.mjs';
import { ROOM_GAMES } from '../../js/room/games/index.js';
import { GAMES } from '../../js/games/index.js';

test('pages fit a 320px phone with no errors', { timeout: 600000 }, async () => {
  const servers = await startServers();
  const browser = await launch();
  const problems = [];
  try {
    const rooms = Object.keys(ROOM_GAMES);
    const routes = ['', '#/room', '#/stats', '#/tv', '#/tv/1234', '#/host', '#/join', '#/join/ABCD',
      ...rooms.map((i) => `#/demo/${i}`), ...GAMES.map((g) => `#/game/${g.id}`), ...rooms.map((i) => `#/host/${i}`)];
    for (const colorScheme of ['light', 'dark']) {
      for (const lang of ['zh', 'en']) {
        const errors = [];
        const p = await newPage(browser, errors, { viewport: { width: 320, height: 640 }, colorScheme });
        for (const r of routes) {
          await p.goto(servers.url(r, { lang }));
          await p.waitForTimeout(r.startsWith('#/host/') ? 700 : 200);
          const o = await p.evaluate(() => {
            const W = document.documentElement.clientWidth;
            const sw = document.documentElement.scrollWidth;
            const off = [];
            if (sw > W + 1) {
              for (const el of document.querySelectorAll('body *')) {
                const box = el.getBoundingClientRect();
                if (box.right > W + 1 && box.width > 0 && getComputedStyle(el).position !== 'fixed') off.push(`${el.className || el.tagName}:${Math.round(box.right)}`);
              }
            }
            return { sw, W, off: off.slice(0, 4) };
          });
          for (const x of await lowContrast(p)) problems.push(`${colorScheme} ${lang} ${r || 'home'}: hard to read "${x.text}" (${x.ratio}:1, ${x.where})`);
          for (const x of await strayText(p)) problems.push(`${colorScheme} ${lang} ${r || 'home'}: stray text "${x}"`);
          if (o.sw > o.W + 1) problems.push(`${colorScheme} ${lang} ${r || 'home'}: ${o.sw}px wide > ${o.W}px (${o.off.join(' | ')})`);
        }
        problems.push(...[...new Set(errors)].map((e) => `${colorScheme} ${lang}: ${e}`));
        await p.context().close();
      }
    }
  } finally {
    await browser.close();
    await servers.close();
  }
  assert.deepEqual(problems, []);
});
