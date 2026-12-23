// Odam tanasi: skelet (rig.json) ustida kesimlar bo'yicha quriladigan silliq to'r.
// Bitta geometriya = bitta chizish buyrug'i; qismlar rangi "part" orqali beriladi.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import rig from '../assets/game/rig.json';
import { clamp } from './util';

export type HairStyle = 'short' | 'long' | 'bun' | 'cap' | 'scarf';
export type Legs = 'pants' | 'shorts' | 'skirt';
export const enum Part { Skin, Top, Bottom, Shoes, Hair, Dark, White, Cloth, Pack, Lips, Sole }
export interface Shape { woman: boolean; hair: HairStyle; sleeves: 'long' | 'short'; legs: Legs; backpack: boolean; phone: boolean }

export const BONES = rig.bones;
const id = (n: string) => BONES.findIndex((b) => b.name === n);

/** Yangi skelet (har odamga o'ziniki). */
export function makeSkeleton(): THREE.Skeleton {
  const bones = BONES.map((b) => {
    const o = new THREE.Bone();
    o.name = b.name;
    o.position.fromArray(b.t);
    o.quaternion.fromArray(b.q);
    return o;
  });
  BONES.forEach((b, i) => { if (b.parent >= 0) bones[b.parent].add(bones[i]); });
  bones[0].updateMatrixWorld(true);
  return new THREE.Skeleton(bones);
}
const REST = new Map(makeSkeleton().bones.map((b) => [b.name, new THREE.Vector3().setFromMatrixPosition(b.matrixWorld)]));

type Weight = [string, number][]; // suyak va ulushi
interface Ring { c: THREE.Vector3; rx: number; rz: number; w: Weight; sq?: number } // sq: 1 — ellips, kichikroq — to'rtburchakka yaqin
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mixW = (a: string, b: string, t: number): Weight => [[a, 1 - clamp(t, 0, 1)], [b, clamp(t, 0, 1)]];

function finish(g: THREE.BufferGeometry, part: Part, weights: Weight[]): THREE.BufferGeometry {
  const n = g.getAttribute('position').count, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) weights[i].forEach(([b, v], k) => { si[i * 4 + k] = id(b); sw[i * 4 + k] = v; });
  g.deleteAttribute('uv');
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(n).fill(part), 1));
  return g;
}

