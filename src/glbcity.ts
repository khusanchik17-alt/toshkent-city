/// <reference types="vite/client" />
// Shahar modelini yuklash: qatlamlar, yo'l belgilari, svetofor, daraxt va chiroqlar.
// GLB fayllar asl modellardan tools/optimize_city.mjs orqali tayyorlanadi.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import centerUrl from '../assets/game/center.glb?url';
import tashkentUrl from '../assets/game/tashkent.glb?url';
import { fadeNear, cityMaterials, glowTexture, LayerName, night, TILE } from './materials';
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

/** Barg to'plamlaridan iborat notekis toj (birlik radius). */
function crownGeometry(lobes: number, detail: number): THREE.BufferGeometry {
  const rnd = mulberry32(5), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < lobes; i++) {
    const a = i * 2.4, up = lobes > 1 ? (i / (lobes - 1)) * 1.1 - 0.55 : 0, r = lobes > 1 ? 0.62 - Math.abs(up) * 0.2 : 1;
    const out = lobes > 1 ? 0.45 * Math.cos(up * 1.4) : 0;
    const g = new THREE.IcosahedronGeometry(r, detail), p = g.getAttribute('position');
    const jitter = new Map<string, number>();
    const cols = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      const key = [p.getX(k), p.getY(k), p.getZ(k)].map((v) => v.toFixed(3)).join();
      if (!jitter.has(key)) jitter.set(key, 0.86 + rnd() * 0.28);
      const j = jitter.get(key)!;
      p.setXYZ(k, p.getX(k) * j + Math.cos(a) * out, p.getY(k) * j + up, p.getZ(k) * j + Math.sin(a) * out);
      const shade = 0.62 + 0.38 * THREE.MathUtils.clamp((p.getY(k) + 0.9) / 1.6, 0, 1) + (rnd() - 0.5) * 0.08; // pastki barglar quyuqroq
      cols.set([shade, shade, shade * 0.92], k * 3);
    }
    g.computeVertexNormals();
    // normallar qisman tojdan tashqariga: yumshoq, "bargli" yoritish
    const n = g.getAttribute('normal'), v = new THREE.Vector3();
    for (let k = 0; k < p.count; k++) {
      v.set(p.getX(k), p.getY(k), p.getZ(k)).normalize().multiplyScalar(1.4);
      v.set(n.getX(k) + v.x, n.getY(k) + v.y, n.getZ(k) + v.z).normalize();
      n.setXYZ(k, v.x, v.y, v.z);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.deleteAttribute('uv');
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

export async function loadCity(id: MapId, scene: THREE.Scene, onProgress: (f: number) => void): Promise<City> {
  const gltf = await new GLTFLoader().loadAsync(MAPS[id].url, (e) => e.total && onProgress(Math.min(1, e.loaded / e.total)));
  const data = gltf.scene.userData.city as CityData | undefined;
  if (!data) throw new Error('Shahar faylida ma\'lumot yo\'q (npm run models)');
  const { net, roadY, walkY } = data, mats = cityMaterials();

  interface Chunk { mesh: THREE.Mesh; layer: LayerName; x: number; z: number; r: number }
  const chunks: Chunk[] = [];
  gltf.scene.updateMatrixWorld(true);
  for (const o of [...gltf.scene.children]) {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) continue;
    const layer = mesh.name.split('_')[0] as LayerName;
    (mesh.material as THREE.Material).dispose();
    mesh.material = mats[layer];
    if (TILE[layer]) worldUV(mesh.geometry, TILE[layer]);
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

  // ---- Daraxtlar: yaqinda ko'p qirrali toj, uzoqda sodda ----
  const T = data.trees, rnd = mulberry32(3);
  const turn = T.map(() => rnd() * 6.28);
  const crownM = matrices(T.length, (i, o) => { const [x, z, , y, r, sy] = T[i]; o.position.set(x, y, z); o.rotation.y = turn[i]; o.scale.set(r, r * sy, r); });
  const trunkM = matrices(T.length, (i, o) => { const [x, z, h, y, r] = T[i]; o.position.set(x, 0, z); o.scale.set(0.6 + r * 0.25, Math.min(h + 0.8, y), 0.6 + r * 0.25); });
  const tint = new Float32Array(T.length * 3), col = new THREE.Color();
  T.forEach((t, i) => col.setHex(t[6]).multiplyScalar(1.15 + rnd() * 0.3).toArray(tint, i * 3));
  const leaf = fadeNear(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  const bark = fadeNear(new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 1 }));
  const crownHi = new NearSet(crownGeometry(6, 1), leaf, crownM, tint, scene, true);
  const crownLo = new NearSet(crownGeometry(1, 1), leaf, crownM, tint, scene, false);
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
