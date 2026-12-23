/// <reference types="vite/client" />
// Shahar modelini yuklash: qatlamlar, yo'l belgilari, svetofor, daraxt va chiroqlar.
// GLB fayllar asl modellardan tools/optimize_city.mjs orqali tayyorlanadi.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import centerUrl from '../assets/game/center.glb?url';
import tashkentUrl from '../assets/game/tashkent.glb?url';
import { cityMaterials, fadeNear, glowTexture, LayerName, leafMaterial, loadTextures, night, shopMaterial, TEXTURE_COUNT, TILE } from './materials';
import { RoadNet, Signal, WALK_OFF } from './sim';
import { Collider, ColliderGrid, mulberry32 } from './util';

export const MAPS = {
  center: { name: 'Shahar markazi', url: centerUrl },
  tashkent: { name: 'Katta Toshkent', url: tashkentUrl },
};
export type MapId = keyof typeof MAPS;

/** GLB ichidagi `extras.city` ma'lumoti. */
export interface CityData {
  id: MapId; name: string; net: RoadNet;
  roadY: number; walkY: number;
  edge: [number, number, number, number];
  spawn: [number, number, number];
  water: [number, number] | null;
  grass: [number, number, number, number, number][];
  colliders: [number, number, number, number, number, number][];
  parked: [number, number, number][];
  trees: [number, number, number, number, number, number, number][]; // x, z, tana, toj y, radius, cho'ziqlik, rang
  lamps: [number, number, number, number][];
}
export interface ViewRange { far: number; detail: number; props: number; lod: number }
export interface City {
  data: CityData;
  grid: ColliderGrid;
  groundY: (x: number, z: number) => number;
  setSignals: (z: Signal, x: Signal) => void;
  /** Uzoq hududlarni o'chiradi, daraxt va chiroqlar LOD darajasini yangilaydi. */
  update: (x: number, z: number, view: ViewRange, force?: boolean) => void;
}