/** Halqalardan silliq naycha. axisX — kesimning ko'ndalang yo'nalishi. */
function loft(part: Part, rings: Ring[], seg: number, caps = true): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], w: Weight[] = [], R = rings.length;
  rings.forEach((r, k) => {
    const dir = rings[Math.min(R - 1, k + 1)].c.clone().sub(rings[Math.max(0, k - 1)].c).normalize();
    const zAxis = Math.abs(dir.z) > 0.8 ? V(0, 1, 0) : V(0, 0, 1), xAxis = zAxis.clone().cross(dir).normalize(), z2 = dir.clone().cross(xAxis).normalize();
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2, q = r.sq ?? 1, cx = Math.cos(a), cz = Math.sin(a);
      const p = r.c.clone().addScaledVector(xAxis, Math.sign(cx) * Math.abs(cx) ** q * r.rx).addScaledVector(z2, Math.sign(cz) * Math.abs(cz) ** q * r.rz);
      pos.push(p.x, p.y, p.z);
      w.push(r.w);
    }
    if (k) for (let s = 0; s < seg; s++) {
      const a = (k - 1) * seg + s, b = (k - 1) * seg + ((s + 1) % seg);
      idx.push(a, a + seg, b, b, a + seg, b + seg);
    }
  });
  if (caps) for (const k of [0, R - 1]) {
    let o = k * seg;
    if (part === Part.Top || part === Part.Bottom) { // kiyim cheti keskin: normal yumshatilmaydi
      const at = pos.length / 3;
      for (let s = 0; s < seg; s++) { pos.push(...pos.slice((o + s) * 3, (o + s) * 3 + 3)); w.push(rings[k].w); }
      o = at;
    }
    const c = pos.length / 3;
    pos.push(rings[k].c.x, rings[k].c.y, rings[k].c.z);
    w.push(rings[k].w);
    for (let s = 0; s < seg; s++) k ? idx.push(o + s, c, o + ((s + 1) % seg)) : idx.push(o + s, o + ((s + 1) % seg), c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return finish(g, part, w);
}
/** Bitta suyakka qattiq bog'langan tayyor shakl. */
const rigid = (part: Part, bone: string, g: THREE.BufferGeometry) => {
  const w: Weight = [[bone, 1]];
  return finish(g, part, new Array(g.getAttribute('position').count).fill(w));
};
const ball = (x: number, y: number, z: number, rx: number, ry: number, rz: number, ws = 10, hs = 7, t1 = Math.PI) => new THREE.SphereGeometry(1, ws, hs, 0, Math.PI * 2, 0, t1).scale(rx, ry, rz).translate(x, y, z);

const cache = new Map<string, THREE.BufferGeometry>();
export function personGeometry(s: Shape): THREE.BufferGeometry {
  const key = JSON.stringify(s), old = cache.get(key);
  if (old) return old;
  const out: THREE.BufferGeometry[] = [], W = s.woman, k = W ? 0.88 : 1;
  const spine = (y: number): Weight => (y < 1.0 ? mixW('Hips', 'Spine', (y - 0.92) / 0.12) : y < 1.24 ? mixW('Spine', 'Chest', (y - 1.08) / 0.16) : mixW('Chest', 'Neck', (y - 1.42) / 0.1));
  const ring = (y: number, rx: number, rz: number, z = 0, w = spine(y), sq = 0.86): Ring => ({ c: V(0, y, z), rx, rz, w, sq });

  // ko'ylak
  out.push(loft(Part.Top, W
    ? [s.legs === 'skirt' ? ring(0.95, 0.146, 0.108) : ring(0.93, 0.166, 0.125, -0.003), ring(1.02, 0.146, 0.106), ring(1.1, 0.127, 0.093), ring(1.18, 0.134, 0.098, 0.004), ring(1.27, 0.152, 0.125, 0.018), ring(1.33, 0.158, 0.118, 0.012), ring(1.39, 0.158, 0.092), ring(1.435, 0.13, 0.076, -0.004), ring(1.465, 0.082, 0.062, -0.004), ring(1.48, 0.052, 0.05)]
    : [ring(0.915, 0.171, 0.124), ring(1.0, 0.163, 0.115), ring(1.1, 0.156, 0.11, 0.003), ring(1.2, 0.168, 0.118, 0.006), ring(1.3, 0.185, 0.128, 0.008), ring(1.37, 0.19, 0.115, 0.002), ring(1.415, 0.183, 0.096, -0.003), ring(1.448, 0.148, 0.08, -0.006), ring(1.47, 0.1, 0.068, -0.006), ring(1.492, 0.062, 0.06)], 16));
  // bel (shim yoki yubka tepasi)
  const hips: Weight = [['Hips', 1]];
  out.push(loft(Part.Bottom, [ring(0.84, 0.1, 0.085, 0, hips), ring(0.88, 0.152, 0.106, -0.004, hips), ring(0.95, W ? 0.146 : 0.15, 0.1, -0.002, hips), ring(1.0, 0.12, 0.085, 0, hips)], 14));

  // bo'yin va bosh
  const nk = W ? 0.044 : 0.054;
  out.push(loft(Part.Skin, [ring(1.445, nk * 1.2, nk * 1.15, -0.004, [['Chest', 1]], 1), ring(1.5, nk, nk, -0.002, [['Neck', 1]], 1), ring(1.585, nk * 0.96, nk, 0.002, [['Head', 1]], 1)], 10, false));
  const hd = (y: number, rx: number, rz: number, z: number): Ring => ({ c: V(0, y, z), rx: rx * (W ? 0.95 : 1), rz, w: [['Head', 1]], sq: 0.94 });
  out.push(loft(Part.Skin, [hd(1.538, 0.022, 0.018, 0.052), hd(1.545, 0.036, 0.034, 0.04), hd(1.565, 0.053, 0.06, 0.02), hd(1.6, 0.067, 0.081, 0.006), hd(1.645, 0.074, 0.092, 0), hd(1.69, 0.0755, 0.096, -0.002), hd(1.73, 0.069, 0.09, -0.004), hd(1.762, 0.049, 0.064, -0.006), hd(1.777, 0.022, 0.03, -0.006)], 14));
  out.push(rigid(Part.Skin, 'Head', ball(0, 1.645, 0.093, 0.0105, 0.022, 0.017, 6, 5).rotateX(0)));
  for (const x of [-1, 1]) {
    out.push(rigid(Part.Skin, 'Head', ball(x * 0.076 * (W ? 0.95 : 1), 1.65, -0.006, 0.01, 0.024, 0.015, 6, 5)));
    out.push(rigid(Part.White, 'Head', ball(x * 0.029, 1.672, 0.0835, 0.013, 0.0068, 0.009, 8, 5)));
    out.push(rigid(Part.Dark, 'Head', ball(x * 0.029, 1.672, 0.0915, 0.006, 0.0064, 0.0035, 6, 4)));
    out.push(rigid(Part.Hair, 'Head', new THREE.BoxGeometry(0.03, 0.0055, 0.01).rotateZ(-x * 0.09).rotateY(x * 0.28).translate(x * 0.031, 1.692, 0.0885)));
  }
  out.push(rigid(Part.Lips, 'Head', ball(0, 1.602, 0.0825, 0.02, 0.0055, 0.008, 8, 4)));

  // soch / bosh kiyim
  const shell = (part: Part, rx: number, ry: number, rz: number, tilt: number, t1: number, y = 1.682, z = -0.008) => rigid(part, 'Head', ball(0, 0, 0, rx, ry, rz, 16, 8, t1).rotateX(tilt).translate(0, y, z));
  const hw = W ? 0.95 : 1;
  if (s.hair === 'short') out.push(shell(Part.Hair, 0.085, 0.108, 0.109, -0.5, 1.62, 1.682, -0.006));
  if (s.hair === 'long') {
    out.push(shell(Part.Hair, 0.09 * hw, 0.113, 0.114, -0.52, 1.66, 1.682, -0.006));
    out.push(rigid(Part.Hair, 'Head', new THREE.CylinderGeometry(0.083, 0.1, 0.26, 14, 3, true, Math.PI * 0.5, Math.PI).scale(1, 1, 0.95).translate(0, 1.56, -0.012)));
  }
  if (s.hair === 'bun') { out.push(shell(Part.Hair, 0.088 * hw, 0.11, 0.111, -0.55, 1.66, 1.682, -0.006)); out.push(rigid(Part.Hair, 'Head', ball(0, 1.745, -0.105, 0.042, 0.04, 0.036))); }
  if (s.hair === 'cap') {
    out.push(shell(Part.Hair, 0.0795, 0.1, 0.098, -0.62, 1.6));
    out.push(shell(Part.Cloth, 0.086, 0.092, 0.107, -0.12, Math.PI / 2, 1.704));
    out.push(rigid(Part.Cloth, 'Head', new THREE.CylinderGeometry(0.075, 0.075, 0.01, 14, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 1.2).rotateX(0.14).translate(0, 1.708, 0.078)));
  }
  if (s.hair === 'scarf') {
    out.push(shell(Part.Cloth, 0.09 * hw, 0.113, 0.108, -0.62, 1.95));
    out.push(rigid(Part.Cloth, 'Head', new THREE.CylinderGeometry(0.075, 0.1, 0.15, 12, 2, true, Math.PI * 0.5, Math.PI).translate(0, 1.535, -0.012)));
  }

  // qo'llar
  for (const L of ['L', 'R']) {
    const a = REST.get(`UpperArm${L}`)!.clone(), e = REST.get(`ForeArm${L}`)!.clone(), h = REST.get(`Hand${L}`)!, sx = Math.sign(a.x), th = W ? 0.82 : 1;
    if (W) for (const v of [a, e]) v.x -= sx * 0.02;
    const down = h.clone().sub(e).normalize();
    const at = (t: number) => (t <= 1 ? a.clone().lerp(e, t) : e.clone().lerp(h, t - 1));
    const wt = (t: number): Weight => (t < 0.3 ? mixW('Chest', `UpperArm${L}`, 0.45 + t * 2.2) : t < 1.5 ? mixW(`UpperArm${L}`, `ForeArm${L}`, (t - 0.8) / 0.4) : mixW(`ForeArm${L}`, `Hand${L}`, (t - 1.9) / 0.2));
    const arm = (t: number, r: number, f = 1): Ring => ({ c: at(t), rx: r * th, rz: r * th * f, w: wt(t) });
    const cap: Ring = { c: a.clone().add(V(-sx * 0.055, 0.004, 0)), rx: 0.036 * th, rz: 0.044 * th, w: [['Chest', 0.6], [`UpperArm${L}`, 0.4]] };
    const long = s.sleeves === 'long';
    out.push(loft(Part.Top, long
      ? [cap, arm(0.05, 0.052, 1.05), arm(0.35, 0.053), arm(0.75, 0.047), arm(1, 0.044), arm(1.3, 0.043), arm(1.7, 0.036), arm(1.93, 0.033)]
      : [cap, arm(0.05, 0.053, 1.08), arm(0.3, 0.056), arm(0.62, 0.056)], 10));
    if (!long) out.push(loft(Part.Skin, [arm(0.5, 0.046), arm(0.8, 0.041), arm(1, 0.038), arm(1.25, 0.039), arm(1.6, 0.031), arm(1.95, 0.025, 1.1)], 8, false));
    const palm = (d: number, x: number, z: number): Ring => ({ c: h.clone().addScaledVector(down, d), rx: x * th, rz: z * th, w: [[`Hand${L}`, 1]], sq: 0.8 });
    out.push(loft(Part.Skin, [palm(-0.03, 0.022, 0.026), palm(0.02, 0.02, 0.036), palm(0.07, 0.019, 0.041), palm(0.11, 0.016, 0.036), palm(0.155, 0.011, 0.024)], 8));
    out.push(rigid(Part.Skin, `Hand${L}`, ball(0, 0, 0, 0.0105, 0.034, 0.0125, 6, 5).rotateX(-0.5).translate(h.x - sx * 0.004, h.y - 0.05, h.z + 0.045)));

    // oyoqlar
    const x = REST.get(`UpperLeg${L}`)!.x * (W ? 0.92 : 0.9), U = `UpperLeg${L}`, S = `LowerLeg${L}`, F = `Foot${L}`;
    const lw = (y: number): Weight => (y > 0.8 ? mixW('Hips', U, (0.95 - y) / 0.13) : y > 0.4 ? mixW(U, S, (0.58 - y) / 0.12) : mixW(S, F, (0.15 - y) / 0.08));
    const leg = (y: number, rx: number, rz: number, z = 0): Ring => ({ c: V(x * (1 - (0.94 - y) * 0.08), y, z), rx: rx * k, rz: rz * k, w: lw(y) });
    const skin = (from: number) => [leg(from, 0.066, 0.075, 0), leg(0.56, 0.053, 0.057, 0.004), leg(0.5, 0.05, 0.055, 0.004), leg(0.4, 0.05, 0.057, -0.006), leg(0.28, 0.042, 0.047, -0.006), leg(0.13, 0.031, 0.036, -0.003), leg(0.07, 0.033, 0.04, 0)];
    if (s.legs === 'pants') out.push(loft(Part.Bottom, [leg(0.95, 0.056, 0.076), leg(0.9, 0.07, 0.092), leg(0.85, 0.083, 0.1), leg(0.74, 0.079, 0.091), leg(0.6, 0.067, 0.074, 0.003), leg(0.52, 0.063, 0.069, 0.004), leg(0.42, 0.061, 0.068, -0.004), leg(0.28, 0.056, 0.063, -0.004), leg(0.16, 0.052, 0.06), leg(0.075, 0.053, 0.064, 0.002)], 12, false));
    else {
      if (s.legs === 'shorts') out.push(loft(Part.Bottom, [leg(0.95, 0.056, 0.076), leg(0.9, 0.07, 0.092), leg(0.85, 0.084, 0.101), leg(0.74, 0.083, 0.094), leg(0.55, 0.081, 0.088)], 12, false));
      out.push(loft(Part.Skin, skin(s.legs === 'shorts' ? 0.66 : 0.8), 10, false));
    }
    // poyabzal: uzunasi bo'yicha kesimlar
    const f: Weight = [[F, 1]], fk = W ? 0.88 : 1, shoe = (z: number, y: number, rx: number, ry: number): Ring => ({ c: V(x * 0.94, y, z * fk), rx: rx * fk, rz: ry, w: f, sq: 0.75 });
    out.push(loft(Part.Shoes, [shoe(-0.075, 0.055, 0.028, 0.032), shoe(-0.055, 0.062, 0.041, 0.047), shoe(0, 0.066, 0.045, 0.052), shoe(0.05, 0.055, 0.047, 0.04), shoe(0.11, 0.043, 0.05, 0.028), shoe(0.155, 0.037, 0.043, 0.021), shoe(0.18, 0.033, 0.022, 0.013)], 10));
    out.push(loft(Part.Sole, [shoe(-0.082, 0.012, 0.03, 0.012), shoe(-0.055, 0.012, 0.045, 0.012), shoe(0.05, 0.012, 0.05, 0.012), shoe(0.12, 0.012, 0.054, 0.012), shoe(0.165, 0.013, 0.045, 0.011), shoe(0.19, 0.015, 0.022, 0.009)], 8));
  }

  if (s.legs === 'skirt') { // etak oyoqlar bilan birga suriladi
    const g = new THREE.CylinderGeometry(0.156, 0.225, 0.48, 24, 6, true).scale(1, 1, 0.84).translate(0, 0.76, -0.002), p = g.getAttribute('position');
    out.push(finish(g, Part.Bottom, Array.from({ length: p.count }, (_, i): Weight => {
      const t = clamp((0.93 - p.getY(i)) / 0.3, 0, 1) * 0.9, side = clamp(p.getX(i) / 0.2 + 0.5, 0, 1);
      return [['Hips', 1 - t], ['UpperLegL', t * side], ['UpperLegR', t * (1 - side)]];
    })));
  }
  if (s.phone) {
    const h = REST.get('HandR')!, e = REST.get('ForeArmR')!, down = h.clone().sub(e).normalize();
    out.push(rigid(Part.Dark, 'HandR', new THREE.BoxGeometry(0.009, 0.145, 0.07).translate(h.x + down.x * 0.09 - Math.sign(h.x) * 0.026, h.y + down.y * 0.09, h.z + 0.012)));
  }
  if (s.backpack) {
    out.push(rigid(Part.Pack, 'Chest', loft(Part.Pack, [ring(1.06, 0.115, 0.05, -0.165), ring(1.1, 0.135, 0.07, -0.17), ring(1.3, 0.13, 0.068, -0.165), ring(1.4, 0.1, 0.045, -0.15)], 12)));
    for (const x of [-1, 1]) out.push(rigid(Part.Pack, 'Chest', new THREE.TorusGeometry(0.115, 0.013, 5, 10, Math.PI).rotateY(-Math.PI / 2).scale(1, 1.25, 1.12).translate(x * 0.105, 1.29, 0.004)));
  }
  const g = mergeGeometries(out);
  if (!g) throw new Error('odam tanasi qismlari birlashmadi');
  cache.set(key, g);
  return g;
}
