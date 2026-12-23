// Mashinalar: har tur uchun 3D kuzov (ichi oynali, chiroqli), bitta InstancedMesh bilan chiziladi
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glowTexture, night } from './materials';
import type { CarSpec, SimCar } from './sim';
import { damp } from './util';

export type Kind = 'sedan' | 'taxi' | 'sports' | 'suv' | 'van' | 'bus' | 'truck' | 'hatchback' | 'byd' | 'mercedes';
/** Tur nomi (Toshkent ko‘chalarida uchraydigan modellarga mos). */
export const KIND_NAMES: Record<Kind, string> = {
  sedan: 'Chevrolet Cobalt', taxi: 'Gentra (taksi)', sports: 'BMW', suv: 'Chevrolet Tracker',
  van: 'Damas', bus: 'Avtobus', truck: 'Yuk mashinasi', hatchback: 'Chevrolet Nexia',
  byd: 'BYD', mercedes: 'Mercedes-Benz',
};

/** Sirt turi: shader shu qiymatga qarab bo'yoq, oyna yoki chiroq qiladi. */
const enum Surf { Trim, Paint, Glass, Head, Tail }
type Pt2 = [number, number]; // [uzunlik bo'yicha z, balandlik y]

interface Shape {
  len: number; w: number; r: number; // uzunlik, kenglik, g'ildirak radiusi
  axles: [number, number];
  body: Pt2[]; // yon profil (tepa chizig'i, orqadan oldinga)
  sill: number;
  cabin: Pt2[]; // salon trapetsiyasi: orqa-past, orqa-tepa, old-tepa, old-past
  pillars: number[]; // ustunlar z koordinatasi
  roofW: number; // tomning torayishi
  max: number; acc: number; grip: number;
  colors: number[];
}
const PAINTS = [0xb3262b, 0x1f4e9c, 0xe8e8ea, 0x24262b, 0x8b929c, 0x2f7d4f, 0xf2f2ee, 0x6b1f2a, 0x35516e, 0xc9b48a];
const S = (len: number, w: number, r: number, axles: [number, number], sill: number, body: Pt2[], cabin: Pt2[], pillars: number[], roofW: number, max: number, acc: number, grip: number, colors = PAINTS): Shape =>
  ({ len, w, r, axles, sill, body, cabin, pillars, roofW, max, acc, grip, colors });

