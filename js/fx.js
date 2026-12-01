// Tiny sound effects made with WebAudio (no audio files) + vibration.
import { store } from './store.js';

let ctx;
function tone(freq, ms, type = 'sine', vol = 0.08) {
  if (!store.setting('sound')) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + ms / 1000);
    o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + ms / 1000);
  } catch { /* audio not available */ }
}
function buzz(pattern) {
  if (store.setting('vibration') && navigator.vibrate) navigator.vibrate(pattern);
}

export const fx = {
  right() { tone(660, 120); setTimeout(() => tone(880, 160), 90); buzz(20); },
  wrong() { tone(200, 250, 'square', 0.05); buzz([60, 40, 60]); },
  miss() { tone(320, 90, 'triangle', 0.05); buzz(15); },
  shoot() { tone(900, 60, 'square', 0.025); },
  gold() { [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => tone(f, 140), i * 90)); buzz([30, 30, 30]); },
  tick() { tone(1000, 40, 'sine', 0.03); },
  end() { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 180), i * 130)); buzz(80); }
};
