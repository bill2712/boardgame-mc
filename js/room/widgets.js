// Room screen widgets: shared boards (word grids, tracks, drawings, dials …) and the
// extra answer panels (text box, slider, form, reaction test, drawing, dice bids).

import { h, tx, isEnter } from '../util.js';
import { L } from '../i18n.js';
import { bidAbove, wordKey } from './games/common.js';

const T = (zh, en) => L(tx(zh, en));
const lines = (x) => [].concat(x ?? []).filter(Boolean);
const txt = (x) => (x == null ? '' : typeof x === 'string' ? x : L(x));

/**
 * After sending, the host replaces the panel when it accepts the answer. If the panel is still
 * here a few seconds later the answer was not taken: unlock it so the player can try again.
 */
function unlockIfIgnored(ctx, els, ms = 4000) {
  setTimeout(() => {
    if (!els[0]?.isConnected || !els[0].disabled) return;
    for (const el of els) el.disabled = false;
    ctx.kit?.toast(T('答案沒有被接受，請檢查後再試。', 'That answer was not accepted. Check it and try again.'));
  }, ms);
}
export const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
export const PEN = ['#222222', '#e74c3c', '#2980b9', '#27ae60', '#f39c12', '#8e44ad'];

// ---------- boards ----------
/** ctx: { players (view players), scores (seat → points), canvas (CanvasView) } */
export function renderBoard(b, ctx) {
  if (!b) return null;
  if (Array.isArray(b)) return h('div', { class: 'boards' }, b.map((x) => renderBoard(x, ctx)));
  const title = b.title ? h('div', { class: 'board-title' }, txt(b.title)) : null;
  const wrap = (...kids) => h('section', { class: `board board-${b.kind} ${b.tone ? `tone-${b.tone}` : ''}` }, title, ...kids);
  switch (b.kind) {
    case 'text':
      return wrap(
        b.emoji ? h('div', { class: 'bt-emoji' }, b.emoji) : null,
        h('div', { class: `bt-big ${b.small ? 'small' : ''}` }, txt(b.big)),
        ...lines(b.sub).map((x) => h('div', { class: 'bt-sub' }, txt(x))));
    case 'words':
      return wrap(h('div', { class: 'bw-grid', style: { '--cols': b.cols || 4 } }, b.items.map((it) => h('div', {
        class: `bw ${it.tone ? `tone-${it.tone}` : ''} ${it.mark ? 'mark' : ''} ${it.strike ? 'strike' : ''}`,
      }, h('span', {}, txt(it.label)), it.sub ? h('small', {}, txt(it.sub)) : null))));
    case 'tracks':
      return wrap(b.tracks.map((t) => h('div', { class: 'bk-track' },
        h('div', { class: 'bk-label' }, txt(t.label)),
        h('div', { class: 'bk-slots' }, t.slots.map((s) => h('span', { class: `bk-slot ${s.state ? `st-${s.state}` : ''} ${s.now ? 'now' : ''}` }, txt(s.text)))))),
      ...lines(b.sub).map((x) => h('div', { class: 'bt-sub' }, txt(x))));
    case 'list':
      return wrap(b.rows.length ? h('div', { class: 'bl-rows' }, b.rows.map((r) => h('div', { class: `bl-row ${r.tone ? `tone-${r.tone}` : ''}` },
        r.name ? h('b', {}, txt(r.name)) : null, h('span', {}, txt(r.text)), r.mark ? h('i', {}, txt(r.mark)) : null)))
        : h('div', { class: 'muted small' }, txt(b.empty) || '—'));
    case 'dice':
      return wrap(h('div', { class: 'bd-dice' }, b.dice.map((d) => h('span', { class: `die ${b.wild && d === 1 ? 'wild' : ''}` }, DIE[d]))),
        ...lines(b.sub).map((x) => h('div', { class: 'bt-sub' }, txt(x))));
    case 'dial':
      return wrap(renderDial(b, ctx.players?.find((p) => p.me)?.seat));
    case 'gifts': {
      const me = ctx.players?.find((p) => p.me)?.seat;
      return wrap(h('div', { class: 'gift-grid' }, b.items.map((it) => h('div', { class: `gift ${it.seat === me ? 'mine' : ''} ${it.moved ? 'moved' : ''} ${it.open ? 'opened' : ''}`, style: paper(it.n) },
        giftBox(it.n, { open: it.open }),
        h('b', { class: 'gift-who' }, it.who, it.lock ? ' 🔒' : '', '🛡️'.repeat(it.shields || 0)),
        it.what ? h('span', { class: 'gift-what' }, it.what) : null,
        it.hint ? h('span', { class: 'gift-hint' }, quoted(it.hint)) : null,
        it.by ? h('span', { class: 'gift-by' }, '💌 ', it.by) : null))));
    }
    case 'gift-one':
      return wrap(giftBox(b.n, { open: b.open, big: true }),
        b.what ? h('div', { class: 'bt-big' }, b.what) : null, b.hint ? h('div', { class: 'bt-sub' }, quoted(b.hint)) : null);
    case 'swap':
      return wrap(h('div', { class: 'swap-row' }, [b.a, b.b].map((x, i) => [i ? h('span', { class: 'swap-mark', 'aria-hidden': 'true' }, '🔁') : null, h('div', { class: `swap-side s${i}`, style: paper(x.n) }, h('b', {}, x.who), giftBox(x.n))])));
    case 'act':
      return h('section', { class: 'board board-act', style: { '--c1': b.c[0], '--c2': b.c[1], '--c3': b.c[2] } },
        h('div', { class: `bt-emoji ${b.spin ? 'spin' : ''}` }, b.emoji), h('div', { class: 'bt-big' }, txt(b.big)), b.sub ? h('div', { class: 'bt-sub' }, txt(b.sub)) : null);
    case 'award':
      return h('section', { class: 'board board-act award-act', style: { '--c1': b.c[0], '--c2': b.c[1], '--c3': b.c[2] } },
        h('div', { class: 'bt-emoji' }, b.emoji), h('div', { class: 'act-title' }, txt(b.title)),
        h('div', { class: 'award-gifts' }, b.gifts.map((x) => h('div', {}, giftBox(x.n, { open: true, big: b.gifts.length < 3 }), x.what ? h('div', { class: 'bt-big' }, x.what) : null))),
        lines(b.sub).map((x) => h('div', { class: 'bt-sub' }, txt(x))));
    case 'canvas':
      return wrap(ctx.canvas.mount(b), b.word ? h('div', { class: 'bt-sub' }, txt(b.word)) : null);
    case 'scores': {
      const seats = ctx.players.filter((p) => p.seat);
      const sc = ctx.scores || {};
      const order = [...seats].sort((a, b2) => (b.low ? sc[a.seat] - sc[b2.seat] : sc[b2.seat] - sc[a.seat]));
      return wrap(h('div', { class: 'bl-rows ranks' }, order.map((p, i) => h('div', { class: `bl-row ${p.me ? 'tone-me' : ''}` },
        h('i', { class: 'rank' }, String(i + 1)), h('b', {}, p.name), h('span', { class: 'pts' }, String(sc[p.seat] ?? 0))))));
    }
    default:
      return null;
  }
}