const SHAPES: Record<Kind, Shape> = {
  sedan: S(4.7, 1.82, 0.33, [-1.38, 1.42], 0.24, [[-2.33, 0.5], [-2.3, 0.86], [-2.1, 0.97], [-1.5, 1.0], [0.95, 0.95], [1.9, 0.8], [2.26, 0.66], [2.33, 0.46]], [[-1.65, 0.97], [-0.95, 1.42], [0.3, 1.43], [1.15, 0.93]], [-0.3], 0.8, 42, 8, 8.5),
  taxi: S(4.7, 1.82, 0.33, [-1.38, 1.42], 0.24, [[-2.33, 0.5], [-2.3, 0.86], [-2.1, 0.97], [-1.5, 1.0], [0.95, 0.95], [1.9, 0.8], [2.26, 0.66], [2.33, 0.46]], [[-1.65, 0.97], [-0.95, 1.42], [0.3, 1.43], [1.15, 0.93]], [-0.3], 0.8, 42, 8, 8.5, [0xf2b705]),
  sports: S(4.5, 1.92, 0.34, [-1.3, 1.36], 0.18, [[-2.22, 0.5], [-2.24, 0.88], [-1.9, 0.98], [-1.2, 0.92], [0.7, 0.8], [1.7, 0.68], [2.12, 0.54], [2.24, 0.36]], [[-1.5, 0.93], [-0.55, 1.2], [0.05, 1.21], [0.98, 0.79]], [-0.35], 0.76, 58, 13, 11, [0xd01f1f, 0xf29b0c, 0x1573d6, 0xf4f4f4, 0x111216]),
  suv: S(4.8, 1.96, 0.39, [-1.42, 1.45], 0.36, [[-2.36, 0.6], [-2.38, 1.06], [-2.24, 1.16], [0.9, 1.13], [1.85, 1.04], [2.3, 0.9], [2.38, 0.55]], [[-2.2, 1.14], [-1.95, 1.74], [0.15, 1.77], [0.98, 1.12]], [-1.2, -0.15], 0.83, 44, 8, 7.8),
  van: S(5.3, 1.98, 0.36, [-1.55, 1.75], 0.32, [[-2.62, 0.5], [-2.64, 1.2], [-2.6, 1.28], [1.5, 1.26], [2.25, 1.05], [2.58, 0.84], [2.64, 0.5]], [[-2.55, 1.26], [-2.45, 2.12], [1.0, 2.14], [1.85, 1.18]], [-1.3, 0.05], 0.88, 36, 5.5, 7, [0xf0f0ee, 0x8b929c, 0x2b5c8f, 0xd8d2c0]),
  hatchback: S(4.1, 1.76, 0.32, [-1.25, 1.27], 0.24, [[-2.02, 0.5], [-2.04, 0.9], [-1.96, 1.02], [0.75, 0.96], [1.6, 0.83], [1.96, 0.68], [2.04, 0.46]], [[-1.96, 1.0], [-1.45, 1.47], [0.15, 1.49], [0.98, 0.94]], [-0.55], 0.8, 40, 7.5, 8.5),
  bus: S(8.6, 2.36, 0.46, [-2.6, 2.75], 0.36, [[-4.28, 0.5], [-4.3, 1.22], [-4.28, 1.3], [4.22, 1.3], [4.3, 1.2], [4.3, 0.5]], [[-4.26, 1.29], [-4.2, 2.82], [4.05, 2.84], [4.22, 1.29]], [-2.9, -1.5, -0.1, 1.3, 2.7], 0.96, 28, 4, 6, [0x1f7a4d, 0x2563b0, 0xc8d0d4]),
  truck: S(7.4, 2.3, 0.48, [-2.2, 2.45], 0.5, [[-3.66, 0.66], [-3.66, 0.98], [1.5, 0.98], [1.6, 1.42], [3.5, 1.4], [3.66, 1.16], [3.68, 0.55]], [[1.62, 1.4], [1.72, 2.42], [2.95, 2.44], [3.52, 1.38]], [2.05], 0.92, 30, 4.5, 6, [0xb3262b, 0x2563b0, 0xe8e8ea, 0xd98a1f]),
  // BYD: past, yopiq, keng tom oynali EV sedan
  byd: S(4.9, 1.88, 0.34, [-1.45, 1.5], 0.2, [[-2.44, 0.48], [-2.42, 0.84], [-2.2, 0.94], [-1.4, 0.98], [1.1, 0.97], [2.1, 0.82], [2.42, 0.6], [2.45, 0.42]], [[-1.75, 0.97], [-1.05, 1.4], [0.45, 1.41], [1.35, 0.96]], [-0.3], 0.82, 52, 10, 11, [0xc0c6cc, 0x2b3a52, 0x8fa3b8, 0x111216, 0x4a6a8a]),
  // Mercedes-Benz: uzun, nafis, katta panjarali sedan
  mercedes: S(5.0, 1.9, 0.34, [-1.5, 1.55], 0.22, [[-2.48, 0.48], [-2.46, 0.88], [-2.26, 0.98], [-1.6, 1.0], [1.2, 0.99], [2.15, 0.84], [2.48, 0.62], [2.5, 0.42]], [[-1.85, 0.99], [-1.1, 1.44], [0.5, 1.44], [1.45, 0.98]], [-0.3], 0.82, 48, 9.5, 10, [0x101114, 0xf2f2f0, 0xc0c6cc, 0x1f3a6e, 0x6b1f2a]),
};
export const KINDS = Object.keys(SHAPES) as Kind[];
export const CAR_SPECS: CarSpec[] = KINDS.map((k, kind) => ({ len: SHAPES[k].len, kind }));
export const statsOf = (c: SimCar): Shape => SHAPES[KINDS[c.kind]];

