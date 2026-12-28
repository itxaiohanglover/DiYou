/* DiYou 音频引擎：Web Audio 混响链路 + GeneralUser GS 真实乐器采样 + 交互音效 */
import { ASSET_VER, SAMPLE_OF, clamp } from './config.js';

let ac = null;
let master = null;
let noiseBuf = null;
const sampleBuf = {};

export function getAC() { return ac; }

export function audio() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.6;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    const dly = ac.createDelay(1);
    dly.delayTime.value = 0.21;
    const fb = ac.createGain();
    fb.gain.value = 0.24;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    const wet = ac.createGain();
    wet.gain.value = 0.3;
    master.connect(comp);
    master.connect(dly);
    dly.connect(lp);
    lp.connect(fb);
    fb.connect(dly);
    lp.connect(wet);
    wet.connect(comp);
    comp.connect(ac.destination);
    loadSamples();
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}

export function loadSamples() {
  const BANK = window.SOUND_BANK || {};
  for (const name of Object.keys(BANK)) {
    if (name in sampleBuf) continue;
    sampleBuf[name] = null;
    fetch(`assets/sounds/${name}.mp3?v=${ASSET_VER}`)
      .then(r => r.arrayBuffer())
      .then(b => new Promise((ok, no) => ac.decodeAudioData(b, ok, no)))
      .then(buf => { sampleBuf[name] = buf; })
      .catch(() => { delete sampleBuf[name]; });
  }
}

export const hz = m => 440 * Math.pow(2, (m - 69) / 12);

function env(g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}

function osc(type, f, t, dur, dest, detune = 0) {
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.value = f;
  o.detune.value = detune;
  o.connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function partial(f, t, dur, dest, level, fade) {
  const g2 = ac.createGain();
  g2.connect(dest);
  g2.gain.setValueAtTime(level, t);
  g2.gain.exponentialRampToValueAtTime(0.001, t + fade);
  osc('sine', f, t, dur, g2);
}

function noiseBurst(t, dur, freq, q, peak) {
  if (!ac || !noiseBuf) return;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + dur * 0.22);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp);
  bp.connect(g);
  g.connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

export function playSample(name, midi, t, vel, dest) {
  const BANK = window.SOUND_BANK || {};
  const buf = sampleBuf[name], m = BANK[name];
  if (!buf || !m) return false;
  let n = m.notes[0];
  for (const x of m.notes) if (Math.abs(x.root - midi) < Math.abs(n.root - midi)) n = x;
  const rate = Math.pow(2, (midi - n.root) / 12);
  const dur = Math.min(2.4, (m.seg - 0.05) / rate);
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = buf;
  src.playbackRate.value = rate;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.62 * vel, t + 0.006);
  g.gain.setValueAtTime(0.62 * vel, t + dur * 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(g);
  g.connect(dest || master);
  src.start(t, n.at, dur * rate + 0.01);
  src.stop(t + dur + 0.05);
  return true;
}

export function voice(kind, midi, t, vel = 1) {
  if (!audio()) return;
  if (SAMPLE_OF[kind] && playSample(SAMPLE_OF[kind], midi, t, vel)) return;
  const f = hz(midi), g = ac.createGain(), v = 0.3 * vel;
  g.connect(master);
  switch (kind) {
    case 'pluck': {
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = 1.5;
      lp.frequency.setValueAtTime(Math.min(9000, f * 8), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(220, f * 1.3), t + 0.7);
      lp.connect(g); env(g, t, 0.004, v, 1.4);
      osc('sawtooth', f, t, 1.5, lp); osc('triangle', f, t, 1.5, g);
      break;
    }
    case 'bell': env(g, t, 0.003, v * 0.9, 1.9); osc('sine', f, t, 2, g); partial(f * 2.76, t, 0.6, g, 0.35, 0.5); break;
    case 'chime': env(g, t, 0.002, v * 0.75, 2.3); osc('sine', f, t, 2.4, g); partial(f * 4.2, t, 1.2, g, 0.28, 1.1); partial(f * 2, t, 1.5, g, 0.3, 1.4); break;
    case 'pad': env(g, t, 0.05, v * 0.7, 1.7); osc('triangle', f, t, 1.9, g, -8); osc('triangle', f, t, 1.9, g, 8); osc('sine', f / 2, t, 1.9, g); break;
    case 'marimba': env(g, t, 0.002, v * 1.15, 0.6); osc('sine', f, t, 0.75, g); partial(f * 4, t, 0.2, g, 0.45, 0.12); break;
    case 'harp': env(g, t, 0.003, v, 2); osc('triangle', f, t, 2.1, g); partial(f * 2, t, 2, g, 0.3, 1.6); break;
    case 'pizz': {
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(6000, f * 5);
      lp.connect(g); env(g, t, 0.003, v * 0.9, 0.42);
      osc('square', f, t, 0.5, lp); osc('sine', f, t, 0.5, g);
      break;
    }
    case 'musicbox': env(g, t, 0.002, v * 0.85, 1.5); osc('sine', f, t, 1.6, g); partial(f * 3, t, 0.8, g, 0.22, 0.7); partial(f * 6.1, t, 0.3, g, 0.1, 0.25); break;
    case 'piano': env(g, t, 0.003, v * 1.05, 1.6); osc('triangle', f, t, 1.7, g); partial(f * 2, t, 1.2, g, 0.32, 1); partial(f * 3, t, 0.5, g, 0.12, 0.4); partial(f * 0.5, t, 1.2, g, 0.1, 1); break;
    default: env(g, t, 0.003, v, 1.3); osc('triangle', f, t, 1.4, g); partial(f * 2, t, 1, g, 0.25, 0.9);
  }
}

export function bassVoice(instKind, midi, t, dur, vel = 0.55) {
  if (!audio()) return;
  const f = hz(midi), g = ac.createGain(), lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(1400, f * 4);
  g.connect(lp);
  lp.connect(master);
  const sn = SAMPLE_OF[instKind || 'piano'];
  g.gain.value = 1;
  if (sn && playSample(sn, midi, t, 0.42 * vel, g)) return;
  const d = clamp(dur * 1.15, 0.35, 2.2);
  env(g, t, 0.012, 0.22 * vel, d);
  osc('triangle', f, t, d + 0.05, g);
  partial(f * 2, t, d * 0.7, g, 0.18, d * 0.6);
}

export function sfx(type) {
  if (!audio()) return;
  const t = ac.currentTime + 0.01;
  if (type === 'wrap') {
    noiseBurst(t, 0.22, 1300, 1.2, 0.22);
    noiseBurst(t + 0.16, 0.24, 1850, 1.5, 0.18);
    voice('chime', 84, t + 0.3, 0.45);
  } else if (type === 'paper') {
    noiseBurst(t, 0.14, 1700, 1.6, 0.18);
  } else if (type === 'send') {
    [60, 64, 67, 72, 76, 79].forEach((m, i) => voice('harp', m, t + i * 0.055, 0.65));
    noiseBurst(t + 0.08, 0.36, 900, 0.9, 0.12);
  } else if (type === 'toss') {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(420, t);
    o.frequency.exponentialRampToValueAtTime(190, t + 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.17);
    noiseBurst(t, 0.11, 1100, 1.4, 0.09);
  } else if (type === 'vase') {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(340, t);
    o.frequency.exponentialRampToValueAtTime(290, t + 0.11);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.15);
    partial(780, t, 0.08, g, 0.25, 0.06);
  }
}
