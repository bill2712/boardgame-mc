// One-phone (pass-and-play) mode in a real browser: every game plays to the end with random
// taps, and Who's the Undercover's tie-break works as a person would use it.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage, strayText, lowContrast } from './lib.mjs';
import { GAMES } from '../../js/games/index.js';

const ONLY = process.env.E2E_GAMES?.split(',');
// Codenames and Charades need a person who reads the board or acts the word: random taps
// go round in circles there. Their scripts are covered by tests/games.test.mjs.
const SKIP = ['codenames', 'charades'];
const games = GAMES.filter((g) => !g.roomOnly && !SKIP.includes(g.id) && (!ONLY || ONLY.includes(g.id)));

/** Tap around the stage until the end panel shows. `onStage` may handle a stage first (return true). */
async function playToEnd(p, { onStage = async () => false, limit = 200000 } = {}) {
  const t0 = Date.now();
  let idle = 0;
  let k = 0;
  const stray = new Set(); // "null", "undefined" … printed by mistake
  const hard = new Map(); // text that is hard to read on the boards and panels, by text
  while (!(await p.$('.stage .panel.end'))) {
    assert.ok(Date.now() - t0 < limit, `not finished: ${(await p.evaluate(() => document.querySelector('.caption')?.textContent || '')).slice(0, 80)}`);
    await p.waitForTimeout(100);
    if (k++ % 5 === 0) {
      for (const x of await strayText(p).catch(() => [])) stray.add(x);
      // The top bar is left out: its icons switch colour a moment before the sky fades between day and night.
      for (const x of await lowContrast(p).catch(() => [])) if (!x.where.includes('play-top')) hard.set(`${x.text} ${x.where}`, x);
    }
    try {
      if (await onStage()) { idle = 0; continue; }
      const stage = await p.$('.stage');
      const cells = await stage.$$('.cell:not([disabled])');
      const btns = await stage.$$('button:not([disabled]):not(.cell)');
      if (await onStage()) { idle = 0; continue; } // the stage may have changed while we looked
      if (await stage.$('.panel.end')) break; // never tap "Play again"
      if (cells.length) {
        await cells[Math.floor(Math.random() * cells.length)].click({ timeout: 1000 });
        await p.waitForTimeout(50);
        const ok = await stage.$('.btn.primary:not([disabled])');
        if (ok) await ok.click({ timeout: 1000 });
        idle = 0;
        continue;
      }
      if (btns.length) {
        // Mostly the main button; with none, mostly the last one ("Done" under a timer, not "+30 s").
        const main = (await stage.$('button.primary:not([disabled])')) || btns.at(-1);
        await (Math.random() < 0.7 ? main : btns[Math.floor(Math.random() * btns.length)]).click({ timeout: 1000 });
        idle = 0;
        continue;
      }
    } catch (e) {
      if (e?.name === 'AssertionError') throw e; // a real failure, not the page re-rendering under us
    }
    if (++idle > 10) { idle = 0; await p.click('.controls .ctl:nth-child(3)').catch(() => {}); } // skip a wait
  }
  for (const x of await strayText(p)) stray.add(x);
  assert.deepEqual([...stray], [], 'no stray null/undefined text');
  await p.waitForTimeout(400); // the end panel slides in
  for (const x of await lowContrast(p)) hard.set(`${x.text} ${x.where}`, x);
  assert.deepEqual([...hard.values()], [], 'all text is readable');
}

async function start(p, url, n) {
  await p.goto(url);
  await p.waitForSelector('.sticky-start .btn');
  for (let k = 0; k < 30; k++) {
    const cur = parseInt(await p.evaluate(() => document.querySelector('.players-sec .step-val')?.textContent || ''), 10); // "6 人"
    if (!Number.isFinite(cur) || cur === n) break;
    await p.click(cur < n ? '.players-sec .step-btn:last-child' : '.players-sec .step-btn:first-child');
  }
  await p.click('.sticky-start .btn');
}

describe('one phone', { concurrency: 4 }, () => {
  let servers;
  let browser;
  before(async () => { servers = await startServers({ speed: 10 }); browser = await launch(); });
  after(async () => { await browser?.close(); await servers?.close(); });

  for (const game of games) {
    it(`${game.id}: plays to the end with no errors`, { timeout: 240000 }, async () => {
      const errors = [];
      const p = await newPage(browser, errors);
      try {
        const n = Math.min(game.players.max, Math.max(game.players.min, Number(process.env.E2E_PLAYERS) || 0)); // E2E_PLAYERS=10: a full table
        await start(p, servers.url(`#/game/${game.id}`), n);
        await playToEnd(p);
        assert.deepEqual(errors, []);
      } finally {
        await p.context().close();
      }
    });
  }

  it('undercover: a tie goes to a re-vote between the tied players, then a random draw', { timeout: 150000 }, async () => {
    const errors = [];
    const p = await newPage(browser, errors);
    try {
      await start(p, servers.url('#/game/undercover'), 5);
      let tied = false;
      let drawn = false;
      await playToEnd(p, {
        onStage: async () => {
          const title = await p.evaluate(() => document.querySelector('.stage .panel-title')?.textContent || '');
          if (!tied && title.includes('最高票的是')) {
            await p.click('.stage .btn-row .btn:has-text("平票")');
            return true;
          }
          if (!tied && title.includes('哪幾位平票')) {
            const confirm = '.stage .btn.primary';
            assert.ok(await p.$eval(confirm, (b) => b.disabled), 'needs two players first');
            const cells = await p.$$('.stage .cell:not([disabled])');
            await cells[0].click();
            assert.ok(await p.$eval(confirm, (b) => b.disabled), 'one is not a tie');
            await cells[1].click();
            await p.click(confirm);
            tied = true;
            return true;
          }
          if (tied && !drawn && title.includes('加賽最高票')) {
            assert.equal((await p.$$('.stage .cell:not([disabled])')).length, 2, 'only the tied players can be picked');
            await p.click('.stage .btn-row .btn');
            drawn = true;
            await p.waitForFunction(() => window.__said.some((s) => s.text.includes('隨機抽出')), null, { timeout: 10000 });
            return true;
          }
          return false;
        },
      });
      assert.ok(tied && drawn, 'went through the tie-break');
      assert.deepEqual(errors, []);
    } finally {
      await p.context().close();
    }
  });
});