/** Yon profildan kuzov: yon tomonlar x=±w/2, qirralar yumaloqlangan. */
function extrude(shape: THREE.Shape, width: number, bevel: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 7 });
  // shakl (z, y) -> dunyo: x' = z bo'lgani uchun (a, b, c) -> (c, b, a)
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getZ(i) - (width - bevel * 2) / 2, p.getY(i), p.getX(i));
  // o'qlar almashdi: uchburchak yo'nalishi tiklanadi
  for (let i = 0; i < p.count; i += 3) {
    const a = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)], b = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)];
    p.setXYZ(i + 1, b[0], b[1], b[2]);
    p.setXYZ(i + 2, a[0], a[1], a[2]);
  }
  g.deleteAttribute('uv');
  g.clearGroups();
  return g;
}
const poly = (pts: Pt2[]) => { const s = new THREE.Shape(); pts.forEach(([a, b], i) => (i ? s.lineTo(a, b) : s.moveTo(a, b))); s.closePath(); return s; };
const lerp2 = (a: Pt2, b: Pt2, t: number): Pt2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function paintAs(g: THREE.BufferGeometry, surf: Surf, color: number): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  src.deleteAttribute('uv');
  const n = src.getAttribute('position').count, c = new THREE.Color(color), col = new Float32Array(n * 3), sf = new Float32Array(n).fill(surf);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  src.setAttribute('color', new THREE.BufferAttribute(col, 3));
  src.setAttribute('surf', new THREE.BufferAttribute(sf, 1));
  return src;
}

