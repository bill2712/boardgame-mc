// A full table: ten phones, some small, with long and equal names. One phone too many, screens that
// drop out and a host phone that dies must not stop the game or push anything off the screen.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage, playStep, skip } from './lib.mjs';

const NAMES = ['房主大人', '阿明', '阿明', '亞歷山大亞歷山大亞歷山', 'WWWWWWWWWWWW', '歐陽小美', '😀開心果', 'Christopher', 'Ken 陳', '10', '遲到大王'];
const SIZES = [[390, 844], [375, 667], [320, 568], [360, 640], [430, 932]];

/** Things that stick out of the screen, and names that are cut off. */
const badLayout = (p) => p.evaluate(() => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`page ${document.documentElement.scrollWidth} wide on a ${innerWidth} screen`);
  for (const el of document.querySelectorAll('.small-name, .bl-row b, .act-result, .pl-name, .rs')) {
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    const cut = getComputedStyle(el).display !== 'inline' && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 3);
    if (cut || r.right > innerWidth + 1) out.push(`cut off: ${el.className || el.tagName} "${el.textContent.trim()}" on ${innerWidth}`);
  }
  // The title of the round (often a name) must stay clear of the PIN.
  const title = document.querySelector('.phase');
  const pin = document.querySelector('.play-right');
  if (title && pin) {
    const text = document.createRange();
    text.selectNodeContents(title);
    if (text.getBoundingClientRect().right > pin.getBoundingClientRect().left + 1) out.push(`title under the PIN: "${title.textContent}" on ${innerWidth}`);
  }
  // Players to pick from stand in the same order as in the strip at the top.
  const strip = [...document.querySelectorAll('.room-strip .rs:not(.round)')].map((x) => x.textContent.replace(/^[^\p{L}\p{N}😀]+/u, '').trim());
  const at = [...document.querySelectorAll('.grid.names .cell')].map((c) => strip.findIndex((x) => x.startsWith(c.textContent.trim())));
  if (at.some((x, i) => x >= 0 && i && at[i - 1] > x)) out.push(`picking order differs from the strip: ${at.join()}`);
  return out;
}).catch(() => []); // the page was drawing itself again

const seen = (host, n) => host.waitForFunction((k) => document.querySelectorAll('.player-list .pl:not(.off)').length === k, n, { timeout: 60000 });

async function openRoom(browser, servers, errors, game, n) {
  const pages = await Promise.all(NAMES.slice(0, n).map((name, i) => {
    const [width, height] = SIZES[i % SIZES.length];
    return newPage(browser, errors, { name, viewport: { width, height } });
  }));
  const [host, ...players] = pages;
  await host.goto(servers.url(`#/host/${game}`));
  await host.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''), null, { timeout: 30000 });
  const pin = (await host.textContent('.pin-big')).trim();
  await players[0].goto(servers.url(`#/join/${pin}`)); // the first to join is the backup
  await players[0].waitForSelector('.player-list', { timeout: 30000 });
  await Promise.all(players.slice(1).map((p) => p.goto(servers.url(`#/join/${pin}`)))); // the rest scan the code together
  await seen(host, n);
  return { host, players, pages };
}

async function playOn(host, live, limit = 150000) {
  const bad = new Set();
  const t0 = Date.now();
  let quiet = 0;
  while (!(await host.$('.room-end'))) {
    assert.ok(Date.now() - t0 < limit, `the game reaches the end: ${await host.textContent('.caption').catch(() => '')}`);
    const acted = (await Promise.all(live.map((p) => playStep(p)))).some(Boolean);
    for (const x of (await Promise.all(live.map(badLayout))).flat()) bad.add(x);
    quiet = acted ? 0 : quiet + 1;
    if (quiet > 15) { quiet = 0; await skip(host); }
    await host.waitForTimeout(150);
  }
  return [...bad];
}