// ---------- gifts ----------
/** Wrapping paper: two colours, a ribbon, a pattern (see .pp-… in style.css) and a bow. Twenty gifts, no two alike. */
const PAPER = [
  ['#ff2e63', '#ff9a00', '#ffe066', 'dots', '🎀'], ['#7c3aed', '#ff4fa3', '#99f6ff', 'stars', '⭐'], ['#0077ff', '#00d2a8', '#fff27a', 'stripes', '🦋'], ['#ff4fa3', '#ffb3d9', '#7c3aed', 'hearts', '💖'],
  ['#00a35c', '#a4e400', '#ff2e63', 'checks', '🍀'], ['#ff6a00', '#ffd000', '#0077ff', 'rays', '🌻'], ['#3730a3', '#00c2ff', '#ffd000', 'stars', '🌙'], ['#00b8a9', '#7cffcb', '#ff6a00', 'zigzag', '🐬'],
  ['#c2006b', '#ff6a00', '#c3fae8', 'stripes', '🌺'], ['#1d4ed8', '#c026d3', '#ffe066', 'dots', '🔮'], ['#ffb300', '#ff3d00', '#ffffff', 'checks', '🔥'], ['#a21caf', '#6366f1', '#a4e400', 'hearts', '🍇'],
  ['#e11d48', '#ffffff', '#16a34a', 'stripes', '🍭'], ['#0891b2', '#e0f7ff', '#ff4fa3', 'zigzag', '❄️'], ['#4d7c0f', '#ffe14d', '#c2006b', 'dots', '🍋'], ['#111827', '#7c3aed', '#ffd000', 'stars', '🌟'],
  ['#ff7eb6', '#7afcff', '#fff27a', 'rays', '🦄'], ['#92400e', '#ffb300', '#ffe8c7', 'checks', '🧸'], ['#dc2626', '#7f1d1d', '#ffd700', 'hearts', '🎄'], ['#ff2e63', '#00c2ff', '#ffe14d', 'zigzag', '🌈'],
];
const paperOf = (n) => PAPER[(n - 1) % PAPER.length];
/** The colours of gift n, to tint whatever it sits on. */
export const paper = (n) => { const [a, b, r] = paperOf(n); return { '--g1': a, '--g2': b, '--rb': r }; };
/** A wrapped present with its number; open: the lid is off. */
export function giftBox(n, { open = false, big = false } = {}) {
  const [, , , pattern, bow] = paperOf(n);
  return h('span', { class: `gift-box pp-${pattern} ${open ? 'open' : ''} ${big ? 'big' : ''}`, style: paper(n) },
    h('i', { class: 'gift-lid' }), h('i', { class: 'gift-body' }), h('i', { class: 'gift-bow' }, open ? '✨' : bow), h('b', {}, String(n)));
}
const quoted = (x) => T(`「${txt(x)}」`, `"${txt(x)}"`);