function buildBody(kind: Kind): THREE.BufferGeometry {
  const s = SHAPES[kind], parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, surf: Surf, color = 0xffffff) => parts.push(paintAs(g, surf, color));
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, surf: Surf, color?: number) => add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), surf, color);
  const half = s.len / 2;

  // pastki kuzov, g'ildirak arkalari bilan
  const sh = new THREE.Shape();
  s.body.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
  const front = s.body[s.body.length - 1][0], back = s.body[0][0];
  sh.lineTo(front - 0.08, s.sill);
  for (const a of [s.axles[1], s.axles[0]]) {
    const R = s.r + 0.07, dy = s.r - s.sill, w = Math.sqrt(Math.max(0.01, R * R - dy * dy));
    sh.lineTo(a + w, s.sill);
    sh.absarc(a, s.r, R, Math.atan2(-dy, w), Math.PI - Math.atan2(-dy, w), false);
  }
  sh.lineTo(back + 0.08, s.sill);
  sh.closePath();
  add(extrude(sh, s.w, 0.05), Surf.Paint);
  // arka ichi va tag qismi
  box(s.w - 0.5, 0.35, s.len - 0.7, 0, s.sill + 0.24, 0, Surf.Trim, 0x0b0c0e);
  for (const x of [-1, 1]) box(0.05, 0.09, s.axles[1] - s.axles[0] - s.r * 2 - 0.2, x * (s.w / 2 - 0.01), s.sill + 0.06, (s.axles[0] + s.axles[1]) / 2, Surf.Trim, 0x15161a);

  // salon: oynali hajm, ustida tom va ustunlar
  const [rb, rt, ft, fb] = s.cabin, cw = s.w - 0.12;
  add(extrude(poly(s.cabin), cw, 0.03), Surf.Glass, 0x10161d);
  const roof: Pt2[] = [lerp2(rt, rb, 0.1), [rt[0] + 0.05, rt[1] + 0.045], [ft[0] - 0.05, ft[1] + 0.045], lerp2(ft, fb, 0.1)];
  add(extrude(poly(roof), cw + 0.02, 0.03), Surf.Paint);
  const strut = (a: Pt2, b: Pt2, t: number) => {
    for (const x of [-1, 1]) add(extrude(poly([[a[0] - t, a[1]], [b[0] - t, b[1]], [b[0] + t, b[1]], [a[0] + t, a[1]]]), 0.05, 0).translate(x * (cw / 2 - 0.012), 0, 0), Surf.Paint);
  };
  strut([rb[0] + 0.05, rb[1]], [rt[0] + 0.04, rt[1]], 0.07);
  strut([fb[0] - 0.05, fb[1]], [ft[0] - 0.04, ft[1]], 0.045);
  for (const z of s.pillars) strut([z, rb[1]], [z, rt[1]], 0.04);
  if (kind === 'van') for (const x of [-1, 1]) box(0.04, 0.8, 2.2, x * (cw / 2 - 0.05), 1.7, -1.4, Surf.Paint); // yuk bo'limi oynasiz

  // salon toraygan: beldan tepasi ichkariga og'adi; old va orqa burchaklar yumaloqlanadi
  const belt = Math.min(rb[1], fb[1]), top = Math.max(rt[1], ft[1]);
  for (const g of parts) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const t = THREE.MathUtils.clamp((p.getY(i) - belt) / (top - belt), 0, 1), e = Math.abs(p.getZ(i)) / half;
      p.setX(i, p.getX(i) * (1 - (1 - s.roofW) * t) * (1 - 0.13 * Math.max(0, (e - 0.62) / 0.38) ** 2));
    }
  }

  // chiroqlar, bamper, panjara, raqam, oynachalar
  const tall = kind === 'bus' || kind === 'truck' || kind === 'van';
  const fy = tall ? 0.78 : s.body[s.body.length - 2][1] - 0.02, ry = tall ? 0.95 : s.body[1][1] - 0.08;
  for (const x of [-1, 1]) {
    box(0.36, 0.13, 0.12, x * s.w * 0.32, fy, half - 0.09, Surf.Head, 0xf4f6ff);
    box(kind === 'sports' ? 0.5 : 0.3, 0.13, 0.08, x * s.w * (kind === 'sports' ? 0.27 : 0.33), ry, -half + 0.05, Surf.Tail, 0x9a1010);
    box(0.16, 0.12, 0.1, x * (s.w / 2 + 0.06), fb[1] + 0.12, fb[0] - 0.12, Surf.Paint);
    for (const z of [-0.45, 0.45]) if (!tall) box(0.03, 0.03, 0.16, x * (s.w / 2), 0.8, z - 0.25, Surf.Trim, 0x9aa0a8);
    for (const z of kind === 'bus' ? [3.3, -0.4] : [s.pillars[0] + 0.02]) box(0.012, 0.55, 0.02, x * (s.w / 2 + 0.002), 0.68, z, Surf.Trim, 0x0b0c0e); // eshik choki
  }
  box(s.w * 0.44, 0.15, 0.06, 0, fy - 0.02, half - 0.02, Surf.Trim, 0x0d0e11);
  box(s.w * 0.82, 0.12, 0.1, 0, s.sill + 0.13, half - 0.05, Surf.Trim, 0x1a1c20);
  box(s.w * 0.82, 0.12, 0.1, 0, s.sill + 0.13, -half + 0.05, Surf.Trim, 0x1a1c20);
  box(0.46, 0.11, 0.03, 0, s.sill + 0.24, half + 0.005, Surf.Trim, 0xf0f0f0);
  box(0.46, 0.11, 0.03, 0, ry - 0.2, -half - 0.005, Surf.Trim, 0xf0f0f0);

  if (kind === 'taxi') {
    box(0.62, 0.16, 0.22, 0, 1.55, -0.3, Surf.Head, 0xffd95e);
    for (const x of [-1, 1]) for (let k = 0; k < 10; k++) box(0.012, 0.07, 0.13, x * (s.w / 2 + 0.004), 0.72 + (k % 2) * 0.07, -1.0 + k * 0.2, Surf.Trim, 0x111111);
  }
  if (kind === 'sports') { box(1.5, 0.04, 0.26, 0, 1.12, -2.02, Surf.Trim, 0x111216); for (const x of [-0.6, 0.6]) box(0.05, 0.18, 0.12, x, 1.03, -2.0, Surf.Trim, 0x111216); }
  if (kind === 'suv') for (const x of [-0.72, 0.72]) box(0.05, 0.06, 1.9, x, 1.83, -0.9, Surf.Trim, 0x2a2d32);
  if (kind === 'truck') { box(2.3, 2.1, 5.0, 0, 2.05, -1.14, Surf.Trim, 0xe4e4df); box(2.34, 0.08, 5.04, 0, 1.02, -1.14, Surf.Trim, 0x6a6e74); box(0.03, 1.9, 0.03, 0, 2.05, -3.65, Surf.Trim, 0x55585e); }
  if (kind === 'bus') { box(1.5, 0.24, 0.06, 0, 2.62, 4.2, Surf.Head, 0xffb347); box(1.6, 0.22, 2.4, 0, 2.98, -1.6, Surf.Trim, 0xb8bcc0); for (const z of [3.3, -0.4]) box(0.03, 1.9, 1.0, s.w / 2, 1.45, z, Surf.Glass, 0x141b22); }

  const g = mergeGeometries(parts)!;
  g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
  return toCreasedNormals(g, 0.62);
}

