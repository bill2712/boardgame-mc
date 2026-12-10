// Background music, made on the fly with Web Audio (no audio files to download).
// One theme per narrator style: standard (soft lounge), horror (drone + heartbeat),
// funny (bouncy oom-pah) and detective (walking bass + brushes).
// The music ducks while the narrator speaks.

import { settings } from './settings.js';
import { audio } from './sound.js';

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note → Hz
const rnd = Math.random;

let ctx = null;
let master = null;   // overall volume
let duck = null;     // lowered while speech plays
let tickTimer = null;
let nextT = 0;
let step = 0;
let theme = null;
let held = [];       // nodes that run for the whole theme (drones)
let noiseBuf = null;

function bus() {
  ctx = audio();
  if (!ctx) return null;
  if (!master) {
    master = ctx.createGain();
    duck = ctx.createGain();
    master.connect(duck).connect(ctx.destination);
  }
  return master;
}

function level() {
  return 0.22 * (settings.musicVolume ?? 0.5) * (settings.volume ?? 1);
}

function note(f, t, dur, { type = 'triangle', vol = 0.3, attack = 0.01, release = 0.12, cutoff = 0, slide = 0 } = {}) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
  let out = o;
  if (cutoff) {
    const f2 = ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.frequency.value = cutoff;
    out = o.connect(f2);
  }
  out.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + release + 0.05);
}

function noise(t, dur, vol, hp = 6000) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
  }
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t);
  s.stop(t + dur + 0.05);
}

function thump(t, vol = 0.8, f0 = 90, f1 = 42) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + 0.12);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.3);
}

function drone(freqs, cutoff, vol) {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = cutoff;
  const g = ctx.createGain();
  g.gain.value = 0.0001;
  g.gain.setTargetAtTime(vol, ctx.currentTime, 2);
  const lfo = ctx.createOscillator();
  const lg = ctx.createGain();
  lfo.frequency.value = 0.07;
  lg.gain.value = cutoff * 0.6;
  lfo.connect(lg).connect(f.frequency);
  lfo.start();
  held.push(lfo, g);
  for (const fr of freqs) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = fr;
    o.connect(f);
    o.start();
    held.push(o);
  }
  f.connect(g).connect(master);
}

// Chords as MIDI notes; each theme picks from them.
const THEMES = {
  normal: {
    bpm: 80,
    chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]],
    play(i, t, s) {
      const ch = this.chords[Math.floor(i / 16) % 4];
      if (i % 16 === 0) for (const n of ch) note(NOTE(n - 12), t, s * 15, { type: 'triangle', vol: 0.05, attack: 0.8, release: 1.2, cutoff: 900 });
      if (i % 16 === 0) note(NOTE(ch[0] - 24), t, s * 6, { type: 'sine', vol: 0.18, release: 0.5 });
      if (i % 4 === 2 && rnd() < 0.45) note(NOTE(ch[Math.floor(rnd() * 4)] + 12), t, s, { type: 'sine', vol: 0.07, release: 0.6 });
    },
  },
  horror: {
    bpm: 62,
    start() { drone([NOTE(33), NOTE(33) * 1.012, NOTE(40) * 0.996], 260, 0.22); },
    play(i, t, s) {
      if (i % 16 === 0) thump(t, 0.9);
      if (i % 16 === 2) thump(t, 0.55, 80, 40);
      if (i % 32 === 24 && rnd() < 0.5) {
        const base = [84, 85, 91][Math.floor(rnd() * 3)];
        note(NOTE(base), t, 0.05, { type: 'sine', vol: 0.06, release: 3.5 });
        note(NOTE(base + 1) * 1.003, t + 0.02, 0.05, { type: 'sine', vol: 0.04, release: 3.5 });
      }
      if (i % 64 === 40 && rnd() < 0.5) note(NOTE(45), t, s * 12, { type: 'sawtooth', vol: 0.05, attack: 2, release: 2, cutoff: 500, slide: 0.94 });
    },
  },
  funny: {
    bpm: 132,
    chords: [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]],
    play(i, t, s) {
      const ch = this.chords[Math.floor(i / 16) % 4];
      if (i % 8 === 0) note(NOTE(ch[0] - 24), t, s * 0.8, { type: 'triangle', vol: 0.32, release: 0.05 });
      if (i % 8 === 4) for (const n of ch) note(NOTE(n - 12), t, s * 0.5, { type: 'square', vol: 0.025, release: 0.04, cutoff: 1800 });
      if (i % 2 === 0 && rnd() < 0.55) note(NOTE(ch[Math.floor(rnd() * 3)] + 12), t, s * 0.5, { type: 'square', vol: 0.035, release: 0.03, cutoff: 3000 });
      if (i % 64 === 62) note(NOTE(67), t, s * 1.8, { type: 'sine', vol: 0.12, slide: 2.2, release: 0.05 });
    },
  },
  detective: {
    bpm: 96,
    chords: [[62, 65, 69, 72], [55, 59, 62, 65], [60, 64, 67, 71], [57, 61, 64, 67]],
    play(i, t, s) {
      const bar = Math.floor(i / 16) % 4;
      const ch = this.chords[bar];
      const swing = i % 4 === 2 ? s * 0.33 : 0;
      if (i % 4 === 0) {
        const beat = (i % 16) / 4;
        // Walking bass: chord tones, then a note leading into the next chord.
        const next = this.chords[(bar + 1) % 4][0];
        const n = beat === 3 ? next - 1 : ch[[0, 2, 1][beat]];
        note(NOTE(n - 24), t, s * 3.2, { type: 'triangle', vol: 0.3, release: 0.08, cutoff: 700 });
      }
      if (i % 8 === 4) noise(t, 0.09, 0.05, 7000);
      if (i % 4 === 2) noise(t + swing, 0.04, 0.025, 9000);
      if (i % 32 === 0) for (const n of ch) note(NOTE(n), t, s * 6, { type: 'sine', vol: 0.035, attack: 0.02, release: 1.5 });
      if (i % 32 === 22 && rnd() < 0.5) note(NOTE(ch[3] + 12), t + swing, s, { type: 'sine', vol: 0.05, release: 0.8 });
    },
  },
};

