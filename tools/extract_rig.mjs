// assets/models/character.glb -> assets/game/rig.json: skelet va o'yinda ishlatiladigan animatsiyalar.
// (Asl fayldagi tana to'ri bo'laklarga ajralgan, shuning uchun tana src/person.ts da quriladi.)
import fs from 'node:fs';
const root = new URL('../', import.meta.url);
const b = fs.readFileSync(new URL('assets/models/character.glb', root));
const n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = 28 + n;
const floats = (i) => {
  const a = j.accessors[i], v = j.bufferViews[a.bufferView], c = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], o = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return Array.from({ length: a.count * c }, (_, k) => b.readFloatLE(o + k * 4));
};
const r4 = (v) => +v.toFixed(4) || 0, id = (s) => s.replace('.', '');
const joints = j.skins[0].joints, parent = new Map(j.nodes.flatMap((x, i) => (x.children ?? []).map((c) => [c, i])));
const depth = (i) => (parent.has(i) ? 1 + depth(parent.get(i)) : 0);
const order = [...joints].sort((a, c) => depth(a) - depth(c));
const bones = order.map((i) => ({ name: id(j.nodes[i].name), parent: order.indexOf(parent.get(i)), t: (j.nodes[i].translation ?? [0, 0, 0]).map(r4), q: (j.nodes[i].rotation ?? [0, 0, 0, 1]).map(r4) }));
const FPS = 15, clips = {};
/** Kvaternion/pozitsiya kalitlarini bir xil qadamga o'tkazadi. */
function resample(time, val, size, count, dur) {
  const out = [];
  for (let k = 0, i = 0; k < count; k++) {
    const t = Math.min(time[0] + (k / (count - 1)) * dur, time[time.length - 1]);
    while (i < time.length - 2 && time[i + 1] < t) i++;
    const f = Math.min(1, Math.max(0, (t - time[i]) / (time[i + 1] - time[i] || 1)));
    const A = val.slice(i * size, i * size + size), B = val.slice((i + 1) * size, (i + 1) * size + size);
    const sign = size === 4 && A.reduce((s, v, q) => s + v * B[q], 0) < 0 ? -1 : 1;
    const v = A.map((a, q) => a + (B[q] * sign - a) * f), l = size === 4 ? Math.hypot(...v) : 1;
    out.push(...v.map((x) => r4(x / l)));
  }
  return out;
}
for (const name of ['Idle', 'Walking', 'Running', 'Jumping', 'Landing', 'LyingDown', 'GettingUp']) {
  const a = j.animations.find((x) => x.name === name), dur = Math.max(...a.samplers.map((s) => { const t = floats(s.input); return t[t.length - 1] - t[0]; }));
  const count = Math.round(dur * FPS) + 1, clip = (clips[name] = { dur: r4(dur), count, q: [], hip: [] });
  for (const c of a.channels) {
    const s = a.samplers[c.sampler], i = order.indexOf(c.target.node), t = floats(s.input), v = floats(s.output);
    if (c.target.path === 'rotation') clip.q[i] = resample(t, v, 4, count, dur);
    if (c.target.path === 'translation' && bones[i].name === 'Hips') clip.hip = resample(t, v, 3, count, dur);
  }
}
const out = JSON.stringify({ bones, clips });
fs.writeFileSync(new URL('assets/game/rig.json', root), out);
console.log(`rig.json: ${bones.length} suyak, ${Object.keys(clips).length} animatsiya, ${Math.round(out.length / 1024)} KB`);