/** Bir xil buyumlar ro'yxati: faqat yaqindagilari InstancedMesh'ga yoziladi. */
class NearSet {
  readonly mesh: THREE.InstancedMesh;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, private readonly items: Float32Array, private readonly colors: Float32Array | null, scene: THREE.Scene, shadow: boolean) {
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length / 16));
    if (colors) this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(colors.length), 3);
    this.mesh.count = 0;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = shadow;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  update(x: number, z: number, r0: number, r1: number): void {
    const { items, mesh, colors } = this, out = mesh.instanceMatrix.array as Float32Array;
    let n = 0;
    for (let i = 0; i < items.length; i += 16) {
      const d = Math.hypot(items[i + 12] - x, items[i + 14] - z);
      if (d < r0 || d >= r1) continue;
      out.set(items.subarray(i, i + 16), n * 16);
      if (colors) (mesh.instanceColor!.array as Float32Array).set(colors.subarray((i / 16) * 3, (i / 16) * 3 + 3), n * 3);
      n++;
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, n * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
function matrices(n: number, f: (i: number, o: THREE.Object3D) => void): Float32Array {
  const out = new Float32Array(n * 16), o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
    f(i, o);
    o.updateMatrix();
    o.matrix.toArray(out, i * 16);
  }
  return out;
}

/** Daraxt toji: barg rasmli kartochkalar (birlik radius). Uzoqdagi daraxtlar uchun kartochkalar kam. */
function crownGeometry(cards: number, size: number, spread: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], v = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const far = cards < 4, a = far ? (i * Math.PI) / cards : i * 2.4, up = far ? 0 : 1 - (2 * (i + 0.5)) / cards, flat = Math.sqrt(1 - up * up);
    const S = far ? size : size * (0.8 + 0.4 * ((i * 0.618) % 1)), g = new THREE.PlaneGeometry(S, S), dir = new THREE.Vector3(Math.sin(a) * flat, up * 0.75, Math.cos(a) * flat);
    if (!far) g.rotateZ((i % 5) * 0.5 - 1); // bir xil barg naqshi takrorlanmasin
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.copy(dir).setY(dir.y * 0.7).normalize()));
    const out = far ? 0 : spread * (0.75 + 0.5 * ((i * 0.381) % 1));
    g.translate(dir.x * out, dir.y * out, dir.z * out);
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), cols = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).normalize();
      n.setXYZ(k, v.x * 0.8, v.y * 0.8 + 0.45, v.z * 0.8);
      cols.fill(0.5 + 0.5 * THREE.MathUtils.clamp((p.getY(k) + 0.9) / 1.5, 0, 1), k * 3, k * 3 + 3); // pastki barglar quyuqroq
    }
    n.needsUpdate = true;
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Yo'l belgilari: o'q chiziqlar, to'xtash chizig'i, zebra — bitta tekis mesh. */
function roadMarks(net: RoadNet, y: number, dashes: boolean, edge: CityData['edge']): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const rect = (x0: number, x1: number, z0: number, z1: number) => {
    const j = pos.length / 3;
    pos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
    idx.push(j, j + 2, j + 1, j, j + 3, j + 2);
  };
  // u — yo'l bo'ylab, v — ko'ndalang
  const put = (axis: 'x' | 'z', u0: number, u1: number, v0: number, v1: number) => (axis === 'x' ? rect(u0, u1, v0, v1) : rect(v0, v1, u0, u1));
  for (const axis of ['x', 'z'] as const) for (let r = 0; r < net.c.length; r++) {
    const c = net.c[r], hw = net.hw[r], wide = net.lanes[r].length > 1;
    for (let k = -1; k < net.c.length; k++) {
      const a = k < 0 ? (axis === 'x' ? edge[0] : edge[2]) + 10 : net.c[k] + net.hw[k] + 4.2;
      const b = k + 1 < net.c.length ? net.c[k + 1] - net.hw[k + 1] - 4.2 : net.c[k] + net.hw[k];
      if (b - a < 8) continue;
      if (dashes) {
        if (wide) for (const s of [-1, 1]) put(axis, a, b, c + s * 2 - 0.08, c + s * 2 + 0.08);
        for (let u = a; u + 2.6 < b; u += 6) for (const v of wide ? [-6.6, 6.6] : [0]) put(axis, u, u + 2.6, c + v - 0.07, c + v + 0.07);
      }
      // to'xtash chizig'i: o'ng tomonlama harakat
      const inner = wide ? 2.2 : 0.2;
      if (k + 1 < net.c.length) put(axis, b, b + 0.4, axis === 'x' ? c + inner : c - hw + 0.3, axis === 'x' ? c + hw - 0.3 : c - inner);
      if (k >= 0) put(axis, a - 0.4, a, axis === 'x' ? c - hw + 0.3 : c + inner, axis === 'x' ? c - inner : c + hw - 0.3);
    }
    for (let k = 0; k < net.c.length; k++) for (const s of [-1, 1]) {
      const u = net.c[k] + s * (net.hw[k] + WALK_OFF);
      if (u < net.min || u > net.max) continue;
      for (let v = -hw + 0.5; v < hw - 0.4; v += 1.2) put(axis, u - 1.3, u + 1.3, c + v, c + v + 0.6);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(pos.map(() => 0.72), 3));
  g.setIndex(idx);
  return g;
}

