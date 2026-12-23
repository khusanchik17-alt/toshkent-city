// Qisqa tovushlar (fayllarsiz, WebAudio): signal va zarba. Faqat foydalanuvchi tugma bosganda ishga tushadi.
let ctx: AudioContext | null = null;
let horn: { gain: GainNode; tones: OscillatorNode[] } | null = null;
function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; } // ovoz ixtiyoriy
}
export function setHorn(on: boolean, big = false): void {
  const a = on ? audio() : ctx;
  if (!a) return;
  if (on && !horn) {
    const gain = a.createGain(), low = a.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 1900;
    gain.gain.value = 0;
    low.connect(gain).connect(a.destination);
    const tones = (big ? [185, 233] : [392, 494]).map((f) => {
      const o = a.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(low);
      o.start();
      return o;
    });
    gain.gain.setTargetAtTime(0.13, a.currentTime, 0.012);
    horn = { gain, tones };
  } else if (!on && horn) {
    horn.gain.gain.setTargetAtTime(0, a.currentTime, 0.03);
    for (const o of horn.tones) o.stop(a.currentTime + 0.25);
    horn = null;
  }
}
/** Musht: tekkanda bo'g'iq zarba, tegmaganda havo ovozi. */
export function punchSound(hit: boolean): void {
  const a = audio();
  if (!a) return;
  const n = Math.floor(a.sampleRate * 0.16), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** (hit ? 5 : 2);
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf;
  f.type = hit ? 'lowpass' : 'bandpass';
  f.frequency.value = hit ? 420 : 1500;
  g.gain.value = hit ? 0.9 : 0.1;
  src.connect(f).connect(g).connect(a.destination);
  src.start();
}