/** Uzoqdagi mashina: asl modeldagidek sodda shakl. */
function buildFar(kind: Kind): THREE.BufferGeometry {
  const s = SHAPES[kind], parts: THREE.BufferGeometry[] = [], half = s.len / 2, belt = s.cabin[0][1];
  parts.push(paintAs(new THREE.BoxGeometry(s.w, belt - s.sill, s.len).translate(0, (belt + s.sill) / 2, 0), Surf.Paint, 0xffffff));
  parts.push(paintAs(extrude(poly(s.cabin), s.w * 0.88, 0), Surf.Glass, 0x10161d));
  const [, rt, ft] = s.cabin;
  parts.push(paintAs(new THREE.BoxGeometry(s.w * 0.85, 0.06, ft[0] - rt[0]).translate(0, rt[1] + 0.03, (ft[0] + rt[0]) / 2), Surf.Paint, 0xffffff));
  if (kind === 'truck') parts.push(paintAs(new THREE.BoxGeometry(2.3, 2.1, 5).translate(0, 2.05, -1.14), Surf.Trim, 0xe4e4df));
  parts.push(paintAs(new THREE.BoxGeometry(s.w * 0.9, 0.12, 0.05).translate(0, 0.7, half), Surf.Head, 0xf4f6ff));
  parts.push(paintAs(new THREE.BoxGeometry(s.w * 0.9, 0.12, 0.05).translate(0, 0.85, -half), Surf.Tail, 0x9a1010));
  for (const z of s.axles) parts.push(paintAs(new THREE.BoxGeometry(s.w, s.r * 2, s.r * 1.8).translate(0, s.r, z), Surf.Trim, 0x101114));
  for (const g of parts) g.computeVertexNormals();
  return mergeGeometries(parts)!;
}

/** Shina va kegayli disk (birlik radius, kenglik 1). */
function wheelGeometry(): THREE.BufferGeometry {
  const parts = [paintAs(new THREE.CylinderGeometry(1, 1, 1, 18, 1), Surf.Trim, 0x121315), paintAs(new THREE.CylinderGeometry(0.66, 0.66, 1.03, 14, 1), Surf.Trim, 0x3c4046)];
  for (let k = 0; k < 5; k++) parts.push(paintAs(new THREE.BoxGeometry(0.17, 1.08, 1.22).rotateY((k * Math.PI) / 5), Surf.Trim, 0xb9bec6));
  parts.push(paintAs(new THREE.CylinderGeometry(0.16, 0.16, 1.12, 8), Surf.Trim, 0x2a2c30));
  return mergeGeometries(parts)!.rotateZ(Math.PI / 2);
}

/** Bo'yoq rangi har nusxada, qolgan qismlar o'z rangida; faralar tunda, stop-chiroq tormozda yonadi. */
function carMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.25 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float surf; attribute float brake; varying float vSurf; varying float vBrake;')
      .replace('#include <color_vertex>', `vColor = color; vSurf = surf; vBrake = brake;
        #ifdef USE_INSTANCING_COLOR
          if (surf > 0.5 && surf < 1.5) vColor *= instanceColor.rgb;
        #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSurf; varying float vBrake; uniform float uNight;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf < 0.5 ? 0.7 : vSurf < 1.5 ? 0.28 : 0.08;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf < 0.5 ? 0.15 : vSurf < 1.5 ? 0.35 : vSurf < 2.5 ? 0.6 : 0.1;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vSurf > 3.5) totalEmissiveRadiance += vec3(1.0, 0.05, 0.03) * (uNight * 0.7 + vBrake * 2.2);
        else if (vSurf > 2.5) totalEmissiveRadiance += vColor * (0.15 + uNight * 2.6);`);
  };
  return m;
}

export interface CarPose { y: number; pitch: number; roll: number; steer: number; spin: number }