describe('ten players', { concurrency: 1 }, () => {
  let servers;
  let browser;
  before(async () => { servers = await startServers({ speed: 10 }); browser = await launch(); });
  after(async () => { await browser?.close(); await servers?.close(); });

  it('avalon: the eleventh waits, two phones drop out, the host phone dies, the game still ends', { timeout: 280000 }, async () => {
    const errors = [];
    const { host, players, pages } = await openRoom(browser, servers, errors, 'avalon', 11);
    // One too many: the lobby says so and cannot start, until the host takes somebody out.
    assert.match(await host.textContent('.msg.error'), /最多 10 位玩家（現在 11 位）/);
    assert.ok(await host.$eval('.sticky-start .btn.primary', (b) => b.disabled));
    const late = players.pop();
    pages.pop();
    await host.locator('.player-list .pl', { hasText: '遲到大王' }).locator('button').first().click();
    await seen(host, 10);
    await late.context().close();
    await host.waitForSelector('.sticky-start .btn.primary:not([disabled])', { timeout: 10000 });
    assert.deepEqual((await Promise.all(pages.map(badLayout))).flat(), [], 'the lobby fits');

    await host.click('.sticky-start .btn.primary');
    for (let k = 0; k < 6; k++) { await Promise.all(pages.map((p) => playStep(p))); await host.waitForTimeout(200); }
    const dark = [players[4], players[7]];
    for (const p of dark) await p.context().setOffline(true);
    await host.context().close();

    const backup = players[0];
    await backup.waitForSelector('.handoff-go', { timeout: 60000 });
    await backup.click('.handoff-go');
    await backup.waitForSelector('.resumed-panel', { timeout: 60000 });
    for (const p of dark) await p.context().setOffline(false);
    await backup.click('.resumed-panel .btn.primary');

    const bad = await playOn(backup, players);
    assert.deepEqual(bad, [], 'nothing is cut off or off the screen');
    await backup.waitForSelector('.winner-line', { timeout: 10000 });
    assert.equal((await backup.$$('.room-reveal .rv-head')).length, 10, 'everyone is in the result');
    await Promise.all(players.map((p) => p.waitForSelector('.winner-line', { timeout: 30000 }))); // every phone found the new room
    assert.deepEqual(errors, []);
    await Promise.all(players.map((p) => p.context().close()));
  });

  it('cheese thief: every name can be read when voting, and the result comes into view', { timeout: 200000 }, async () => {
    const errors = [];
    const { host, players, pages } = await openRoom(browser, servers, errors, 'cheese-thief', 10);
    const tv = await newPage(browser, errors, { name: 'TV', viewport: { width: 1280, height: 720 } });
    await tv.goto(servers.url(`#/tv/${(await host.textContent('.pin-big')).trim()}`));
    await tv.waitForSelector('.tv-player', { timeout: 30000 });
    await host.click('.sticky-start .btn.primary');
    await host.waitForSelector('.room-strip', { timeout: 20000 });
    const bad = await playOn(host, pages);
    assert.deepEqual(bad, []);
    for (const p of [...players, tv]) { // nobody scrolls a TV, so it has to do it by itself
      const sel = p === tv ? '.winner-line' : '.outcome';
      await p.waitForSelector(sel, { timeout: 20000 });
      await p.waitForFunction((s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return r.top >= document.querySelector('.play-top').getBoundingClientRect().bottom - 2 && r.bottom <= innerHeight;
      }, sel, { timeout: 5000 }).catch(() => assert.fail('the result is hidden'));
    }
    assert.deepEqual(errors, []);
  });

  it('wavelength: long names fit the title, and after the reveal every guess has its name', { timeout: 120000 }, async () => {
    const errors = [];
    const { host, pages } = await openRoom(browser, servers, errors, 'wavelength', 10);
    await host.click('.sticky-start .btn.primary');
    const bad = new Set();
    let rounds = 0;
    const t0 = Date.now();
    while (rounds < 3) {
      assert.ok(Date.now() - t0 < 90000, `only ${rounds} reveals`);
      await Promise.all(pages.map((p) => playStep(p)));
      for (const x of (await Promise.all(pages.map(badLayout))).flat()) bad.add(x);
      const shown = await pages[2].$$eval('.dial .bl-row b', (l) => l.map((x) => x.textContent));
      if (shown.length) {
        rounds++;
        assert.equal(shown.length, await pages[2].$$eval('.dial-pin', (l) => l.length));
        assert.equal(new Set(shown).size, shown.length, 'one line per player');
        await pages[2].waitForSelector('.dial .bl-row', { state: 'detached', timeout: 20000 });
      }
      await host.waitForTimeout(80);
    }
    assert.deepEqual([...bad], []);
    assert.deepEqual(errors, []);
    await Promise.all(pages.map((p) => p.context().close()));
  });
});
