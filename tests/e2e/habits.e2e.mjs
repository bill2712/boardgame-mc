// Things people do on a real phone. Enter picks a character in a Chinese keyboard, and the keyboard covers half the screen;
// a thumb hits the back button.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage } from './lib.mjs';

describe('habits on a phone', { concurrency: 1 }, () => {
  let servers;
  let browser;
  before(async () => { servers = await startServers({ speed: 1 }); browser = await launch(); });
  after(async () => { await browser?.close(); await servers?.close(); });

  /** A room of three at the first question of a game where everybody writes. */
  async function open(errors, init, viaHome = false) {
    const pages = await Promise.all(['房主', '阿明', '小美'].map((name) => newPage(browser, errors, { name, viewport: { width: 375, height: 667 } })));
    if (init) for (const p of pages) await p.addInitScript(init);
    const [host, ...players] = pages;
    if (viaHome) for (const p of pages) await p.goto(servers.url('')); // so that there is a page to go back to
    await host.goto(servers.url('#/host/blanks'));
    await host.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''), null, { timeout: 30000 });
    const pin = (await host.textContent('.pin-big')).trim();
    await Promise.all(players.map((p) => p.goto(servers.url(`#/join/${pin}`))));
    await host.waitForFunction(() => document.querySelectorAll('.player-list .pl:not(.off)').length === 3, null, { timeout: 30000 });
    await host.click('.sticky-start .btn.primary');
    await Promise.all(pages.map((p) => p.waitForSelector('.my-turn .text-input', { timeout: 30000 })));
    return pages;
  }

  it('Enter that picks a Chinese character does not send the answer', { timeout: 90000 }, async () => {
    const errors = [];
    const [, p] = await open(errors);
    await p.fill('.my-turn .text-input', '菠蘿');
    await p.$eval('.my-turn .text-input', (el) => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true })); // Safari
    });
    await p.waitForTimeout(600);
    assert.equal(await p.inputValue('.my-turn .text-input'), '菠蘿');
    assert.ok(await p.isEnabled('.my-turn .text-input'), 'still writing');
    await p.fill('.my-turn .text-input', '菠蘿油');
    await p.press('.my-turn .text-input', 'Enter');
    await p.waitForSelector('.room-panel.done', { timeout: 10000 });
    assert.deepEqual(errors, []);
  });

  it('the field and its button stay above the keyboard', { timeout: 90000 }, async () => {
    const errors = [];
    // The keyboard lies on top of the page, as on an iPhone: the page keeps its height, only the visible part shrinks.
    const pages = await open(errors, () => {
      const vv = new EventTarget();
      Object.assign(vv, { height: window.innerHeight, width: window.innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 });
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    });
    const p = pages[1];
    await p.waitForTimeout(900);
    await p.evaluate(() => scrollTo(0, 0));
    await p.$eval('.my-turn .text-input', (el) => el.focus({ preventScroll: true }));
    await p.evaluate(() => { visualViewport.height = 340; visualViewport.dispatchEvent(new Event('resize')); });
    await p.waitForTimeout(1200);
    const at = await p.evaluate(() => {
      const y = (s) => document.querySelector(s).getBoundingClientRect();
      return { head: y('.play-top').bottom, field: y('.my-turn .text-input').top, button: y('.my-turn .btn.primary').bottom };
    });
    assert.ok(at.field >= at.head && at.button <= 340, JSON.stringify(at));
    await p.evaluate(() => { visualViewport.height = innerHeight; visualViewport.dispatchEvent(new Event('resize')); });
    await p.waitForTimeout(400);
    assert.equal(await p.evaluate(() => document.body.style.paddingBottom), '');
    assert.deepEqual(errors, []);
  });

  it('the back button does not leave the room; ✕ does', { timeout: 120000 }, async () => {
    const errors = [];
    const pages = await open(errors, null, true);
    const [host, p, q] = pages;
    const back = async (x) => { await x.evaluate(() => history.back()); await x.waitForTimeout(700); };
    const inRoom = (x) => x.evaluate(() => !!document.querySelector('.room-strip') && /^#\/(host|join)\//.test(location.hash));
    for (const x of [p, host, p]) { await back(x); assert.ok(await inRoom(x), 'still in the room'); }
    assert.match(await p.textContent('.toast'), /仍然在房間/);
    assert.equal(await q.$$eval('.room-strip .rs.off', (l) => l.length), 0, 'nobody dropped out');
    await p.click('.play-top .icon-btn');
    await p.waitForFunction(() => location.hash === '#/room' && !document.querySelector('.room-strip'), null, { timeout: 5000 });
    await host.click('.play-top .icon-btn');
    await q.waitForSelector('.panel a[href="#/room"]', { timeout: 15000 }); // the host closed the room
    await q.click('.panel a[href="#/room"]');
    await q.waitForFunction(() => location.hash === '#/room' && !!document.querySelector('.pin-input'), null, { timeout: 5000 });
    assert.deepEqual(errors, []);
  });
});