export const MUSIC_THEMES = Object.keys(THEMES);

function tick() {
  if (!ctx || !theme) return;
  const s = 60 / theme.bpm / 4; // one 16th note
  while (nextT < ctx.currentTime + 0.35) {
    try { theme.play(step, nextT, s); } catch { /* audio node limits: skip a note */ }
    step++;
    nextT += s;
  }
  const speaking = typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
  duck.gain.setTargetAtTime(speaking ? 0.3 : 1, ctx.currentTime, 0.2);
  master.gain.setTargetAtTime(level(), ctx.currentTime, 0.3);
}

/** Start (or switch) the music. Call from a tap the first time so phones allow audio. */
export function startMusic(name = settings.mood, force = false) {
  if (!settings.music && !force) { stopMusic(); return; }
  const want = THEMES[name] ? name : 'normal';
  if (theme === THEMES[want] && tickTimer) return;
  stopMusic();
  if (!bus()) return;
  theme = THEMES[want];
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(0.0001, ctx.currentTime);
  master.gain.setTargetAtTime(level(), ctx.currentTime, 0.8);
  theme.start?.();
  step = 0;
  nextT = ctx.currentTime + 0.1;
  tickTimer = setInterval(tick, 100);
  tick();
}

export function stopMusic() {
  clearInterval(tickTimer);
  tickTimer = null;
  theme = null;
  for (const n of held) {
    try { if (n.stop) n.stop(); else n.disconnect(); } catch { /* already stopped */ }
  }
  held = [];
  if (master && ctx) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.1); }
}

export const musicPlaying = () => !!tickTimer;

let previewTimer = null;
/** A few seconds of a theme (from the settings), unless a game already plays music. */
export function previewMusic(name = settings.mood) {
  if (!settings.music) { if (previewTimer) { clearTimeout(previewTimer); previewTimer = null; stopMusic(); } return; }
  const wasPlaying = musicPlaying() && !previewTimer;
  startMusic(name);
  if (wasPlaying) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => { previewTimer = null; stopMusic(); }, 7000);
}

/** A game takes over the music: cancel a running preview. */
export function claimMusic(name, force = false) {
  clearTimeout(previewTimer);
  previewTimer = null;
  startMusic(name, force);
}
