// Saved setups: save "our 8-player Werewolf" on the one-phone setup page and in a room lobby,
// change things, then bring it back with one tap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { startServers, launch, newPage } from './lib.mjs';

const players = (p) => p.$eval('.players-sec .step-val', (e) => parseInt(e.textContent, 10));
async function setPlayers(p, n) {
  for (let k; (k = await players(p)) !== n;) await p.click(`.players-sec .step-btn[aria-label="${k < n ? '+' : '−'}"]`);
}

test('saved setups on the setup page and in the room lobby', { timeout: 120000 }, async () => {
  const servers = await startServers({});
  const browser = await launch();
  const errors = [];
  try {
    const p = await newPage(browser, errors);
    // ----- one phone -----
    await p.goto(servers.url('#/game/werewolf'));
    await p.waitForSelector('.presets-sec');
    await setPlayers(p, 8);
    p.promptText = '我們 8 人版本';
    await p.click('.preset-save');
    await p.waitForSelector('.preset-use');
    assert.match(await p.textContent('.preset-use'), /我們 8 人版本.*8 人/);
    await setPlayers(p, 6);
    await p.click('.preset-use');
    assert.equal(await players(p), 8, 'one tap brings it back');
    if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, 'presets-setup.png') });

    // Saved on this phone: still there after a reload; delete it.
    await p.reload();
    await p.waitForSelector('.preset-use');
    await p.click('.preset-del'); // the confirm is accepted
    await p.waitForFunction(() => !document.querySelector('.preset-use'));

    // ----- room lobby (host only) -----
    await p.goto(servers.url('#/host/werewolf'));
    await p.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''), null, { timeout: 30000 });
    await p.waitForSelector('.presets-sec');
    await p.evaluate(() => { window.nightSec = () => [...document.querySelectorAll('.row')].find((r) => /夜晚行動|Night action/.test(r.textContent))?.querySelector('.step-val')?.textContent; });
    const night = p.locator('.row', { hasText: /夜晚行動|Night action/ }).first();
    const sec = () => night.locator('.step-val').textContent();
    const before = await sec();
    await night.locator('.step-btn[aria-label="+"]').click();
    await p.waitForFunction((v) => nightSec() !== v, before, { timeout: 5000 });
    const changed = await sec();
    p.promptText = '慢慢玩';
    await p.click('.preset-save');
    await p.waitForSelector('.preset-use');
    await night.locator('.step-btn[aria-label="−"]').click();
    await p.waitForFunction((v) => nightSec() === v, before, { timeout: 5000 });
    await p.click('.preset-use');
    await p.waitForFunction((v) => nightSec() === v, changed, { timeout: 5000 });
    if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, 'presets-room.png'), fullPage: true });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'no sideways scroll');

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});

test('what is ticked on the game page is ticked in the room opened from it', { timeout: 120000 }, async () => {
  const servers = await startServers({});
  const browser = await launch();
  const errors = [];
  const inRoom = async (p) => {
    await p.click('.setup-room');
    await p.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''), null, { timeout: 30000 });
    return p.locator('.settings-sec .row', { hasText: '背鍋鼠' }).locator('.switch').getAttribute('aria-checked');
  };
  try {
    const p = await newPage(browser, errors);
    await p.goto(servers.url('#/game/cheese-thief'));
    const fall = p.locator('.role', { hasText: '背鍋鼠' });
    await fall.locator('.switch').click();
    await setPlayers(p, 10);
    assert.equal(await fall.locator('.switch').getAttribute('aria-checked'), 'true', 'still ticked for ten players');
    assert.equal(await inRoom(p), 'true', 'the Fall Mouse is in the room too');
    await p.waitForSelector('text=已套用你在遊戲頁選好的設定');

    // A fresh page where nothing was changed: the room starts with its own settings.
    const q = await newPage(browser, errors);
    await q.goto(servers.url('#/game/cheese-thief'));
    assert.equal(await inRoom(q), 'false');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await servers.close();
  }
});
