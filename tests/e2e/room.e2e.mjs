// A whole party night on real browsers over a local PeerJS server: the host and four phones
// play Who's the Undercover with the Hong Kong words, a TV shows the game and reads the
// narration, a phone drops out and is removed, the host reloads mid-game, then the result
// and awards pictures are shared, and every phone keeps its own record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServers, launch, newPage, playStep, skip } from './lib.mjs';
import { HK_PAIRS } from '../../js/games/words.js';

const isPng = (buf) => buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const pngSize = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

async function sharedPicture(page, buttonSel) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click(buttonSel)]);
  const chunks = [];
  for await (const c of await dl.createReadStream()) chunks.push(c);
  const buf = Buffer.concat(chunks);
  // E2E_SHOTS=dir keeps the pictures for a look.
  if (process.env.E2E_SHOTS) writeFileSync(join(process.env.E2E_SHOTS, dl.suggestedFilename()), buf);
  return { name: dl.suggestedFilename(), buf };
}

test('party night: TV, Hong Kong words, a phone drops out, host reload, result and awards pictures', { timeout: 420000 }, async () => {
  const servers = await startServers({ speed: 8 });
  const browser = await launch();
  const errors = [];
  try {
    const names = ['房主', '阿明', '小美', 'Ken', '阿玲'];
    const pages = [];
    for (const n of names) pages.push(await newPage(browser, errors, { name: n, downloads: true }));
    const [host, ...players] = pages;

    // ----- lobby -----
    await host.goto(servers.url('#/host/undercover'));
    await host.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''), null, { timeout: 30000 });
    const pin = (await host.textContent('.pin-big')).trim();
    await host.selectOption('select.select:has(option[value="hk"])', 'hk');
    await Promise.all(players.map((p) => p.goto(servers.url(`#/join/${pin}`))));
    const tv = await newPage(browser, errors, { name: 'TV', viewport: { width: 1280, height: 720 } });
    await tv.goto(servers.url(`#/tv/${pin}`));
    await host.waitForFunction((n) => document.querySelectorAll('.player-list .pl:not(.off)').length >= n, names.length, { timeout: 60000 });
    await tv.waitForSelector('.tv-lobby .qr img', { timeout: 20000 });
    assert.equal(await tv.$$eval('.tv-player', (x) => x.length), names.length, 'the TV lists every player');
    // The players see the theme the host picked (folded away until they open it).
    await players[0].click('.room-rules > summary');
    await players[0].waitForFunction(() => document.body.innerText.includes('香港主題'), null, { timeout: 10000 });

    // A player adds a pair to the room word pack.
    await players[0].fill('.words-sec input', '可樂/雪碧');
    await players[0].click('.words-sec .btn.primary');
    await host.waitForFunction(() => /房間詞庫（[1-9]\d* 個）/.test(document.querySelector('.words-sec h3')?.textContent || ''), null, { timeout: 10000 });
    // Use the built-in words only, so the pair comes from the Hong Kong list.
    await host.selectOption('select.select:has(option[value="builtin"])', 'builtin');

    // Narrate on the TV.
    await host.waitForSelector('.tv-card .msg.ok', { timeout: 10000 });
    await host.click('.tv-card .switch');
    await tv.click('.tv-sound');
    await host.click('.sticky-start .btn.primary');
    await tv.waitForSelector('.caption', { timeout: 20000 });
    await tv.waitForFunction(() => window.__said.length > 0, null, { timeout: 10000 });
    assert.equal(await tv.$('.room-panel.my-turn'), null, 'the TV never gets a phone panel');

    for (let k = 0; k < 6; k++) for (const p of pages) await playStep(p);

    // ----- a phone drops out; the host removes them -----
    const dropName = names[4];
    await players[3].context().close();
    await host.waitForFunction((n) => [...document.querySelectorAll('.rs.off')].some((x) => x.textContent.includes(n)), dropName, { timeout: 40000 });
    await host.click('.rs.tap.off');
    await host.waitForSelector('dialog[open]');
    await host.click('dialog[open] .btn.danger');
    await host.waitForFunction((n) => ![...document.querySelectorAll('.rs')].some((x) => x.textContent.includes(n)), dropName, { timeout: 10000 });
    const live = pages.slice(0, 4);

    // ----- the host reloads mid-game and carries on -----
    for (let k = 0; k < 3; k++) for (const p of live) await playStep(p);
    if (!(await host.$('.room-end'))) {
      await host.reload();
      await host.waitForSelector('.resumed-panel', { timeout: 90000 });
      await host.click('.resumed-panel .btn.primary');
    }

    const t0 = Date.now();
    while (!(await host.$('.room-end'))) {
      assert.ok(Date.now() - t0 < 240000, 'the game reaches the end');
      let acted = false;
      for (const p of live) acted = (await playStep(p)) || acted;
      if (!acted) { await host.waitForTimeout(500); if (Math.random() < 0.15) await skip(host); }
    }
    const winner = (await host.textContent('.winner-line')).trim();
    assert.match(winner, /平民勝利|臥底勝利/);

    // The pair came from the Hong Kong list.
    const mains = await host.$$eval('.room-reveal .reveal > div:nth-child(2)', (els) => els.map((e) => e.innerText.trim()));
    const hkWords = new Set(HK_PAIRS.flatMap(([zh]) => zh));
    const used = mains.map((t) => /(?:平民|臥底) · (.+)$/.exec(t)?.[1]).filter(Boolean);
    assert.ok(used.length && used.every((w) => hkWords.has(w)), `Hong Kong words, got ${used.join(', ')}`);

    // ----- share the result as a picture (no share sheet on desktop: it downloads) -----
    await players[0].waitForSelector('.room-reveal .share-img', { timeout: 20000 });
    const result = await sharedPicture(players[0], '.room-reveal .share-img');
    assert.ok(isPng(result.buf), 'a PNG');
    assert.equal(result.name, 'boardgame-mc-result.png');
    const size = pngSize(result.buf);
    assert.equal(size.w, 1080);
    assert.ok(size.h > 600, `tall enough for every player (${size.h}px)`);
    assert.equal(await tv.$('.share-img'), null, 'no share button on the TV');

    // ----- awards on the TV, then the awards picture -----
    await host.click('.awards-btn .btn');
    // (If everyone tied, e.g. the only undercover left, there are no awards yet: the card still shows.)
    await tv.waitForSelector('.awards', { timeout: 15000 });
    await host.waitForSelector('.awards .share-img');
    const awards = await sharedPicture(host, '.awards .share-img');
    assert.ok(isPng(awards.buf));
    assert.equal(awards.name, 'boardgame-mc-awards.png');

    // Play again (roles rotate).
    await host.click('.room-end .btn.primary');
    await host.waitForSelector('.toast', { timeout: 10000 });

    // ----- each phone kept its own record; the host kept the night -----
    await players[0].goto(servers.url('#/stats'));
    await players[0].waitForSelector('.play-row', { timeout: 10000 });
    assert.equal(await players[0].$$eval('.play-row', (x) => x.length), 1, 'one game, counted once');
    assert.match(await players[0].textContent('.play-row'), /誰是臥底/);
    await host.goto(servers.url('#/stats'));
    await host.waitForSelector('.night-row', { timeout: 10000 });
    assert.match(await host.textContent('.night-row'), /阿明|小美|Ken/);
    if (process.env.E2E_SHOTS) await host.screenshot({ path: join(process.env.E2E_SHOTS, 'stats.png'), fullPage: true });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});
