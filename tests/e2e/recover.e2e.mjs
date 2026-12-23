// Things that go wrong on a real evening: a file or a server does not answer, the Wi-Fi blinks
// just as someone taps, people join while others are typing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServers, launch, newPage, sleep } from './lib.mjs';

let servers;
let browser;
before(async () => { servers = await startServers({ speed: 1 }); browser = await launch(); });
after(async () => { await browser?.close(); await servers?.close(); });

const started = (p, timeout) => p.waitForSelector('.demo-intro .btn.primary.start:not([disabled])', { timeout });

test('start-up: a fonts server that does not answer, or one file that fails once, does not stop the app', { timeout: 60000 }, async () => {
  const slow = await newPage(browser, [], {});
  await slow.route(/fonts\.googleapis/, () => {}); // never answers
  const flaky = await newPage(browser, [], {});
  let asked = 0;
  await flaky.route(/js\/fx\.js/, (r) => { asked++; return asked > 1 ? r.continue() : r.fulfill({ status: 503, body: '' }); });
  for (const p of [slow, flaky]) p.goto(servers.url('#/demo/insider')).catch(() => {});
  await Promise.all([started(slow, 15000), started(flaky, 15000)]);
  assert.ok(asked > 1, 'the failed file was fetched again');
});

test('start-up: a file that never comes shows a message with a reload button, not a blank page', { timeout: 60000 }, async () => {
  const p = await newPage(browser, [], {});
  await p.route(/js\/fx\.js/, (r) => r.fulfill({ status: 503, body: '' }));
  await p.goto(servers.url('#/join/1234')).catch(() => {});
  await p.waitForSelector('.boot-bar button', { timeout: 20000 });
});

test('offline copy: the app opens when the network stalls', { timeout: 60000 }, async () => {
  const p = await newPage(browser, [], {});
  await p.goto(servers.url(''));
  await p.evaluate(async () => { await navigator.serviceWorker.register('./sw.js'); await navigator.serviceWorker.ready; });
  await p.waitForFunction(() => navigator.serviceWorker.controller);
  await p.context().route(/127\.0\.0\.1/, (r) => (/sw\.js$/.test(r.request().url()) ? r.continue() : undefined));
  p.goto(servers.url('#/demo/insider', { z: 1 })).catch(() => {});
  await started(p, 15000);
});

test('room: typing, a new name, a signalling outage and a lost tap all survive', { timeout: 120000 }, async () => {
  const errors = [];
  const make = async (name) => {
    const p = await newPage(browser, errors, { name });
    await p.addInitScript(() => {
      window.__pcs = [];
      const R = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); window.__pcs.push(this); } };
    });
    return p;
  };
  const [host, a, b, c, late] = await Promise.all(['房主', '阿明', '小美', 'Ken', 'Late'].map(make));
  await host.goto(servers.url('#/host/undercover'));
  await host.waitForFunction(() => /^\d{4}$/.test(document.querySelector('.pin-big')?.textContent || ''));
  const pin = (await host.textContent('.pin-big')).trim();
  const join = async (p) => { await p.goto(servers.url(`#/join/${pin}`)); await p.waitForSelector('.player-list'); };
  await Promise.all([a, b, c].map(join));

  await a.fill('.words-sec .text-input', '半個詞');
  await join(late);
  await host.waitForFunction(() => document.querySelectorAll('.player-list .pl').length === 5);
  await a.waitForFunction(() => document.querySelectorAll('.player-list .pl').length === 5);
  assert.equal(await a.inputValue('.words-sec .text-input'), '半個詞', 'typing is kept when someone joins');

  // A new name is still there after the link was lost and made again.
  const names = () => host.$$eval('.player-list .pl', (l) => l.map((x) => x.textContent).join(' | '));
  c.promptText = '新名字';
  await c.click('.player-list .link-btn');
  await host.waitForFunction(() => document.querySelector('.player-list').textContent.includes('新名字'));
  const before = await c.evaluate(() => { for (const x of window.__pcs) x.close(); return window.__pcs.length; });
  await c.waitForFunction((n) => window.__pcs.length > n && window.__pcs.at(-1).connectionState === 'connected', before, { timeout: 45000 });
  await sleep(1500);
  assert.match(await names(), /新名字/);
  assert.doesNotMatch(await names(), /Ken/);

  // The signalling server goes away: phones already in the room keep playing as if nothing happened.
  const links = await a.evaluate(() => window.__pcs.length);
  await servers.stopPeer();
  await sleep(7000);
  assert.equal(await a.evaluate(() => window.__pcs.length), links, 'a healthy link is left alone');
  assert.equal(await host.evaluate(() => document.querySelectorAll('.pl.off').length), 0, 'nobody counts as offline');
  await servers.startPeer();
  await sleep(4000);

  // The link breaks at the very moment of the tap: the answer still arrives.
  await host.click('.sticky-start .btn.primary');
  await b.waitForSelector('.room-panel.my-turn .btn.primary');
  await b.evaluate(() => { for (const x of window.__pcs) x.close(); document.querySelector('.room-panel.my-turn .btn.primary').click(); });
  await b.waitForFunction(() => !document.querySelector('.room-panel.my-turn'), null, { timeout: 45000 });
  assert.deepEqual(errors, []);
});