/** Shoh ko'chalar o'rtasidagi ko'kalamzor yo'lak (daraxtlar shu yerda turadi). */
const MEDIAN = 1.5;
function medians(net: RoadNet, y: number): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  net.c.forEach((c, r) => {
    if (net.lanes[r].length < 2) return;
    for (let k = 0; k + 1 < net.c.length; k++) {
      const a = net.c[k] + net.hw[k] + 4.6, b = net.c[k + 1] - net.hw[k + 1] - 4.6;
      for (const alongX of [true, false]) {
        const [w, d] = alongX ? [b - a, MEDIAN * 2] : [MEDIAN * 2, b - a], [x, z] = alongX ? [(a + b) / 2, c] : [c, (a + b) / 2];
        for (const [m, h, rgb] of [[0, 0.12, [0.45, 0.44, 0.4]], [0.25, 0.15, [0.13, 0.27, 0.08]]] as const) {
          const g = box(w - m * 2, h, d - m * 2, x, y + h / 2, z);
          g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(24).fill(rgb).flat(), 3));
          parts.push(g);
        }
      }
    }
  });
  const g = parts.length ? mergeGeometries(parts) : null;
  if (g) worldUV(g, TILE.grass);
  return g;
}

/** Tekis va devor qatlamlariga dunyo koordinatasidan uv beradi. */
function worldUV(g: THREE.BufferGeometry, tile: number): void {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const flat = ay > ax && ay > az;
    uv[i * 2] = (flat || az >= ax ? p.getX(i) : p.getZ(i)) / tile;
    uv[i * 2 + 1] = (flat ? p.getZ(i) : p.getY(i)) / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// ---- Binolar pardozi ----
const BRICKS = [[0.62, 0.33, 0.22], [0.72, 0.5, 0.33], [0.78, 0.66, 0.47], [0.5, 0.27, 0.2], [0.7, 0.6, 0.5]];
const PLASTER = [[0.78, 0.72, 0.6], [0.66, 0.68, 0.7], [0.8, 0.78, 0.74], [0.72, 0.6, 0.48], [0.6, 0.66, 0.62]];
interface Block { x0: number; x1: number; z0: number; z1: number; top: number; brick: number; panel: number; rgb: number[] }
/** Har binoga bitta devor turi: g'isht, beton panel yoki suvoq (balandligi va tasodifga qarab). */
function blocksOf(data: CityData): Block[] {
  const rnd = mulberry32(41);
  return data.colliders.filter((c) => c[5]).map(([x0, x1, z0, z1, top]) => {
    const r = rnd(), brick = r < (top < 14 ? 0.6 : 0.36), panel = !brick && r > (top < 14 ? 0.85 : 0.58), l = brick ? BRICKS : PLASTER;
    return { x0, x1, z0, z1, top, brick: brick ? 1 : 0, panel: panel ? 1 : 0, rgb: l[Math.floor(rnd() * l.length)] };
  });
}
/** Devor vertexlariga bino turini yozadi va rangini tabiiy tusga yaqinlashtiradi. */
function dressWalls(g: THREE.BufferGeometry, find: (x: number, z: number) => Block | undefined): void {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), old = g.getAttribute('color'), kind = new Float32Array(p.count * 2), col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    // nuqta normalga teskari ichkariga suriladi: burchakda qo'shni bino topilmaydi
    const b = find(p.getX(i) - n.getX(i) * 0.05, p.getZ(i) - n.getZ(i) * 0.05), wall = Math.abs(n.getY(i)) < 0.5;
    const c = [old.getX(i), old.getY(i), old.getZ(i)];
    if (b && wall && b.top > 6) {
      const lum = 0.55 + 0.75 * (c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1); // modeldagi yorqinlik farqi saqlanadi
      for (let k = 0; k < 3; k++) c[k] += (b.rgb[k] * lum - c[k]) * (b.brick ? 0.85 : 0.6);
    }
    if (b) kind.set([b.brick, b.panel], i * 2);
    col.set(c, i * 3);
  }
  g.setAttribute('kind', new THREE.BufferAttribute(kind, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
/** Ko'chaga qaragan binolarning birinchi qavatida vitrinalar. */
function shopfronts(blocks: Block[], net: RoadNet, y: number): THREE.BufferGeometry | null {
  const rnd = mulberry32(12), parts: THREE.BufferGeometry[] = [], H = 3.5, W = 3.5, D = 0.22;
  for (const b of blocks) {
    if (b.top < 9.5 || rnd() < 0.45) continue;
    let best = 12, face = -1;
    [b.x0, b.x1, b.z0, b.z1].forEach((v, f) => net.c.forEach((c, i) => {
      const d = f % 2 ? c - net.hw[i] - v : v - c - net.hw[i]; // devordan tashqaridagi yo'l chetigacha
      if (d > 0 && d < best) { best = d; face = f; }
    }));
    if (face < 0) continue;
    const alongX = face > 1, L = alongX ? b.x1 - b.x0 : b.z1 - b.z0, n = Math.min(8, Math.floor((L - 0.6) / W));
    if (n < 1) continue;
    const w = n * W, g = new THREE.BoxGeometry(w, H, D), uv = g.getAttribute('uv'), nor = g.getAttribute('normal'), col = new Float32Array(24 * 3).fill(1), start = Math.floor(rnd() * 4) / 4;
    for (let i = 0; i < 24; i++) {
      if (nor.getZ(i) > 0.5) uv.setX(i, start + uv.getX(i) * n * 0.25);
      else { uv.setXY(i, 0.003, 0.5); col.fill(nor.getY(i) > 0.5 ? 0.5 : 0.8, i * 3, i * 3 + 3); } // yon va ust tomoni: ustun rangi
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.rotateY([-Math.PI / 2, Math.PI / 2, Math.PI, 0][face]);
    const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2, o = D / 2 - 0.02;
    g.translate(face === 0 ? b.x0 - o : face === 1 ? b.x1 + o : mx, y + H / 2, face === 2 ? b.z0 - o : face === 3 ? b.z1 + o : mz);
    parts.push(g);
  }
  return parts.length ? mergeGeometries(parts) : null;
}
type Rect4 = [number, number, number, number];
const sideOf = (b: Block, f: number): Rect4 => (f > 1 ? [b.x0, b.x1, f === 2 ? b.z0 : b.z1, f === 2 ? b.z0 : b.z1] : [f ? b.x1 : b.x0, f ? b.x1 : b.x0, b.z0, b.z1]);
const NORMAL = [[-1, 0], [1, 0], [0, -1], [0, 1]];
/** Modelda derazasiz qolgan (bo'm-bo'sh) devorlarga derazalar: har katak uchun bitta mesh. */
function blankWindows(blocks: Block[], glass: THREE.BufferGeometry[], find: (x: number, z: number) => Block | undefined): THREE.BufferGeometry[] {
  const has = new Set<string>(), ids = new Map(blocks.map((b, i) => [b, i]));
  for (const g of glass) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      const nx = Math.round(n.getX(i)), nz = Math.round(n.getZ(i)), b = find(p.getX(i) - nx * 0.5, p.getZ(i) - nz * 0.5);
      if (b) has.add(`${ids.get(b)},${NORMAL.findIndex(([x, z]) => x === nx && z === nz)}`);
    }
  }
  const cells = new Map<string, { pos: number[]; nor: number[]; uv: number[]; idx: number[] }>(), rnd = mulberry32(8);
  blocks.forEach((b, i) => {
    if (b.top < 9.5) return;
    for (let f = 0; f < 4; f++) {
      if (has.has(`${i},${f}`)) continue;
      const [x0, x1, z0, z1] = sideOf(b, f), L = x1 - x0 + (z1 - z0), n = Math.floor((L - 1.6) / 3), [nx, nz] = NORMAL[f];
      if (n < 1 || find((x0 + x1) / 2 + nx * 0.6, (z0 + z1) / 2 + nz * 0.6)) continue; // boshqa binoga taqalgan devor
      const key = `${Math.floor(x0 / 60)},${Math.floor(z0 / 60)}`, c = cells.get(key) ?? { pos: [], nor: [], uv: [], idx: [] };
      cells.set(key, c);
      const bare = Math.floor(rnd() * n * 3); // ba'zi devorda bir ustun (zinapoya) derazasiz
      for (let k = 0; k < n; k++) for (let y = 1.4; y + 2 < b.top && k !== bare; y += 2.8) {
        const u = (k - (n - 1) / 2) * ((L - 1.2) / n), w = 0.75, o = c.pos.length / 3, mx = (x0 + x1) / 2 + nx * 0.03, mz = (z0 + z1) / 2 + nz * 0.03;
        for (const [du, dv] of [[-w, 0], [w, 0], [w, 1.4], [-w, 1.4]]) { // o'ngga yo'nalish: normalga nisbatan
          c.pos.push(mx + (u + du) * nz, y + dv, mz - (u + du) * nx);
          c.nor.push(nx, 0, nz);
          c.uv.push(((du / w + 1) / 2) * 2, dv / 1.4);
        }
        c.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
    }
  });
  return [...cells.values()].filter((c) => c.idx.length).map((c) => {
    const g = new THREE.BufferGeometry(), n = c.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(c.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(c.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n).fill([0.09, 0.14, 0.19]).flat(), 3));
    g.setIndex(c.idx);
    return g;
  });
}
/** Trotuar chetidagi bordyur toshlari. */
function curbs(net: RoadNet, roadY: number, walkY: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], W = 0.22, h = walkY + 0.02 - roadY + 0.1, y = walkY + 0.02 - h / 2;
  net.c.forEach((c, i) => {
    for (const s of [-1, 1]) {
      const u = c + s * (net.hw[i] + W / 2);
      if (u < net.min || u > net.max) continue;
      for (let k = 0; k + 1 < net.c.length; k++) {
        const a = net.c[k] + net.hw[k], b = net.c[k + 1] - net.hw[k + 1], L = b - a, m = (a + b) / 2;
        parts.push(box(W, h, L, u, y, m), box(L, h, W, m, y, u));
      }
    }
  });
  const g = mergeGeometries(parts)!;
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.56), 3));
  worldUV(g, 1.6);
  return g;
}

