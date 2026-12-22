// One evening in one room, in real pages over real connections: play, switch games without a new
// PIN, a dark phone, a host reload, a lost host; an old phone in the room; the problem report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage, playStep, skip, strayText } from './lib.mjs';

const NAMES = ['房主', '阿明', '小美', 'Ken', '阿玲', '阿強'];
const inLobby = (p) => p.waitForSelector('.player-list', { timeout: 30000 });
const title = (p) => p.textContent('.play-game');
const online = (p, n) => p.waitForFunction((k) => document.querySelectorAll('.player-list .pl:not(.off)').length >= k, n, { timeout: 90000 });

async function open(servers, browser, errors, game, names, prepare = async () => {}) {
  const pages = await Promise.all(names.map((name) => newPage(browser, errors, { name })));
  await Promise.all(pages.map((p, i) => prepare(p, i)));
  const [host, ...players] = pages;
  await host.goto(servers.url(`#/host/${game}`));
  await host.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''), null, { timeout: 30000 });
  const pin = (await host.textContent('.pin-big')).trim();
  for (const p of players) { await p.goto(servers.url(`#/join/${pin}`)); await inLobby(p); } // the first is the backup
  await online(host, names.length);
  return { host, players, pages, pin };
}

async function change(host, id) {
  await host.click('.switch-game');
  await host.click(`.pick-game [data-game="${id}"]`);
}

async function playToEnd(host, pages, ms = 150000) {
  const t0 = Date.now();
  while (!(await host.$('.room-end'))) {
    assert.ok(Date.now() - t0 < ms, 'the game reaches the end');
    const acted = await Promise.all(pages.map((p) => playStep(p)));
    if (!acted.some(Boolean)) { await host.waitForTimeout(250); if (Math.random() < 0.4) await skip(host); }
  }
}

