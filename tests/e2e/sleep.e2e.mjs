// Screens that go off during a game, in real pages over real connections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage, sleep, playStep } from './lib.mjs';

/** Stop every script on the page and let it run again later, which is what a phone does to a page when its screen goes off. */
async function freezer(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Debugger.enable');
  return {
    off: async () => {
      const paused = new Promise((r) => cdp.once('Debugger.paused', r));
      await cdp.send('Debugger.pause');
      await paused;
    },
    on: async () => { await cdp.send('Debugger.resume'); },
  };
}

async function openRoom(servers, browser, errors, game, names) {
  const pages = [];
  for (const n of names) pages.push(await newPage(browser, errors, { name: n }));
  const [host, ...players] = pages;
  await host.goto(servers.url(`#/host/${game}`));
  await host.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''), null, { timeout: 30000 });
  const pin = (await host.textContent('.pin-big')).trim();
  for (const p of players) { // one by one: the first is the backup host
    await p.goto(servers.url(`#/join/${pin}`));
    await p.waitForSelector('.player-list', { timeout: 30000 });
  }
  await host.waitForFunction((n) => document.querySelectorAll('.player-list .pl:not(.off)').length >= n, names.length, { timeout: 30000 });
  return { host, players, pages, pin };
}

/** Seconds on the big countdown, or null. */
const left = (p) => p.evaluate(() => {
  const t = document.querySelector('.cd-ring span')?.textContent;
  if (!t || document.querySelector('.cd-ring').closest('.hidden')) return null;
  const [m, s] = t.includes(':') ? t.split(':').map(Number) : [0, Number(t)];
  return m * 60 + s;
});

/** Everyone taps "Got it", then the first question's countdown is running on every phone. */
async function toVote(pages) {
  for (const p of pages) { await p.waitForSelector('.room-panel.my-turn', { timeout: 30000 }); await playStep(p); }
}

test('dark screens: the game waits for the host, a player comes back to an open question', { timeout: 180000 }, async () => {
  const servers = await startServers({ speed: 1 });
  const browser = await launch();
  const errors = [];
  try {
    const { host, players, pages } = await openRoom(servers, browser, errors, 'two-truths', ['房主', '阿明', '小美', 'Ken']);
    await host.click('.sticky-start .btn.primary');
    await host.waitForFunction(() => document.querySelector('.cd-ring span')?.textContent.includes(':'), null, { timeout: 30000 });

    // ----- the host's screen goes off for 20 s -----
    const viewer = players[2];
    const before = await left(viewer);
    const h = await freezer(host);
    await h.off();
    await sleep(20000);
    await viewer.waitForFunction(() => document.querySelector('.cd-label')?.textContent.includes('等主持'), null, { timeout: 15000 });
    await h.on();
    await viewer.waitForFunction(() => !document.querySelector('.cd-label')?.textContent.includes('等主持'), null, { timeout: 30000 });
    await sleep(1500);
    const after = await left(viewer);
    const onHost = await left(host);
    assert.ok(before - after < 16, `the 20 dark seconds were given back: ${before} → ${after}`);
    assert.ok(Math.abs(after - onHost) <= 2, `every phone shows the same time: ${after} / ${onHost}`);
    assert.match(await host.evaluate(() => document.body.textContent), /休眠了/);

    // ----- the player who has to answer goes dark for 25 s -----
    const asked = async () => { for (const p of players) if (await p.$('.room-panel.my-turn')) return p; return null; };
    const t9 = Date.now();
    let one = await asked();
    while (!one) { // the host writes first: answer, and the others are asked next
      assert.ok(Date.now() - t9 < 60000, 'a player is asked something');
      await playStep(host);
      await sleep(500);
      one = await asked();
    }
    await host.waitForFunction(() => document.querySelector('.cd-ring span')?.textContent && !document.querySelector('.cd-ring').closest('.hidden'), null, { timeout: 30000 });
    const t = await freezer(one);
    const t0 = await left(host);
    await t.off();
    await sleep(18000);
    const t1 = await left(host);
    assert.ok(t0 - t1 >= 16 && t0 - t1 <= 21, `the countdown kept its pace: ${t0} → ${t1}`);
    await t.on();
    await one.waitForFunction(() => !document.querySelector('.room-banner'), null, { timeout: 15000 });
    assert.ok(await one.$('.room-panel.my-turn'), 'the question is still open');
    await playStep(one);
    await one.waitForFunction(() => !document.querySelector('.room-panel.my-turn'), null, { timeout: 15000 }); // the answer was accepted
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});

test('the old host wakes up after a takeover and joins the new room on the same seat', { timeout: 180000 }, async () => {
  const servers = await startServers({ speed: 4 });
  const browser = await launch();
  const errors = [];
  try {
    const { host, players, pages, pin } = await openRoom(servers, browser, errors, 'undercover', ['房主', '阿明', '小美', 'Ken']);
    await host.click('.sticky-start .btn.primary');
    await toVote(pages);
    await sleep(1500); // the backup phone has a copy of this step
    const h = await freezer(host);
    await h.off();
    const backup = players[0];
    await backup.waitForSelector('.handoff-go', { timeout: 60000 });
    await backup.click('.handoff-go');
    await backup.waitForSelector('.resumed-panel', { timeout: 60000 });
    await backup.click('.resumed-panel .btn.primary');
    await h.on();
    await host.waitForFunction((old) => location.hash.startsWith('#/join/') && !location.hash.endsWith(old), pin, { timeout: 60000 });
    await host.waitForFunction(() => !document.querySelector('.room-banner') && document.querySelector('.room-play .icon-btn.small:not(.hidden)'), null, { timeout: 30000 });
    // One room, everybody in it.
    await backup.waitForFunction(() => !document.querySelector('.room-play .off'), null, { timeout: 60000 });
    const pins = await Promise.all([host, players[1], players[2]].map((p) => p.evaluate(() => location.hash)));
    assert.equal(new Set(pins).size, 1, `all in one room: ${pins}`);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});
