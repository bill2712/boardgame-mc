// The tutorial runs a room on this phone only: a pretend network and computer players.

import { tx } from '../util.js';
import { botAnswer, botTurns, remember } from './bots.js';
import { actionable } from './runtime.js';

export const BOT_NAMES = [tx('阿星', 'Alex'), tx('小晴', 'Sam'), tx('阿樂', 'Jo'), tx('Kiki', 'Kiki'), tx('小雲', 'Robin'), tx('阿謙', 'Max'), tx('小麥', 'Charlie')];

/** Stands in for the network: every "phone" is a computer player in this page. */
export class DemoNet {
  constructor(onMessage, pace) { this.onMessage = onMessage; this.pace = pace; this.bots = new Map(); }
  async open() {}
  isOnline() { return true; }
  send(pid, msg) { if (msg.t === 'view') this.bots.get(pid)?.see(msg.v); return true; }
  drop() {}
  close() { for (const b of this.bots.values()) b.stop(); }
}

export class Bot {
  constructor(pid, net) { this.pid = pid; this.net = net; this.key = null; this.timer = null; }
  stop() { clearTimeout(this.timer); this.key = null; }
  see(v) {
    this.mem = remember(this.mem, v);
    const p = v.stage === 'play' ? v.priv?.panel : null;
    const key = actionable(p) ? JSON.stringify([p.id, p.kind, p.title, p.text, p.round, p.last]) : null;
    if (key === this.key) return;
    this.stop();
    this.key = key;
    if (!key) return;
    this.view = v;
    this.timer = setTimeout(() => this.answer(p, key, 0), (1200 + Math.random() * 2600) * this.net.pace);
  }
  answer(p, key, i) {
    if (this.key !== key) return;
    const data = botAnswer(p, i, this.view, this.mem);
    if (data) this.net.onMessage(this.pid, { t: 'act', a: p.id, data });
    if (i + 1 < botTurns(p)) { this.timer = setTimeout(() => this.answer(p, key, i + 1), 350 * this.net.pace); return; }
    // Still the same question a while later (the answer did not fit): try another one.
    this.timer = setTimeout(() => this.answer(p, key, 0), 5000 * this.net.pace);
  }
}
