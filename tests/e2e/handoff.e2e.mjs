// The host's phone dies mid-game: the backup phone takes over on its own PIN, the other
// phones and the TV follow it there, and the game finishes. (party.test.mjs checks the cards.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage, playStep, skip } from './lib.mjs';

const pinOf = (p) => /#\/(?:join|tv)\/(\d{4})/.exec(p.url())?.[1];

test('host handoff: the backup phone takes over and the others follow', { timeout: 300000 }, async () => {
  const servers = await startServers({ speed: 8 });
  const browser = await launch();
  const errors = [];
  try {
    const names = ['房主', '阿明', '小美', 'Ken', '阿玲'];
    const pages = [];
    for (const n of names) pages.push(await newPage(browser, errors, { name: n }));
    const [host, ...players] = pages;

    await host.goto(servers.url('#/host/undercover'));
    await host.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''), null, { timeout: 30000 });
    const pin = (await host.textContent('.pin-big')).trim();
    // Join one by one, so the first player is the backup.
    for (const p of players) {
      await p.goto(servers.url(`#/join/${pin}`));
      await p.waitForSelector('.player-list', { timeout: 30000 });
    }
    const tv = await newPage(browser, errors, { name: 'TV', viewport: { width: 1280, height: 720 } });
    await tv.goto(servers.url(`#/tv/${pin}`));
    await host.waitForFunction((n) => document.querySelectorAll('.player-list .pl:not(.off)').length >= n, names.length, { timeout: 60000 });

    // Everyone is told who the backup is; the backup phone is told it is the backup.
    const backup = players[0];
    await backup.waitForFunction(() => document.querySelector('.handoff-note')?.textContent.includes('你是後備主持'), null, { timeout: 15000 });
    await players[1].waitForFunction(() => document.querySelector('.handoff-note')?.textContent.includes('阿明'), null, { timeout: 15000 });

    await host.click('.sticky-start .btn.primary');
    for (let k = 0; k < 4; k++) for (const p of pages) await playStep(p);

    // ----- the host's phone dies -----
    await host.context().close();
    const others = players.slice(1);
    await others[0].waitForSelector('.handoff-wait', { timeout: 60000 });
    await backup.waitForSelector('.handoff-go', { timeout: 60000 });
    await backup.click('.handoff-go'); // the confirm is accepted

    // The backup phone is now the host, on a new PIN, and the game waits for it.
    await backup.waitForSelector('.resumed-panel', { timeout: 60000 });
    await backup.waitForFunction(() => location.hash === '#/host/undercover');
    await backup.click('.resumed-panel .btn.primary');

    // The other phones and the TV move to the new PIN by themselves.
    for (const p of [...others, tv]) await p.waitForFunction((old) => !location.hash.endsWith(old), pin, { timeout: 60000 });
    const newPin = pinOf(others[0]);
    assert.match(newPin, /^\d{4}$/);
    assert.notEqual(newPin, pin);
    for (const p of [...others, tv]) assert.equal(pinOf(p), newPin, 'everyone is in the same new room');
    await others[0].waitForSelector('.toast', { timeout: 10000 }).catch(() => {});

    // Play on to the end; the old host is offline, so the new host skips them when stuck.
    const live = players;
    const t0 = Date.now();
    while (!(await backup.$('.room-end'))) {
      assert.ok(Date.now() - t0 < 200000, 'the game reaches the end');
      let acted = false;
      for (const p of live) acted = (await playStep(p)) || acted;
      if (!acted) { await backup.waitForTimeout(500); if (Math.random() < 0.3) await skip(backup); }
    }
    assert.match((await backup.textContent('.winner-line')).trim(), /平民勝利|臥底勝利/);
    await tv.waitForSelector('.room-end, .winner-line', { timeout: 20000 });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});