/**
 * The spectrum, and after the reveal everybody's guess: numbered markers on the bar and the names in a list
 * below. With ten players names on the bar itself would lie on top of each other.
 */
function renderDial(b, me) {
  const pct = (v) => `${Math.max(0, Math.min(100, v))}%`;
  const guesses = b.guesses || [];
  // Markers that would touch (26 px, as a share of the bar) go one row higher.
  const touch = 2600 / Math.max(260, window.innerWidth - 60);
  const rows = [];
  const row = new Map([...guesses].sort((x, y) => x.value - y.value).map((g) => {
    let r = rows.findIndex((last) => g.value - last >= touch);
    if (r < 0) r = rows.push(0) - 1;
    rows[r] = g.value;
    return [g, r];
  }));
  return h('div', { class: 'dial' },
    b.clue && !guesses.length ? h('div', { class: 'dial-clue' }, '“', txt(b.clue), '”') : null,
    h('div', { class: 'dial-bar', style: rows.length ? { marginTop: `${rows.length * 22 + 6}px` } : null },
      b.target != null ? h('div', { class: 'dial-zones' },
        h('span', { class: 'dial-zone z2', style: { left: `${b.target - 13}%`, width: '26%' } }),
        h('span', { class: 'dial-zone z3', style: { left: `${b.target - 8}%`, width: '16%' } }),
        h('span', { class: 'dial-zone z4', style: { left: `${b.target - 3}%`, width: '6%' } })) : null,
      guesses.map((g, i) => h('span', { class: `dial-pin ${g.seat === me ? 'me' : ''}`, style: { left: pct(g.value), top: `${-6 - row.get(g) * 22}px` }, title: g.name }, h('i', {}, String(i + 1))))),
    h('div', { class: 'dial-ends' }, h('span', {}, '⬅ ', txt(b.left)), h('span', {}, txt(b.right), ' ➡')),
    guesses.length ? h('div', { class: 'bl-rows ranks' }, guesses.map((g, i) => h('div', { class: `bl-row ${g.seat === me ? 'tone-me' : ''}` },
      h('i', { class: 'rank' }, String(i + 1)), h('b', {}, g.name), h('span', { class: 'pts' }, `+${g.pts}`)))) : null);
}