test('one room, three games: every phone and the TV follow, through a reload and a lost host', { timeout: 400000 }, async () => {
  const servers = await startServers({ speed: 10 });
  const browser = await launch();
  const errors = [];
  try {
    const { host, players, pages, pin } = await open(servers, browser, errors, 'undercover', NAMES);
    const tv = await newPage(browser, errors, { name: 'TV', viewport: { width: 1280, height: 720 } });
    await tv.goto(servers.url(`#/tv/${pin}`));
    await tv.waitForSelector('.tv-lobby', { timeout: 30000 });

    await host.click('.sticky-start .btn.primary');
    await playToEnd(host, pages);

    // ----- from the end screen to another game, while one phone is away -----
    const away = players[3];
    await away.context().setOffline(true);
    await away.evaluate(() => { window.__left = true; });
    await change(host, 'cheese-thief');
    for (const p of [host, ...players.slice(0, 3), ...players.slice(4)]) {
      await p.waitForFunction(() => document.querySelector('.play-game')?.textContent.includes('芝士大盜') && document.querySelector('.player-list'), null, { timeout: 20000 });
      assert.equal(await p.evaluate(() => window.scrollY), 0, 'shows the top of the new lobby');
      assert.match(await p.textContent('.totals'), /1 局/, 'the leaderboard is still there');
    }
    await tv.waitForFunction(() => document.querySelector('.play-game')?.textContent.includes('芝士大盜') && document.querySelector('.tv-lobby'), null, { timeout: 20000 });
    assert.equal(new URL(host.url()).hash, '#/host/cheese-thief');
    assert.equal((await host.textContent('.pin-big')).trim(), pin, 'the same PIN');
    await away.context().setOffline(false);
    await away.waitForFunction(() => document.querySelector('.play-game')?.textContent.includes('芝士大盜'), null, { timeout: 60000 });
    for (const p of [...pages, tv]) assert.deepEqual(await strayText(p), []);

    // ----- the host reloads in the new game's lobby: same room, new game -----
    await online(host, NAMES.length);
    await host.reload();
    await inLobby(host);
    assert.match(await title(host), /芝士大盜/);
    await host.waitForFunction((x) => document.querySelector('.pin-big')?.textContent.trim() === x, pin, { timeout: 90000 });
    await online(host, NAMES.length);
    assert.match(await host.textContent('.totals'), /1 局/);

    // ----- the settings button jumps to the settings; a change reaches the players -----
    await host.click('.go-settings');
    const at = await host.evaluate(() => ({ top: document.querySelector('.settings-sec').getBoundingClientRect().top, head: document.querySelector('.play-top').getBoundingClientRect().bottom, vh: innerHeight }));
    assert.ok(at.top >= at.head && at.top < at.vh / 2, `the settings are in view: ${JSON.stringify(at)}`);
    assert.equal(await players[0].$('.go-settings'), null, 'only the host changes settings');
    const before = await players[0].textContent('.room-rules');
    await host.locator('.settings-sec .step-btn:not([disabled])').last().click();
    await players[0].waitForFunction((x) => document.querySelector('.room-rules')?.textContent !== x, before, { timeout: 10000 });

    // ----- play it, and switch back from the lobby -----
    await host.click('.sticky-start .btn.primary');
    await host.waitForSelector('.room-strip', { timeout: 30000 });
    for (let k = 0; k < 3; k++) for (const p of pages) await playStep(p);

    // ----- the host's phone dies in the second game: the backup carries on, then picks a third game -----
    await host.context().close();
    const backup = players[0];
    const others = players.slice(1);
    await backup.waitForSelector('.handoff-go', { timeout: 60000 });
    await backup.click('.handoff-go');
    await backup.waitForSelector('.resumed-panel', { timeout: 60000 });
    assert.equal(new URL(backup.url()).hash, '#/host/cheese-thief');
    await backup.click('.resumed-panel .btn.primary');
    for (const p of [...others, tv]) await p.waitForFunction((old) => !location.hash.endsWith(old), pin, { timeout: 60000 });
    await playToEnd(backup, players);
    assert.match(await backup.textContent('.totals'), /2 局/, 'both games on one leaderboard');
    await change(backup, 'undercover');
    for (const p of [backup, ...others]) await p.waitForFunction(() => document.querySelector('.play-game')?.textContent.includes('誰是臥底') && document.querySelector('.player-list'), null, { timeout: 30000 });
    await tv.waitForFunction(() => document.querySelector('.play-game')?.textContent.includes('誰是臥底'), null, { timeout: 30000 });
    await backup.click('.sticky-start .btn.primary');
    await Promise.all(others.map((p) => p.waitForSelector('.room-strip', { timeout: 30000 })));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});

test('an old phone is told to reload, and the host sees whose it is', { timeout: 120000 }, async () => {
  const servers = await startServers({ speed: 10 });
  const browser = await launch();
  const errors = [];
  try {
    let old = true;
    const { host, players } = await open(servers, browser, errors, 'undercover', ['房主', '阿明', '小美', 'Ken'], async (p, i) => {
      if (i !== 2) return;
      await p.route('**/js/version.js', async (route) => { // 小美's phone kept an old copy, until it reloads
        const res = await route.fetch();
        const body = await res.text();
        await route.fulfill({ response: res, body: old ? body.replace(/VERSION = \d+/, 'VERSION = 1') : body });
      });
    });
    await host.waitForSelector('.old-phones', { timeout: 15000 });
    assert.match(await host.textContent('.old-phones'), /小美/);
    assert.equal(await host.$$eval('.pl-tag.old', (l) => l.length), 1);
    const late = players[1];
    await late.waitForSelector('.version-box .btn', { timeout: 15000 });
    assert.equal(await players[0].$('.version-box'), null, 'the others are left alone');
    assert.equal(await players[0].$('.old-phones'), null);
    old = false;
    await late.click('.version-box .btn');
    await host.waitForFunction(() => !document.querySelector('.old-phones'), null, { timeout: 60000 });
    await inLobby(late);
    assert.equal(await late.$('.version-box'), null);
    assert.equal(await host.$$eval('.player-list .pl', (l) => l.length), 4, 'the same player, not a new one');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});

test('the offline copy never serves old files once the site has changed', { timeout: 60000 }, async () => {
  const servers = await startServers({ speed: 10 });
  const browser = await launch();
  const errors = [];
  try {
    const p = await newPage(browser, errors, { name: '阿明' });
    await p.goto(servers.url('#/'));
    await p.evaluate(async () => { await navigator.serviceWorker.register('./sw.js'); await navigator.serviceWorker.ready; });
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
    await p.reload();
    await p.waitForSelector('.game-grid');
    const got = await p.evaluate(async () => {
      const keys = await caches.keys();
      const c = await caches.open(keys[0]);
      return { keys, version: await (await c.match('js/version.js')).text(), page: !!(await c.match('./')) };
    });
    assert.equal(got.keys.length, 1);
    assert.match(got.version, /VERSION = \d+/);
    assert.ok(got.page);
    await p.context().setOffline(true); // no network: the copy opens the app
    await p.reload();
    await p.waitForSelector('.game-grid');
    assert.equal(await p.$('.update-bar'), null);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});

test('a new version on the site: a bar on the home page, a notice in a lobby, nothing over a game', { timeout: 90000 }, async () => {
  const servers = await startServers({ speed: 10 });
  const browser = await launch();
  const errors = [];
  try {
    const p = await newPage(browser, errors, { name: '房主' });
    // The page's own modules are the current ones; only the later look at the site finds a newer number.
    let first = true;
    await p.route('**/js/version.js', async (route) => {
      const res = await route.fetch();
      const body = await res.text();
      await route.fulfill({ response: res, body: first ? body : body.replace(/VERSION = \d+/, 'VERSION = 999') });
      first = false;
    });
    await p.goto(servers.url('#/'));
    await p.waitForSelector('.update-bar .btn', { timeout: 15000 });
    assert.ok(await p.isVisible('.update-bar'));
    await p.evaluate(() => { location.hash = '#/host/undercover'; });
    await p.waitForSelector('.version-box .btn', { timeout: 30000 });
    assert.equal(await p.isVisible('.update-bar'), false, 'one notice, not two');
    await p.evaluate(() => { location.hash = '#/demo/undercover'; });
    await p.waitForSelector('.demo-intro');
    assert.equal(await p.isVisible('.update-bar'), false);
    assert.equal(await p.$('.version-box'), null, 'not in the tutorial');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});

test('report a problem: one tap copies it, from the home page, a lobby and a running game', { timeout: 120000 }, async () => {
  const servers = await startServers({ speed: 10 });
  const browser = await launch();
  const errors = [];
  try {
    const { host, players, pin } = await open(servers, browser, errors, 'cheese-thief', ['房主大人', '阿明明', '小美美', 'Kenny', '阿玲玲']);
    for (const p of [host, players[0]]) await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const report = async (p) => {
      await p.bringToFront();
      await p.click('.report-link');
      await p.waitForFunction(() => document.querySelector('.report-state')?.textContent.includes('已複製'), null, { timeout: 10000 });
      const text = await p.evaluate(() => navigator.clipboard.readText());
      assert.equal(text, await p.inputValue('.report-text'));
      await p.click('.report-dialog .icon-btn');
      await p.waitForFunction(() => !document.querySelector('.report-dialog'));
      return text;
    };
    const lobby = await report(host);
    assert.match(lobby, /game: cheese-thief · lobby · host · online/);
    await host.click('.sticky-start .btn.primary');
    await players[0].waitForSelector('.room-strip', { timeout: 30000 });
    for (const p of [host, players[0]]) {
      const t = await report(p);
      assert.match(t, /· play ·/);
      for (const secret of [pin, '房主大人', '阿明明', '小美美', 'Kenny', '阿玲玲', '大盜', '貪睡鬼']) assert.ok(!t.includes(secret), `"${secret}" is not in the report`);
    }
    await host.evaluate(() => { setTimeout(() => { throw new Error('test-crash'); }, 0); });
    await host.waitForTimeout(200);
    assert.match(await report(host), /❌ error: test-crash/);
    assert.deepEqual(errors.filter((e) => !e.includes('test-crash')), []);

    const home = await newPage(browser, errors, { name: '阿明' });
    await home.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await home.goto(servers.url('#/'));
    assert.match(await report(home), /v\d+[\s\S]*browser: /);
  } finally {
    await browser.close();
    await servers.close();
  }
});
