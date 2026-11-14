// Coin "cha-ching" for wallet events, synthesised with Web Audio (no sound file needed).
// Browsers only allow sound after the user has clicked on the page at least once.

const KEY = 'vt_coin_sound';
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const setSoundOn = (on) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };

let ctx = null;
const audio = () => {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx ||= new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
};
// Unlock audio on the first click/tap so a sound can play later when a notification arrives
if (typeof window !== 'undefined') {
  const unlock = () => { audio(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

/** One bright metallic ping: a tone plus a quieter inharmonic partial, fast attack, ringing decay. */
function ping(ac, out, at, freq, length, level) {
  for (const [mult, gain, type] of [[1, 1, 'triangle'], [2.76, 0.35, 'sine'], [5.4, 0.12, 'sine']]) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq * mult, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level * gain, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + length + 0.05);
  }
}

/** "Cha-ching": two quick coin pings. Does nothing if sound is off or the browser blocks audio. */
export function playCoin({ force = false } = {}) {
  if (!force && !soundOn()) return;
  try {
    const ac = audio();
    if (!ac) return;
    const out = ac.createGain();
    out.gain.value = 0.5;
    out.connect(ac.destination);
    const t = ac.currentTime + 0.02;
    ping(ac, out, t, 1318.5, 0.18, 0.5);        // E6 – short "cha"
    ping(ac, out, t + 0.085, 1975.5, 0.75, 0.55); // B6 – ringing "ching"
  } catch { /* audio not available */ }
}