// ---------- the shared drawing ----------
/** One canvas per screen, reused across updates so pending strokes and pointer state survive. */
export class CanvasView {
  constructor() {
    this.el = h('canvas', { class: 'draw-canvas', width: 600, height: 600 });
    this.board = null;
    this.pending = [];
    this.live = null;
    this.panel = null;
    this.send = null;
    this.color = PEN[0];
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    this.el.addEventListener('pointerup', () => this.up());
    this.el.addEventListener('pointercancel', () => this.up());
    this.el.addEventListener('touchstart', (e) => { if (this.panel) e.preventDefault(); }, { passive: false });
  }

  mount(board) {
    if (this.board?.gen !== board.gen) this.pending = [];
    this.board = board;
    const n = board.strokes.length;
    this.pending = this.pending.filter((p) => p.expect > n);
    this.paint();
    return h('div', { class: `canvas-wrap ${this.panel ? 'can-draw' : ''}` }, this.el);
  }

  /** The current draw panel (or null when this phone may not draw). */
  setPanel(p, send) {
    this.panel = p && !p.locked ? p : null;
    this.send = send;
    this.el.parentElement?.classList.toggle('can-draw', !!this.panel);
  }

  point(e) {
    const r = this.el.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 1000)];
  }

  down(e) {
    if (!this.panel) return;
    e.preventDefault();
    try { this.el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    this.live = { c: this.color, w: 6, p: this.point(e) };
    this.paint();
  }

  move(e) {
    if (!this.live) return;
    const [x, y] = this.point(e);
    const p = this.live.p;
    // Fewer points when the whole table draws at once: the host keeps every stroke.
    if (Math.abs(p[p.length - 2] - x) + Math.abs(p[p.length - 1] - y) < (this.panel?.coarse ? 14 : 6)) return;
    p.push(x, y);
    // Long strokes go out in pieces, so the others see the drawing grow.
    if (p.length >= 80 && !this.panel.single) { this.flush(); this.live = { c: this.color, w: 6, p: [x, y] }; }
    this.paint();
  }

  up() {
    if (!this.live) return;
    this.flush();
    this.live = null;
    if (this.panel?.single) { this.panel.locked = true; this.panel = null; this.el.parentElement?.classList.remove('can-draw'); }
  }

  flush() {
    const s = this.live;
    if (!s || !this.send) return;
    if (s.p.length === 2) s.p.push(s.p[0] + 1, s.p[1] + 1); // a dot
    const n = this.board?.strokes.length || 0;
    this.pending.push({ ...s, expect: n + this.pending.length + 1 });
    this.send(this.panel.id, { stroke: { c: s.c, w: s.w, p: s.p.slice(0, 400) } });
  }

  paint() {
    const c = this.el.getContext?.('2d');
    if (!c) return;
    const k = this.el.width / 1000;
    c.fillStyle = '#fffdf7';
    c.fillRect(0, 0, this.el.width, this.el.height);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const s of [...(this.board?.strokes || []), ...this.pending, ...(this.live ? [this.live] : [])]) {
      c.strokeStyle = s.c;
      c.lineWidth = s.w * k * 1.6;
      c.beginPath();
      c.moveTo(s.p[0] * k, s.p[1] * k);
      for (let i = 2; i < s.p.length; i += 2) c.lineTo(s.p[i] * k, s.p[i + 1] * k);
      c.stroke();
    }
  }
}

