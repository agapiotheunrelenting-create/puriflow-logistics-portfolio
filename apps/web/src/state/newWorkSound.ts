/**
 * v113 (DRV-05): a short, soft two-note chime for new work while the app is
 * open — made in the browser, no file to download. Browsers only allow sound
 * after the person has touched the page; until then it stays silent rather
 * than failing. It never plays through the phone's silent mode on its own:
 * a page cannot override the ringer, and this does not try to.
 */
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    const A = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!A) return null;
    if (!ctx) ctx = new A();
    return ctx;
  } catch {
    return null;
  }
}

/* Unlocked by the first touch, as browsers require. */
if (typeof window !== 'undefined') {
  const unlock = () => { const a = audio(); if (a && a.state === 'suspended') void a.resume(); };
  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
}

export function playNewWork() {
  const a = audio();
  if (!a || a.state !== 'running') return;
  const now = a.currentTime;
  [[880, 0], [1320, 0.16]].forEach(([freq, at]) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, now + at);
    g.gain.exponentialRampToValueAtTime(0.18, now + at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.32);
    o.connect(g).connect(a.destination);
    o.start(now + at);
    o.stop(now + at + 0.35);
  });
  try { navigator.vibrate?.([60, 40, 60]); } catch { /* no vibration */ }
}
