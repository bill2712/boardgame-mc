// Every game's tutorial in a real browser: one person plus computer players, all the way to the end screen.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage, playStep, skip, lowContrast, strayText } from './lib.mjs';
import { ROOM_GAMES } from '../../js/room/games/index.js';

const ONLY = process.env.E2E_GAMES?.split(',');
const ids = Object.keys(ROOM_GAMES).filter((id) => !ONLY || ONLY.includes(id));

describe('tutorials', { concurrency: 4 }, () => {
  let servers;
  let browser;
  before(async () => { servers = await startServers({ speed: 10 }); browser = await launch(); });
  after(async () => { await browser?.close(); await servers?.close(); });

  for (const id of ids) {
    it(`${id}: the tutorial plays to the end with no errors`, { timeout: 200000 }, async () => {
      const errors = [];
      const p = await newPage(browser, errors, { name: '測試' });
      try {
        await p.goto(servers.url(`#/demo/${id}`));
        await p.waitForSelector('.demo-intro .btn.primary.start:not([disabled])', { timeout: 20000 });
        await p.click('.demo-intro .btn.primary.start');
        const t0 = Date.now();
        let finished = false;
        let last = '';
        let still = 0;
        const hard = new Map(); // text that is hard to read, by text
        const stray = new Set(); // "null", "undefined" … printed by mistake
        let k = 0;
        let looked = false;
        while (!(await p.$('.room-end'))) {
          assert.ok(Date.now() - t0 < 170000, `${id} did not reach the end screen`);
          // Now and then, check that everything on screen is readable (cards at night included).
          if (k++ % 4 === 0) {
            let dim = await lowContrast(p).catch(() => []);
            if (dim.length) { // colours fade between night and day: judge them once they have settled
              await p.waitForTimeout(900);
              const now = await lowContrast(p).catch(() => []);
              dim = dim.filter((x) => now.some((y) => y.text === x.text && y.where === x.where));
            }
            for (const x of dim) hard.set(x.text, x);
            for (const x of await strayText(p).catch(() => [])) stray.add(x);
          }
          // Turn the card over the first time it is offered, and again later on (it can change).
          const card = (!looked || k % 7 === 0) && (await p.$('.hold-card'));
          if (card) {
            looked = true;
            await card.dispatchEvent('pointerdown').catch(() => {});
            await p.waitForTimeout(700);
            for (const x of await lowContrast(p).catch(() => [])) hard.set(x.text, x);
            await card.dispatchEvent('pointerup').catch(() => {});
          }
          const acted = await playStep(p);
          await p.waitForTimeout(acted ? 250 : 500);
          // Endless games run until the host taps "Finish".
          if (!finished && Date.now() - t0 > 25000) {
            const f = await p.$('.controls.five .ctl:nth-child(4):not([disabled])');
            if (f) { await f.click().catch(() => {}); finished = true; }
          }
          // Waiting on something only a person does in real life (talking, acting): skip ahead.
          const snap = await p.evaluate(() => document.body.innerText).catch(() => '');
          still = snap === last ? still + 1 : 0;
          last = snap;
          if (still >= 6) { still = 0; await skip(p); }
        }
        assert.ok(await p.$('.room-reveal, .room-end'), 'shows the result');
        assert.deepEqual(errors, []);
        assert.deepEqual([...hard.values()], [], 'all text is readable');
        assert.deepEqual([...stray], [], 'no stray null/undefined text');
      } finally {
        await p.context().close();
      }
    });
  }
});