// ---------- extra panels ----------
/** ctx: { send, hostNow, canvas, cls, head, text, kit } */
export function renderExtraPanel(p, ctx) {
  const { send, cls, head, text } = ctx;
  if (p.kind === 'input') {
    const input = h('input', {
      class: 'text-input', type: 'text', maxlength: p.max || 30, placeholder: p.placeholder ? L(p.placeholder) : '',
      inputmode: p.numeric ? 'numeric' : 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    });
    const btn = h('button', { class: 'btn big primary', onclick: () => go() }, L(p.button || tx('提交', 'Send')));
    const go = () => {
      const value = input.value.trim();
      if (!value) { input.focus(); return; }
      if (p.numeric && p.minValue != null && p.maxValue != null && !(Number(value) >= p.minValue && Number(value) <= p.maxValue)) {
        ctx.kit?.toast(T(`請輸入 ${p.minValue} 至 ${p.maxValue} 之間的數字。`, `Enter a number from ${p.minValue} to ${p.maxValue}.`));
        input.focus();
        return;
      }
      send(p.id, { value: p.numeric ? Number(value) : value });
      if (p.again) { input.value = ''; input.focus(); return; }
      input.disabled = true; btn.disabled = true;
      unlockIfIgnored(ctx, [input, btn]);
    };
    input.addEventListener('keydown', (e) => { if (isEnter(e)) go(); });
    if (p.numeric) input.addEventListener('input', () => { input.value = input.value.replace(/[^\d]/g, ''); });
    if (p.focus) setTimeout(() => input.focus(), 60);
    const skip = p.skip ? h('button', { class: 'btn', onclick: () => { input.disabled = true; btn.disabled = true; skip.disabled = true; send(p.id, { skip: true }); } }, L(p.skip)) : null;
    return h('div', { class: cls }, head(p.title), ...text(p.text), h('div', { class: 'input-row' }, input), h('div', { class: 'btn-col' }, btn, skip));
  }

  if (p.kind === 'slider') {
    const out = h('b', { class: 'slider-val' }, String(p.value ?? Math.round((p.min + p.max) / 2)));
    const range = h('input', { class: 'slider', type: 'range', min: p.min, max: p.max, step: p.step || 1, value: p.value ?? Math.round((p.min + p.max) / 2) });
    range.addEventListener('input', () => { out.textContent = range.value; });
    const btn = h('button', { class: 'btn big primary', onclick: () => { range.disabled = true; btn.disabled = true; send(p.id, { value: Number(range.value) }); } }, L(p.button || tx('確定', 'Lock in')));
    return h('div', { class: cls }, head(p.title), ...text(p.text),
      h('div', { class: 'slider-box' }, out, range, h('div', { class: 'dial-ends' }, h('span', {}, '⬅ ', p.left ? L(p.left) : String(p.min)), h('span', {}, p.right ? L(p.right) : String(p.max), ' ➡'))),
      btn);
  }

  if (p.kind === 'form') {
    const inputs = p.fields.map((f) => h('input', { class: 'text-input', type: 'text', maxlength: f.max || 60, placeholder: f.placeholder ? L(f.placeholder) : '', autocomplete: 'off' }));
    let choice = null;
    const choiceBtns = p.choice ? p.choice.options.map((o) => h('button', {
      class: 'btn small chip-btn', onclick: (e) => { choice = o.id; choiceBtns.forEach((b) => b.classList.remove('sel')); e.currentTarget.classList.add('sel'); },
    }, L(o.label))) : [];
    const btn = h('button', {
      class: 'btn big primary',
      onclick: () => {
        const values = inputs.map((i) => i.value.trim());
        const empty = values.findIndex((v) => !v);
        if (empty >= 0) { inputs[empty].focus(); return; }
        if (p.choice && !choice) { ctx.kit.toast(L(p.choice.label)); return; }
        const bad = p.forbid ? inputs.findIndex((i) => p.forbid.includes(wordKey(i.value))) : -1;
        if (bad >= 0) { ctx.kit.toast(L(p.forbidText || tx('不可以用這個詞。', 'You cannot use that word.'))); inputs[bad].focus(); return; }
        inputs.forEach((i) => { i.disabled = true; });
        btn.disabled = true;
        send(p.id, { values, choice });
        unlockIfIgnored(ctx, [...inputs, btn]);
      },
    }, L(p.button || tx('提交', 'Send')));
    return h('div', { class: cls }, head(p.title), ...text(p.text),
      p.fields.map((f, i) => h('label', { class: 'field' }, h('span', {}, L(f.label)), inputs[i])),
      p.choice ? [h('div', { class: 'panel-text' }, L(p.choice.label)), h('div', { class: 'btn-row' }, choiceBtns)] : null,
      btn);
  }

  if (p.kind === 'reaction') {
    const pad = h('button', { class: 'react-pad wait' }, T('等一等…', 'Wait…'));
    let goAt = null;
    let done = false;
    const go = () => { if (done) return; goAt = performance.now(); pad.className = 'react-pad go'; pad.textContent = T('按！', 'TAP!'); };
    if (p.goAt != null) {
      const ms = p.goAt - ctx.hostNow();
      if (ms <= 0) go(); else setTimeout(go, ms);
    }
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (done) return;
      done = true;
      const ms = goAt == null ? -1 : Math.round(performance.now() - goAt);
      pad.className = `react-pad ${ms < 0 ? 'early' : 'hit'}`;
      pad.textContent = ms < 0 ? T('太早了！', 'Too early!') : `${ms} ms`;
      send(p.id, { ms });
    });
    return h('div', { class: cls }, head(p.title), ...text(p.text), pad);
  }

  if (p.kind === 'draw') {
    ctx.canvas.setPanel(p, send);
    if (p.color) ctx.canvas.color = p.color;
    const sw = PEN.map((c) => h('button', {
      class: `swatch ${ctx.canvas.color === c ? 'sel' : ''}`, style: { background: c }, 'aria-label': c,
      onclick: (e) => { ctx.canvas.color = c; e.currentTarget.parentElement.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('sel', x === e.currentTarget)); },
    }));
    return h('div', { class: cls }, head(p.title), ...text(p.text),
      p.word ? h('div', { class: 'act-result' }, L(p.word)) : null,
      p.single ? null : h('div', { class: 'swatches' }, sw),
      h('div', { class: 'btn-row' },
        p.single ? null : h('button', { class: 'btn small', onclick: () => send(p.id, { undo: true }) }, '↶ ', T('復原', 'Undo')),
        p.single ? null : h('button', { class: 'btn small', onclick: () => { if (confirm(T('清除整幅畫？', 'Clear the whole drawing?'))) send(p.id, { clear: true }); } }, '🗑 ', T('清除', 'Clear')),
        p.done ? h('button', { class: 'btn small primary', onclick: (e) => { e.currentTarget.disabled = true; send(p.id, { done: true }); } }, L(p.done)) : null),
      p.buttons ? h('div', { class: 'btn-col' }, p.buttons.map((b) => h('button', { class: `btn big ${b.style || ''}`, onclick: () => send(p.id, { choice: b.id }) }, L(b.label)))) : null);
  }

  if (p.kind === 'bid') {
    let q = Math.max(p.minQ, p.last ? p.last.q : p.minQ);
    let f = p.last ? p.last.f : 2;
    const valid = () => bidAbove({ q, f }, p.last);
    const qEl = h('b', { class: 'bid-q' });
    const faces = [1, 2, 3, 4, 5, 6].map((x) => h('button', { class: 'die-btn', onclick: () => { f = x; paint(); } }, DIE[x]));
    const bidBtn = h('button', { class: 'btn big primary', onclick: () => { if (!valid()) return; lock(); send(p.id, { q, f }); } });
    const callBtn = p.canCall ? h('button', { class: 'btn big danger', onclick: () => { lock(); send(p.id, { call: true }); } }, '🫵 ', T('開！（不信）', 'Call! (Liar)')) : null;
    const lock = () => { bidBtn.disabled = true; if (callBtn) callBtn.disabled = true; faces.forEach((b) => { b.disabled = true; }); };
    const paint = () => {
      qEl.textContent = String(q);
      faces.forEach((b, i) => b.classList.toggle('sel', i + 1 === f));
      bidBtn.textContent = `${T('叫', 'Bid')} ${q} × ${DIE[f]}`;
      bidBtn.disabled = !valid();
    };
    paint();
    const step = (d) => h('button', { class: 'btn small', onclick: () => { q = Math.max(p.minQ, Math.min(p.maxQ, q + d)); paint(); } }, d > 0 ? '＋' : '－');
    return h('div', { class: cls }, head(p.title), ...text(p.text),
      h('div', { class: 'bid-row' }, step(-1), qEl, step(1), h('span', { class: 'muted' }, T('顆', 'dice'))),
      h('div', { class: 'die-row' }, faces),
      h('div', { class: 'btn-col' }, bidBtn, callBtn));
  }
  return null;
}