export async function loadCity(id: MapId, scene: THREE.Scene, relief: boolean, onProgress: (f: number) => void): Promise<City> {
  let model = 0, images = 0;
  const report = () => onProgress(model * 0.7 + (images / TEXTURE_COUNT) * 0.3);
  const [gltf, tex] = await Promise.all([
    new GLTFLoader().loadAsync(MAPS[id].url, (e) => { if (e.total) { model = Math.min(1, e.loaded / e.total); report(); } }),
    loadTextures(() => { images++; report(); }),
  ]);
  const data = gltf.scene.userData.city as CityData | undefined;
  if (!data) throw new Error('Shahar faylida ma\'lumot yo\'q (npm run models)');
  const { net, roadY, walkY } = data, mats = cityMaterials(tex, relief);
  const blocks = blocksOf(data), blockGrid = new Map<string, Block[]>(), cell = (x: number, z: number) => `${Math.floor(x / 24)},${Math.floor(z / 24)}`;
  for (const b of blocks) for (let x = Math.floor(b.x0 / 24); x <= Math.floor(b.x1 / 24); x++) for (let z = Math.floor(b.z0 / 24); z <= Math.floor(b.z1 / 24); z++) {
    const k = `${x},${z}`, l = blockGrid.get(k);
    if (l) l.push(b); else blockGrid.set(k, [b]);
  }
  const blockAt = (x: number, z: number) => blockGrid.get(cell(x, z))?.find((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);

  interface Chunk { mesh: THREE.Mesh; layer: LayerName; x: number; z: number; r: number }
  const chunks: Chunk[] = [];
  gltf.scene.updateMatrixWorld(true);
  const parts = [...gltf.scene.children];
  for (const g of blankWindows(blocks, parts.filter((o) => o.name.startsWith('glass')).map((o) => (o as THREE.Mesh).geometry), blockAt)) {
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    m.name = 'glass_extra';
    parts.push(m);
  }
  for (const o of parts) {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) continue;
    const layer = mesh.name.split('_')[0] as LayerName;
    (mesh.material as THREE.Material).dispose();
    mesh.material = mats[layer];
    if (TILE[layer]) worldUV(mesh.geometry, TILE[layer]);
    if (layer === 'solid') dressWalls(mesh.geometry, blockAt);
    mesh.receiveShadow = layer !== 'glass';
    mesh.castShadow = layer === 'solid' || layer === 'detail';
    mesh.matrixAutoUpdate = false;
    mesh.geometry.computeBoundingSphere();
    const s = mesh.geometry.boundingSphere!;
    if (layer === 'solid' || layer === 'glass' || layer === 'detail') chunks.push({ mesh, layer, x: s.center.x, z: s.center.z, r: s.radius });
    scene.add(mesh);
  }
  // shahar tashqarisidagi dala: ufqqacha davom etadi
  const field = new THREE.PlaneGeometry(6000, 6000, 1, 1).rotateX(-Math.PI / 2).translate(0, -0.75, 0);
  worldUV(field, TILE.ground);
  field.setAttribute('color', new THREE.Float32BufferAttribute(new Array(4).fill([0.17, 0.25, 0.1]).flat(), 3));
  const out = new THREE.Mesh(field, mats.ground);
  out.receiveShadow = false;
  scene.add(out);
  const marks = new THREE.Mesh(roadMarks(net, roadY + 0.012, !scene.getObjectByName('mark'), data.edge), mats.mark);
  marks.receiveShadow = true;
  scene.add(marks);
  const median = medians(net, roadY);
  if (median) {
    const m = new THREE.Mesh(median, mats.grass);
    m.receiveShadow = true;
    scene.add(m);
  }

  const edge = new THREE.Mesh(curbs(net, roadY, walkY), mats.detail);
  edge.receiveShadow = true;
  scene.add(edge);
  const shopMat = shopMaterial(tex), shopGeo = shopfronts(blocks, net, walkY);
  if (shopGeo) {
    const m = new THREE.Mesh(shopGeo, shopMat);
    m.receiveShadow = true;
    scene.add(m);
  }

  // ---- Daraxtlar: yaqinda ko'p bargli toj, uzoqda uch kartochka ----
  const T = data.trees, rnd = mulberry32(3);
  const turn = T.map(() => rnd() * 6.28);
  const crownM = matrices(T.length, (i, o) => { const [x, z, , y, r, sy] = T[i]; o.position.set(x, y, z); o.rotation.y = turn[i]; o.scale.set(r, r * sy, r); });
  const trunkM = matrices(T.length, (i, o) => { const [x, z, h, y, r] = T[i]; o.position.set(x, 0, z); o.scale.set(0.6 + r * 0.25, Math.min(h + 0.8, y), 0.6 + r * 0.25); });
  const tint = new Float32Array(T.length * 3), col = new THREE.Color();
  T.forEach((t, i) => { // rasm rangi asosiy, modeldagi rang tus beradi
    col.setHex(t[6]);
    col.multiplyScalar(1 / Math.max(col.r, col.g, col.b)).lerp(new THREE.Color(1, 1, 1), 0.45).multiplyScalar(1.05 + rnd() * 0.4).toArray(tint, i * 3);
  });
  const leaf = leafMaterial(tex);
  const bark = fadeNear(new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 1 }));
  const crownHi = new NearSet(crownGeometry(18, 1.5, 0.68), leaf, crownM, tint, scene, true);
  const crownLo = new NearSet(crownGeometry(3, 2.6, 0), leaf, crownM, tint, scene, false);
  const trunks = new NearSet(new THREE.CylinderGeometry(0.14, 0.22, 1, 7, 1, true).translate(0, 0.5, 0), bark, trunkM, null, scene, true);

  // ---- Ko'cha chiroqlari ----
  const lampM = matrices(data.lamps.length, (i, o) => { const [x, z, dx, dz] = data.lamps[i]; o.position.set(x, walkY, z); o.rotation.y = Math.atan2(dx, dz); });
  const metal = fadeNear(new THREE.MeshStandardMaterial({ color: 0x33383f, roughness: 0.45, metalness: 0.7 }));
  const lampHead = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, emissive: 0xffc98a, roughness: 0.4 });
  const pole = mergeGeometries([new THREE.CylinderGeometry(0.06, 0.1, 6, 6).translate(0, 3, 0).toNonIndexed(), box(0.08, 0.08, 1.7, 0, 5.95, 0.8).toNonIndexed(), box(0.34, 0.1, 0.7, 0, 5.98, 1.7).toNonIndexed()])!;
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffb870, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const lampPoles = new NearSet(pole, metal, lampM, null, scene, true);
  const lampHeads = new NearSet(box(0.28, 0.05, 0.6, 0, 5.92, 1.7), lampHead, lampM, null, scene, false);
  const lampGlow = new NearSet(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2).translate(0, 0.03, 1.9), glowMat, lampM, null, scene, false);
  lampGlow.mesh.renderOrder = 2;

  // ---- Svetoforlar: har yo'nalishga bittadan, zebra oldida o'ng tomonda ----
  const heads: { axis: 'x' | 'z'; x: number; z: number; h: number }[] = [];
  net.c.forEach((cx, i) => net.c.forEach((cz, j) => {
    for (const s of [-1, 1]) {
      const hx = net.hw[i], hz = net.hw[j]; // x — vertikal yo'l, z — gorizontal
      heads.push({ axis: 'x', x: cx - s * (hx + 3.6), z: cz + s * (hz + 0.6), h: s > 0 ? -Math.PI / 2 : Math.PI / 2 });
      heads.push({ axis: 'z', x: cx - s * (hx + 0.6), z: cz - s * (hz + 3.6), h: s > 0 ? Math.PI : 0 });
    }
  }));
  const inside = heads.filter((h) => h.x > net.min && h.x < net.max && h.z > net.min && h.z < net.max);
  const headM = (l: typeof heads) => matrices(l.length, (i, o) => { o.position.set(l[i].x, walkY, l[i].z); o.rotation.y = l[i].h; });
  const frame = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.09, 3.2, 6).translate(0, 1.6, 0).toNonIndexed(), box(0.42, 1.2, 0.3, 0, 3.7, 0).toNonIndexed(),
    ...[4.1, 3.72, 3.34].map((y) => box(0.34, 0.04, 0.2, 0, y + 0.17, 0.22).toNonIndexed()), box(0.3, 0.5, 0.18, 0, 2.3, 0.05).toNonIndexed(),
  ])!;
  const darkMat = fadeNear(new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.6, metalness: 0.3 }));
  const signalSets = [new NearSet(frame, darkMat, headM(inside), null, scene, true)];
  const LIT = { red: 0xff2a1f, yellow: 0xffb01f, green: 0x22ff66 }, OFF = { red: 0x2a0806, yellow: 0x2a1c04, green: 0x062410 };
  const lampMats: Record<string, THREE.MeshBasicMaterial> = {};
  for (const axis of ['x', 'z'] as const) {
    const m = headM(inside.filter((h) => h.axis === axis));
    (['red', 'yellow', 'green'] as const).forEach((c, k) => {
      const mat = (lampMats[axis + c] = new THREE.MeshBasicMaterial({ color: OFF[c], toneMapped: false }));
      signalSets.push(new NearSet(new THREE.CircleGeometry(0.13, 10).translate(0, 4.1 - k * 0.38, 0.16), mat, m, null, scene, false));
    });
    // piyodalar chirog'i: parallel yo'nalishga ruxsat (mashinalarga teskari)
    for (const c of ['walk', 'stop']) {
      const mat = (lampMats[axis + c] = new THREE.MeshBasicMaterial({ color: OFF.red, toneMapped: false }));
      signalSets.push(new NearSet(new THREE.CircleGeometry(0.09, 8).translate(0, c === 'stop' ? 2.42 : 2.18, 0.15), mat, m, null, scene, false));
    }
  }
  let last = '';
  const setSignals = (z: Signal, x: Signal) => {
    if (z + x === last) return;
    last = z + x;
    for (const [axis, s] of [['x', x], ['z', z]] as const) {
      for (const c of ['red', 'yellow', 'green'] as const) lampMats[axis + c].color.setHex(s === c ? LIT[c] : OFF[c]);
      lampMats[axis + 'walk'].color.setHex(s === 'red' ? LIT.green : OFF.green);
      lampMats[axis + 'stop'].color.setHex(s === 'red' ? OFF.red : LIT.red);
    }
  };
  setSignals('green', 'red');

  // ---- To'siqlar ----
  const post = (x: number, z: number, r: number, top: number): Collider => ({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, top, wall: false });
  const [ex0, ex1, ez0, ez1] = data.edge, F = 400;
  const border = (minX: number, maxX: number, minZ: number, maxZ: number): Collider => ({ minX, maxX, minZ, maxZ, top: 99, wall: false });
  const grid = new ColliderGrid([
    ...data.colliders.map(([minX, maxX, minZ, maxZ, top, wall]): Collider => ({ minX, maxX, minZ, maxZ, top, wall: !!wall })),
    ...T.map((t) => post(t[0], t[1], 0.25, 3)),
    ...data.lamps.map((l) => post(l[0], l[1], 0.12, 5)),
    ...inside.map((h) => post(h.x, h.z, 0.1, 4)),
    border(ex0 - F, ex0 + 1, ez0 - F, ez1 + F), border(ex1 - 1, ex1 + F, ez0 - F, ez1 + F),
    border(ex0 - F, ex1 + F, ez0 - F, ez0 + 1), border(ex0 - F, ex1 + F, ez1 - 1, ez1 + F),
  ]);
  const onRoad = (v: number) => net.c.some((c, i) => Math.abs(v - c) <= net.hw[i]);
  const paved = (v: number) => v >= net.min && v <= net.max;
  const groundY = (x: number, z: number): number => {
    if (onRoad(x) || onRoad(z)) return roadY;
    if (!paved(x) || !paved(z)) return data.id === 'tashkent' ? 0 : roadY;
    for (const g of data.grass) if (x > g[0] && x < g[1] && z > g[2] && z < g[3]) return g[4];
    return walkY;
  };

  let ux = Infinity, uz = 0;
  const update = (x: number, z: number, v: ViewRange, force = false) => {
    glowMat.opacity = night.value * 0.32;
    shopMat.emissiveIntensity = 0.12 + night.value * 0.75;
    lampHead.emissiveIntensity = 0.15 + night.value * 3.2;
    lampGlow.mesh.visible = night.value > 0.02 && lampGlow.mesh.count > 0;
    if (!force && Math.hypot(x - ux, z - uz) < 6) return;
    ux = x; uz = z;
    for (const c of chunks) {
      const d = Math.hypot(c.x - x, c.z - z) - c.r;
      c.mesh.visible = d < (c.layer === 'detail' ? v.detail : v.far);
      if (c.layer !== 'glass') c.mesh.castShadow = d < 130;
    }
    crownHi.update(x, z, 0, v.lod);
    crownLo.update(x, z, v.lod, v.props * 2);
    trunks.update(x, z, 0, v.props);
    lampPoles.update(x, z, 0, v.props);
    lampHeads.update(x, z, 0, v.props * 1.5);
    lampGlow.update(x, z, 0, v.props);
    for (const s of signalSets) s.update(x, z, 0, v.props * 1.2);
  };
  return { data, grid, groundY, setSignals, update };
}
