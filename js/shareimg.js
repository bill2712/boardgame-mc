// Result pictures: draw the end-of-game reveal or the awards on a canvas and send them to
// WhatsApp (or any app) with the share sheet. Without file sharing, the picture is downloaded.

const W = 1080;
const PAD = 64;
const FONT = '"PingFang HK", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif';
const PARTY = ['#ff4fa3', '#ff9f1c', '#ffe14d', '#06d6a0', '#4dd2ff', '#a78bfa', '#ff5d73', '#8be300'];
const TONE = { good: '#3b82f6', evil: '#ef4444', neutral: '#a78bfa', none: '#fbbf24' };

/** Split text into lines that fit `max` pixels. Works for Chinese (no spaces) and English. */
export function wrap(measure, text, max) {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    // English splits on spaces; Chinese can break between any two characters.
    const tokens = para.match(/[A-Za-z0-9'’.,!?:;()\-]+\s*|\s+|./gu) || [''];
    for (const tok of tokens) {
      if (measure(line + tok) <= max || !line) { line += tok; continue; }
      out.push(line.trimEnd());
      line = tok.trimStart();
    }
    out.push(line.trimEnd());
  }
  return out;
}

/**
 * card: { game, title, winner, team, rows: [{ name, main, sub, tone, dead }], foot }
 * Returns a canvas.
 */
export function drawCard(card) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = (size, weight = 400) => `${weight} ${size}px ${FONT}`;
  const inner = W - PAD * 2;
  const rowW = inner - 48;
  // Lay out first so we know how tall the picture is.
  ctx.font = font(64, 800);
  const winLines = wrap((s) => ctx.measureText(s).width, card.winner || '', inner);
  const rows = (card.rows || []).map((r) => {
    ctx.font = font(34, 500);
    const main = wrap((s) => ctx.measureText(s).width, r.main || '', rowW);
    ctx.font = font(28);
    const sub = r.sub ? wrap((s) => ctx.measureText(s).width, r.sub, rowW) : [];
    return { ...r, main, sub, h: 40 + 46 + main.length * 44 + sub.length * 38 + 12 };
  });
  let H = PAD + 44 + 70 + winLines.length * 80 + 30;
  for (const r of rows) H += r.h + 16;
  H += 90 + PAD;
  c.width = W;
  c.height = Math.ceil(H);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  const stops = card.party ? ['#c2185b', '#8e24aa', '#5f3dc4', '#1864ab', '#0b7285'] : ['#1e1b4b', '#0f172a'];
  stops.forEach((x, i) => bg.addColorStop(i / (stops.length - 1), x));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'top';
  if (card.party) { // scattered paper, the same every time
    for (let i = 0; i < H / 9; i++) {
      ctx.save();
      ctx.translate((i * 397) % W, (i * 211) % H);
      ctx.rotate(i);
      ctx.fillStyle = PARTY[i % PARTY.length];
      ctx.globalAlpha = 0.45;
      ctx.fillRect(-7, -4, 14, 8);
      ctx.restore();
    }
  }

  let y = PAD;
  ctx.fillStyle = card.party ? '#ffffff' : '#c4b5fd';
  ctx.font = font(34, 600);
  ctx.fillText(card.game || '', PAD, y);
  y += 56;
  ctx.fillStyle = '#e2e8f0';
  ctx.font = font(44, 700);
  ctx.fillText(card.title || '', PAD, y);
  y += 70;
  ctx.fillStyle = card.party ? '#ffe14d' : TONE[card.team] || TONE.none;
  ctx.font = font(64, 800);
  for (const l of winLines) { ctx.fillText(l, PAD, y); y += 80; }
  y += 30;

  for (const [i, r] of rows.entries()) {
    const tone = card.party ? PARTY[i % PARTY.length] : TONE[r.tone] || '#64748b';
    ctx.fillStyle = card.party ? 'rgba(18,16,54,0.86)' : 'rgba(255,255,255,0.07)';
    roundRect(ctx, PAD, y, inner, r.h, 22);
    ctx.fill();
    ctx.fillStyle = tone;
    roundRect(ctx, PAD, y, 10, r.h, 5);
    ctx.fill();
    let ty = y + 24;
    ctx.globalAlpha = r.dead ? 0.6 : 1;
    ctx.fillStyle = '#f8fafc';
    ctx.font = font(38, 700);
    ctx.fillText(`${r.emoji ? `${r.emoji} ` : ''}${r.name || ''}${r.dead ? ' 💀' : ''}`, PAD + 32, ty);
    ty += 54;
    ctx.fillStyle = '#e2e8f0';
    ctx.font = font(34, 500);
    for (const l of r.main) { ctx.fillText(l, PAD + 32, ty); ty += 44; }
    ctx.fillStyle = card.party ? '#dbe4ff' : '#94a3b8';
    ctx.font = font(28);
    for (const l of r.sub) { ctx.fillText(l, PAD + 32, ty); ty += 38; }
    ctx.globalAlpha = 1;
    y += r.h + 16;
  }

  y += 30;
  ctx.fillStyle = card.party ? '#dbe4ff' : '#94a3b8';
  ctx.font = font(28, 500);
  ctx.fillText(card.foot || '', PAD, y);
  return c;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

/**
 * Share the card as a PNG. Uses the share sheet with a file where the browser can
 * (phones: WhatsApp, Instagram…); otherwise downloads it. Returns 'shared' | 'saved' | 'cancelled'.
 */
export async function shareCard(card, { filename = 'result.png', text = '' } = {}) {
  const blob = await toBlob(drawCard(card));
  if (!blob) throw new Error('could not draw the picture');
  const file = typeof File === 'function' ? new File([blob], filename, { type: 'image/png' }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: card.game, text });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'saved';
}
