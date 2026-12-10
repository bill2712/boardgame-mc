// Shared helpers for the browser tests: a static file server for the app, a local PeerJS
// server (so phones can find each other without the internet), and pages with speech stubbed.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain',
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Start the app server and a PeerJS server. Returns { url(hash, query), close }. */
export async function startServers({ speed = 10, lang = 'zh' } = {}) {
  const web = http.createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join(ROOT, path.endsWith('/') ? `${path}index.html` : path);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const peer = spawn(process.execPath, [fileURLToPath(new URL('./peer-server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'inherit'] });
  const peerPort = await new Promise((resolve, reject) => {
    let out = '';
    peer.stdout.on('data', (d) => { out += d; const m = /PORT (\d+)/.exec(out); if (m) resolve(Number(m[1])); });
    peer.on('exit', (code) => reject(new Error(`peer server exited (${code})`)));
  });
  const webPort = web.address().port;
  return {
    url: (hash = '', q = {}) => {
      const params = new URLSearchParams({ peer: `127.0.0.1:${peerPort}`, speed: String(speed), lang, ...q });
      return `http://127.0.0.1:${webPort}/?${params}${hash}`;
    },
    close: async () => {
      peer.kill();
      web.closeAllConnections?.();
      await new Promise((r) => web.close(r));
    },
  };
}

export function launch() {
  return chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
}

// Browsers in CI have no voices: pretend each line takes a moment and remember what was said.
function stubSpeech() {
  window.__said = [];
  const s = window.speechSynthesis;
  if (!s) return;
  s.speak = (u) => {
    window.__said.push({ text: u.text, pitch: u.pitch, rate: u.rate });
    setTimeout(() => u.onstart?.(), 10);
    setTimeout(() => u.onend?.(), 80);
  };
  s.cancel = () => {};
}

/** A new phone (its own browser context). Page errors are collected into `errors`. */
export async function newPage(browser, errors, { name = null, viewport = { width: 390, height: 844 }, colorScheme, downloads = false } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme, acceptDownloads: downloads });
  await ctx.addInitScript(stubSpeech);
  if (name) await ctx.addInitScript((n) => { localStorage.setItem('bgmc-name', n); }, name);
  const p = await ctx.newPage();
  const tag = name || 'page';
  p.on('pageerror', (e) => errors.push(`[${tag}] ${e.message}`));
  p.on('console', (m) => {
    // Lost peer connections are expected when a phone closes; missing favicons are harmless.
    if (m.type() === 'error' && !/favicon|404|ERR_|peer|vibrate|WebSocket/i.test(m.text())) errors.push(`[${tag}] console: ${m.text()}`);
  });
  // Confirms are accepted; a prompt gets p.promptText (or its suggested answer).
  p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? p.promptText ?? d.defaultValue() : undefined));
  return p;
}

const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const WORDS = ['蘋果', '月亮', '火車', '貓'];

/**
 * Answer whatever this phone is asking right now, like a person tapping around.
 * Returns true if it did something.
 */
export async function playStep(p, { panelSel = '.room-panel.my-turn' } = {}) {
  try {
    const panel = await p.$(panelSel);
    if (!panel) return false;
    const react = await panel.$('.react-pad.go');
    if (react) { await react.dispatchEvent('pointerdown'); return true; }
    if (await panel.$('.die-row')) {
      const call = await panel.$('.btn.danger:not([disabled])');
      if (call && Math.random() < 0.4) { await call.click(); return true; }
      const bid = await panel.$('.btn.primary:not([disabled])');
      if (bid) { await bid.click(); return true; }
      const plus = (await panel.$$('.bid-row .btn'))[1];
      if (plus) await plus.click();
      return true;
    }
    const fields = await panel.$$('.field .text-input:not([disabled])');
    if (fields.length) {
      for (const f of fields) await f.fill(pickOne(WORDS));
      const chips = await panel.$$('.chip-btn');
      if (chips.length) await pickOne(chips).click();
      await panel.$eval('.btn.primary', (b) => b.click());
      return true;
    }
    const slider = await panel.$('.slider');
    if (slider) {
      await slider.evaluate((r) => { r.value = String(Math.floor(Math.random() * (+r.max - +r.min)) + +r.min); r.dispatchEvent(new Event('input')); });
      const go = await panel.$('.btn.primary:not([disabled])');
      if (go) await go.click();
      return true;
    }
    const inp = await panel.$('.input-row .text-input:not([disabled])');
    if (inp) {
      const numeric = (await inp.getAttribute('inputmode')) === 'numeric';
      await inp.fill(numeric ? String(1 + Math.floor(Math.random() * 9)) : pickOne(WORDS));
      await panel.$eval('.btn.primary', (b) => b.click());
      return true;
    }
    const canvas = await p.$('.draw-canvas');
    if (canvas && (await panel.$('.swatches'))) {
      const box = await canvas.boundingBox();
      if (box) {
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        await p.mouse.move(cx - 50, cy);
        await p.mouse.down();
        for (let k = 0; k <= 10; k++) await p.mouse.move(cx - 50 + k * 10, cy + Math.sin(k) * 30);
        await p.mouse.up();
      }
      const fin = await panel.$('.btn.small.primary:not([disabled])');
      if (fin) await fin.click();
      return true;
    }
    const cells = await panel.$$('.cell:not([disabled])');
    if (cells.length) {
      for (const c of cells.sort(() => Math.random() - 0.5)) {
        if (await panel.$('.btn.primary:not([disabled])')) break;
        if (!(await c.evaluate((e) => e.classList.contains('sel')))) await c.click().catch(() => {});
        await p.waitForTimeout(50);
      }
      const ok = await panel.$('.btn.primary:not([disabled])');
      if (ok) await ok.click().catch(() => {});
      return true;
    }
    const btns = await panel.$$('.btn-col .btn:not([disabled]), .btn.primary:not([disabled])');
    if (btns.length) { await pickOne(btns).click().catch(() => {}); return true; }
  } catch { /* the page re-rendered under us; try again next time */ }
  return false;
}

/** Host controls: [pause, repeat, skip, finish…] in the bottom bar. */
export const skip = (p) => p.click('.controls .ctl:nth-child(3)').catch(() => {});