/** Barcha mashinalar: tur boshiga 2 ta (yaqin/uzoq) + g'ildirak + fara dog'i chizish buyrug'i. */
export class Fleet {
  readonly poses: CarPose[];
  private readonly near: THREE.InstancedMesh[] = [];
  private readonly far: THREE.InstancedMesh[] = [];
  private readonly wheels: THREE.InstancedMesh;
  private readonly beams: THREE.InstancedMesh;
  private readonly tint: THREE.Color[];
  private readonly beamMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, private readonly cars: SimCar[], rnd: () => number) {
    const n = cars.length, mat = carMaterial();
    this.poses = cars.map(() => ({ y: 0, pitch: 0, roll: 0, steer: 0, spin: 0 }));
    this.tint = cars.map((c) => { const l = SHAPES[KINDS[c.kind]].colors; return new THREE.Color(l[Math.floor(rnd() * l.length)]); });
    const make = (geo: THREE.BufferGeometry, count: number, shadow: boolean) => {
      geo.setAttribute('brake', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.setColorAt(0, new THREE.Color(1, 1, 1)); // instanceColor buferi
      im.castShadow = shadow;
      im.receiveShadow = shadow;
      im.frustumCulled = false;
      scene.add(im);
      return im;
    };
    KINDS.forEach((k, i) => {
      const count = Math.max(1, cars.filter((c) => c.kind === i).length);
      this.near.push(make(buildBody(k), count, true));
      this.far.push(make(buildFar(k), count, false));
    });
    this.wheels = make(wheelGeometry(), n * 4, true);
    this.beamMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xfff0d0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(6, 15).rotateX(-Math.PI / 2), this.beamMat, n);
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 3;
    scene.add(this.beams);
  }

  update(dt: number, x: number, z: number, range: number, lod: number, groundY: (x: number, z: number) => number, playerSpeed: number): void {
    const body = new THREE.Matrix4(), part = new THREE.Matrix4(), e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const nn = KINDS.map(() => 0), nf = KINDS.map(() => 0);
    let w = 0, b = 0;
    this.cars.forEach((c, i) => {
      const s = SHAPES[KINDS[c.kind]], p = this.poses[i];
      p.spin += ((c.ai === 'player' ? playerSpeed : c.v) * dt) / s.r;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d > range) { p.y = groundY(c.x, c.z); return; }
      p.y += (groundY(c.x, c.z) - p.y) * damp(12, dt);
      const im = d < lod ? this.near[c.kind] : this.far[c.kind], k = d < lod ? nn[c.kind]++ : nf[c.kind]++;
      body.compose(v.set(c.x, p.y, c.z), q.setFromEuler(e.set(p.pitch, c.h, p.roll)), one);
      im.setMatrixAt(k, body);
      im.setColorAt(k, this.tint[i]);
      (im.geometry.getAttribute('brake') as THREE.InstancedBufferAttribute).setX(k, c.ai !== 'parked' && c.brake ? 1 : 0);
      if (c.ai !== 'parked' && night.value > 0.02) {
        part.makeTranslation(Math.sin(c.h) * (s.len / 2 + 6), 0.03, Math.cos(c.h) * (s.len / 2 + 6));
        body.compose(v.set(c.x, p.y, c.z), q.setFromEuler(e.set(0, c.h, 0)), one);
        this.beams.setMatrixAt(b++, part.multiply(body));
      }
      if (d >= lod) return;
      // g'ildiraklar yerda qoladi: kuzov og'ishi ularga ta'sir qilmaydi
      body.compose(v.set(c.x, p.y, c.z), q.setFromEuler(e.set(0, c.h, 0)), one);
      for (const [a, axle] of s.axles.entries()) for (const side of [-1, 1]) {
        part.compose(v.set(side * (s.w / 2 - 0.13), s.r, axle), q.setFromEuler(e.set(p.spin, a ? p.steer : 0, 0)), new THREE.Vector3(0.24, s.r, s.r));
        this.wheels.setMatrixAt(w++, part.premultiply(body));
      }
    });
    const done = (im: THREE.InstancedMesh, count: number) => {
      im.count = count;
      im.visible = count > 0;
      if (!count) return;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      const br = im.geometry.getAttribute('brake');
      if (br) br.needsUpdate = true;
    };
    this.near.forEach((im, k) => done(im, nn[k]));
    this.far.forEach((im, k) => done(im, nf[k]));
    done(this.wheels, w);
    done(this.beams, b);
    this.beamMat.opacity = night.value * 0.3;
  }
}
