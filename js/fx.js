// Visual effects: confetti burst and the night sky.

const COLORS = ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#a78bfa', '#ff9f1c', '#ff4fa3', '#4dd2ff', '#8be300'];

/** emoji: a list to throw in among the paper. x, y: where it bursts from (0 to 1). sides: from both edges, so the middle stays readable. */
export function confetti({ count = 160, duration = 3200, emoji = null, x = 0.5, y = 0.35, sides = false } = {}) {
  if (typeof document === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = innerWidth * dpr;
  c.height = innerHeight * dpr;
  document.body.append(c);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const parts = Array.from({ length: count }, (_, i) => ({
    e: emoji?.length && i % 5 === 0 ? emoji[(i / 5) % emoji.length] : null,
    x: sides ? (i % 2 ? innerWidth + 10 : -10) : innerWidth * x + (Math.random() - 0.5) * 80,
    y: innerHeight * (sides ? 0.55 + Math.random() * 0.25 : y),
    vx: sides ? (i % 2 ? -1 : 1) * (1 + Math.random() * innerWidth / 90) : (Math.random() - 0.5) * 14,
    vy: -Math.random() * 14 - (sides ? 7 : 4),
    w: 6 + Math.random() * 6,
    h: 8 + Math.random() * 8,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.4,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
    size: 24 + Math.random() * 20,
  }));
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const t0 = performance.now();
  const frame = (now) => {
    const t = now - t0;
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save();
      g.globalAlpha = Math.max(0, 1 - t / duration);
      g.translate(p.x, p.y); g.rotate(p.r);
      g.fillStyle = p.color;
      if (p.e) { g.font = `${p.size}px sans-serif`; g.fillText(p.e, 0, 0); } else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
    }
    if (t < duration) requestAnimationFrame(frame);
    else c.remove();
  };
  requestAnimationFrame(frame);
}

/** The end of a party: five bursts, all over the screen. */
export function fireworks(emoji = ['🎁', '🎉', '🌟', '💖', '🎊']) {
  [[0.5, 0.35], [0.2, 0.3], [0.8, 0.25], [0.35, 0.5], [0.65, 0.45]].forEach(([x, y], i) => setTimeout(() => confetti({ count: 70, duration: 2600, emoji, x, y }), i * 450));
}

/** A field of twinkling stars plus a moon and sun, used behind the play screen. */
export function sky(h) {
  const stars = Array.from({ length: 70 }, () => h('i', {
    class: 'star',
    style: {
      left: `${Math.random() * 100}%`,
      top: `${Math.random() * 70}%`,
      animationDelay: `${(Math.random() * 4).toFixed(2)}s`,
      transform: `scale(${(0.4 + Math.random() * 0.9).toFixed(2)})`,
    },
  }));
  return h('div', { class: 'sky', 'aria-hidden': 'true' },
    h('div', { class: 'stars' }, stars),
    h('div', { class: 'moon' }),
    h('div', { class: 'sun' }));
}
