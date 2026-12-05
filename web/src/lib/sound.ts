/**
 * Alarm sound via Web Audio (no audio files). Safari only allows audio after a user gesture,
 * so we unlock the AudioContext on the first touch and keep it around.
 */
type Ctx = AudioContext;
let ctx: Ctx | null = null;
let unlocked = false;

function getCtx(): Ctx | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

export function initAudioUnlock() {
  const unlock = () => {
    const c = getCtx();
    if (!c) return;
    c.resume().then(() => {
      // Play a silent buffer to fully unlock on iOS.
      const b = c.createBuffer(1, 1, 22050); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0);
      unlocked = true;
    }).catch(() => undefined);
  };
  ['touchend', 'pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, unlock, { passive: true }));
}
export const audioReady = () => unlocked && ctx?.state === 'running';

let loop: number | undefined;
function chime() {
  const c = getCtx();
  if (!c) return;
  const t = c.currentTime;
  [880, 1175, 1568].forEach((f, i) => {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.35, t + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.5);
    o.connect(g).connect(c.destination);
    o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.55);
  });
}
export function startAlarm() { stopAlarm(); chime(); loop = window.setInterval(chime, 1600); }
export function stopAlarm() { window.clearInterval(loop); loop = undefined; }
export function playChime() { chime(); }
