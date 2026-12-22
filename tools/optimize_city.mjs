/**
 * Asl shahar modellarini o'yin uchun tayyorlaydi (npm run models):
 *   assets/models/open_city.glb -> assets/game/center.glb
 *   assets/models/city.glb      -> assets/game/tashkent.glb
 *
 * Asl fayllar o'zgarmaydi. Minglab mayda mesh o'rniga hududlarga bo'lingan bir nechta
 * qatlam, `extras.city` ichida esa yo'l tarmog'i, to'siqlar, daraxt va chiroqlar yoziladi.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'assets/models');
const OUT = path.join(ROOT, 'assets/game');
let cell = 90; // hudud kattaligi (m): uzoqdagi hududlar butunlay chizilmaydi

// ---------------------------------------------------------------- GLB o'qish / yozish
function readGlb(file) {
  const b = fs.readFileSync(file);
  const n = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + n).toString());
  const bin = 20 + n + 8;
  const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
  const K = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const acc = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], C = T[a.componentType];
    const s = b.byteOffset + bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new C(b.buffer.slice(s, s + a.count * K[a.type] * C.BYTES_PER_ELEMENT));
  };
  return { json, acc };
}

function writeGlb(file, meshes, extras) {
  const chunks = [], views = [], accessors = [];
  let off = 0;
  const add = (arr, type, componentType, normalized, target, extra) => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, target });
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
    accessors.push({ bufferView: views.length - 1, componentType, count: arr.length / size, type, ...(normalized ? { normalized } : {}), ...extra });
    chunks.push(buf);
    off += buf.length;
    const pad = (4 - (off % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; }
    return accessors.length - 1;
  };
  const out = {
    asset: { version: '2.0', generator: 'tools/optimize_city.mjs' }, scene: 0,
    scenes: [{ nodes: [], extras: { city: extras } }], nodes: [], meshes: [], accessors, bufferViews: views, buffers: [],
  };
  for (const [name, m] of meshes) {
    const n = m.pos.length / 3;
    const pos = new Float32Array(m.pos), { mn, mx } = bounds(pos);
    const col = new Uint16Array(n * 4), nor = new Int8Array(n * 4); // VEC4: glTF talab qiladigan 4 baytlik tekislash
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        col[i * 4 + k] = Math.round(m.col[i * 3 + k] * 65535);
        nor[i * 4 + k] = Math.round(m.nor[i * 3 + k] * 127);
      }
      col[i * 4 + 3] = 65535;
    }
    const attributes = {
      POSITION: add(pos, 'VEC3', 5126, false, 34962, { min: mn, max: mx }),
      NORMAL: add(nor, 'VEC4', 5120, true, 34962),
      COLOR_0: add(col, 'VEC4', 5123, true, 34962),
    };
    if (m.uv.length) attributes.TEXCOORD_0 = add(new Uint16Array(m.uv), 'VEC2', 5123, false, 34962);
    const wide = n > 65535;
    const indices = add(new (wide ? Uint32Array : Uint16Array)(m.idx), 'SCALAR', wide ? 5125 : 5123, false, 34963);
    out.meshes.push({ name, primitives: [{ attributes, indices }] });
    out.scenes[0].nodes.push(out.nodes.length);
    out.nodes.push({ name, mesh: out.meshes.length - 1 });
  }
  out.buffers.push({ byteLength: off });
  let js = Buffer.from(JSON.stringify(out));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20), bin = Buffer.alloc(8);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + js.length + off, 8);
  head.writeUInt32LE(js.length, 12);
  head.write('JSON', 16);
  bin.writeUInt32LE(off, 0);
  bin.write('BIN\0', 4);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([head, js, bin, ...chunks]));
}

// ---------------------------------------------------------------- Yordamchilar
const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const linear = (rgb) => rgb.map(lin); // modellarda sRGB yozilgan, glTF esa chiziqli rang kutadi
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r2 = (v) => Math.round(v * 100) / 100;
function bounds(pos) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) { mn[i % 3] = Math.min(mn[i % 3], pos[i]); mx[i % 3] = Math.max(mx[i % 3], pos[i]); }
  return { mn, mx, c: mn.map((v, k) => (v + mx[k]) / 2), s: mx.map((v, k) => v - mn[k]) };
}
const cellName = (layer, b) => `${layer}_${Math.floor(b.c[0] / cell)}_${Math.floor(b.c[2] / cell)}`;

/** Qatlamlarga uchburchaklarni yig'adi. */
class Builder {
  meshes = new Map();
  layer(name) {
    let m = this.meshes.get(name);
    if (!m) this.meshes.set(name, (m = { pos: [], nor: [], col: [], uv: [], idx: [] }));
    return m;
  }
  /** Asl qismning uchburchaklari (yassi normal bilan); ko'rinmaydigan ostki yuzalar tashlanadi. */
  part(name, p, keepBottom = false) {
    const m = this.layer(name), { pos, idx } = p, col = linear(p.rgb), seen = new Map();
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
      const u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n);
      if (l < 1e-9) continue;
      n = n.map((q) => Math.round((q / l) * 1000) / 1000);
      if (!keepBottom && n[1] < -0.95) continue;
      for (const o of [a, b, c]) {
        const key = `${o},${n}`;
        let j = seen.get(key);
        if (j === undefined) {
          j = m.pos.length / 3;
          seen.set(key, j);
          m.pos.push(pos[o], pos[o + 1], pos[o + 2]);
          m.nor.push(...n);
          m.col.push(...col);
        }
        m.idx.push(j);
      }
    }
  }
  /** Devordagi tik to'rtburchak. axis — normal o'qi, panes — oyna panellari soni (uv). */
  quad(name, axis, sign, at, u0, u1, y0, y1, rgb, panes = 1) {
    const m = this.layer(name), col = linear(rgb), j = m.pos.length / 3;
    const [a, b] = (axis === 'z' ? sign > 0 : sign < 0) ? [u0, u1] : [u1, u0];
    for (const [u, y, tu, tv] of [[a, y0, 0, 0], [b, y0, panes, 0], [b, y1, panes, 1], [a, y1, 0, 1]]) {
      m.pos.push(...(axis === 'z' ? [u, y, at] : [at, y, u]));
      m.nor.push(...(axis === 'z' ? [0, 0, sign] : [sign, 0, 0]));
      m.col.push(...col);
      m.uv.push(tu, tv);
    }
    m.idx.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  box(name, x0, x1, y0, y1, z0, z1, rgb) {
    const pos = [];
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) pos.push(x, y, z);
    const idx = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
    this.part(name, { pos, idx, rgb }, true);
  }
}

/** Devorga yopishgan yupqa qutichani bitta tashqi yuzaga aylantiradi (oyna, tasma). */
function outwardQuad(B, p, walls, panes) {
  const { mn, mx, c, s } = p.b;
  const axis = s[0] < s[2] ? 'x' : 'z', k = axis === 'x' ? 0 : 2, o = 2 - k;
  const w = walls.find(({ b }) => c[0] > b.mn[0] - 0.4 && c[0] < b.mx[0] + 0.4 && c[2] > b.mn[2] - 0.4 && c[2] < b.mx[2] + 0.4);
  if (!w) throw new Error('Oyna hech qaysi devorga tegishli emas');
  const sign = c[k] > w.b.c[k] ? 1 : -1;
  B.quad(cellName('glass', w.b), axis, sign, sign > 0 ? mx[k] : mn[k], mn[o], mx[o], mn[1], mx[1], p.rgb, panes);
}

// ---------------------------------------------------------------- Umumiy yakun: joylashuv va extras
function finish({ B, id, name, file, parts, net, info, buildings, trees, lamps, extraColliders, grass, rnd }) {
  const lines = net.c.flatMap((c, i) => [-1, 1].map((s) => c + s * (net.hw[i] + 1.6))).filter((v) => v > net.min && v < net.max);
  const inRoad = (v, pad) => net.c.some((c, i) => Math.abs(v - c) < net.hw[i] + pad);
  const nearLine = (v, d) => lines.some((l) => Math.abs(l - v) < d);
  const blocked = (x, z, r) => buildings.some(({ b }) => x > b.mn[0] - r && x < b.mx[0] + r && z > b.mn[2] - r && z < b.mx[2] + r)
    || extraColliders.some((b) => x > b[0] - r && x < b[1] + r && z > b[2] - r && z < b[3] + r);
  const free = (x, z, r) => x > net.min && x < net.max && z > net.min && z < net.max
    && !inRoad(x, r) && !inRoad(z, r) && !nearLine(x, 0.8 + r) && !nearLine(z, 0.8 + r) && !blocked(x, z, r);

  // Yo'lda yoki bino ichida qolgan daraxtlar eng yaqin bo'sh joyga suriladi
  let moved = 0;
  const placed = [];
  for (const t of trees) {
    const ok = (x, z) => (t.median || free(x, z, 0.9)) && placed.every((o) => Math.hypot(o.x - x, o.z - z) > 2.6);
    if (!ok(t.x, t.z)) {
      search: for (let r = 1; r < 90; r++) for (let k = 0; k < 6.283; k += 1 / r) {
        const x = t.x + Math.cos(k) * r, z = t.z + Math.sin(k) * r;
        if (ok(x, z)) { t.x = x; t.z = z; moved++; break search; }
      }
    }
    // ajratuvchi yo'lakdagi daraxt piyodalar o'tish joyini to'smasin
    if (t.median) for (const k of ['x', 'z']) {
      const l = lines.find((q) => Math.abs(q - t[k]) < 2.2);
      if (l !== undefined && !inRoad(t[k], 0)) t[k] = l + (net.c.some((c, i) => l > c && l - c < net.hw[i] + 2) ? 2.6 : -2.6);
    }
    placed.push(t);
  }
  // Ko'cha bo'ylab daraxt va chiroqlar (chorrahalar oralig'ida, bordyur yonida)
  const streetTrees = [], streetLamps = [];
  const greens = [[72, 122, 58], [92, 138, 62], [60, 108, 60]];
  for (const axis of ['x', 'z']) for (let i = 0; i < net.c.length; i++) for (let j = 0; j < net.c.length - 1; j++) {
    const a = net.c[j] + net.hw[j] + 7, b = net.c[j + 1] - net.hw[j + 1] - 7;
    for (const s of [-1, 1]) {
      const side = net.c[i] + s * (net.hw[i] + 0.55);
      if (side < net.min || side > net.max) continue;
      for (let n = 0; n < 4; n++) {
        const t = a + ((b - a) * n) / 3, [x, z] = axis === 'x' ? [t, side] : [side, t];
        if ((n + (s > 0 ? 1 : 0)) % 2 === 0) streetLamps.push({ x, z, dx: axis === 'x' ? 0 : -s, dz: axis === 'x' ? -s : 0 });
        else if (rnd() < 0.8) streetTrees.push({ x, z, h: 2.7 + rnd() * 0.5, r: 1.25 + rnd() * 0.4, sy: 1.15, y: 3.9, rgb: greens[Math.floor(rnd() * 3)] });
      }
    }
  }
  const allLamps = [...lamps, ...streetLamps], allTrees = [...placed, ...streetTrees];

  // To'xtab turgan mashinalar: hovlilardagi bo'sh joylar
  const parked = [];
  for (let i = 0; i < net.c.length - 1; i++) for (let j = 0; j < net.c.length - 1; j++) {
    const cx = (net.c[i] + net.c[i + 1]) / 2, cz = (net.c[j] + net.c[j + 1]) / 2;
    find: for (const h of [0, 1]) for (const [ox, oz] of [[0, 0], [0, -14], [0, 14], [14, 0], [-14, 0]]) {
      const x = cx + ox, z = cz + oz;
      const spots = [-3, -2, -1, 0, 1, 2, 3].map((k) => [x + (h ? k : 0), z + (h ? 0 : k)]);
      if (!spots.every(([u, v]) => free(u, v, 1.5) && allTrees.every((t) => Math.hypot(t.x - u, t.z - v) > 2))) continue;
      parked.push([r2(x), r2(z), h]);
      break find;
    }
  }

  const colliders = [ // [minX, maxX, minZ, maxZ, tepasi, devormi]
    ...buildings.map(({ b }) => [b.mn[0], b.mx[0], b.mn[2], b.mx[2], b.mx[1], 1]),
    ...extraColliders,
  ].map((c) => c.map(r2)); // daraxt va chiroq ustunlari to'siqlari o'yinda ro'yxatdan olinadi

  writeGlb(path.join(OUT, file), B.meshes, {
    id, name, ...info, net, grass: grass.map((g) => g.map(r2)), colliders, parked,
    trees: allTrees.map((t) => [t.x, t.z, t.h, t.y, t.r, t.sy].map(r2).concat((t.rgb[0] << 16) | (t.rgb[1] << 8) | t.rgb[2])),
    lamps: allLamps.map((l) => [r2(l.x), r2(l.z), l.dx, l.dz]),
  });
  const tris = [...B.meshes.values()].reduce((n, m) => n + m.idx.length / 3, 0);
  console.log(`${file}: asl qismlar ${parts}, mesh ${B.meshes.size}, uchburchak ${tris}, ${Math.round(fs.statSync(path.join(OUT, file)).size / 1024)} KB; `
    + `bino ${buildings.length}, daraxt ${allTrees.length} (surilgan ${moved}), chiroq ${allLamps.length}, to'xtagan mashina ${parked.length}`);
}

// ---------------------------------------------------------------- 1) Markaz (open_city.glb)
function convertCenter() {
  const { json, acc } = readGlb(path.join(SRC, 'open_city.glb'));
  const HW = 6;
  const net = { c: [-3, -2, -1, 0, 1, 2, 3].map((i) => i * 58), hw: Array(7).fill(HW), lanes: Array(7).fill([3]), min: -170, max: 170, cycle: 32 };
  const parts = json.nodes.filter((n) => n.mesh !== undefined).map((n) => {
    const p = json.meshes[n.mesh].primitives[0], src = acc(p.attributes.POSITION), c = acc(p.attributes.COLOR_0);
    const pos = new Float32Array(src.length);
    for (let i = 0; i < src.length; i += 3) { pos[i] = src[i]; pos[i + 1] = src[i + 2]; pos[i + 2] = -src[i + 1]; } // Z-up -> Y-up
    return { name: n.name, pos, idx: acc(p.indices), rgb: [c[0], c[1], c[2]], b: bounds(pos) };
  });
  const B = new Builder();
  const is = (re) => parts.filter((p) => re.test(p.name));
  const buildings = is(/^building_/);
  const crossing = (v) => net.c.some((c) => Math.abs(v - c) < HW + 4);

  for (const p of is(/^city_ground/)) B.part('ground', p);
  for (const p of is(/_road_/)) B.part('asphalt', p);
  for (const p of is(/^sidewalk_/)) B.part('walk', p);
  // chorraha ichiga tushgan o'q chiziqlar chizilmaydi
  for (const p of is(/^road_dash_h/)) if (!crossing(p.b.c[0])) B.part('mark', p);
  for (const p of is(/^road_dash_v/)) if (!crossing(p.b.c[2])) B.part('mark', p);
  for (const p of [...buildings, ...is(/^roof_/)]) B.part(cellName('solid', p.b), p);
  for (const p of is(/^win_/)) outwardQuad(B, p, buildings, 1);
  for (const p of is(/^(balcony|bench)/)) B.part(cellName('detail', p.b), p, true);

  // Asl park maydoni yo'llarni ham yopib qo'ygan: faqat kvartal ichida qoldiriladi
  const grass = [], pk = is(/^park_ground/)[0];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const r = [
      Math.max(pk.b.mn[0], net.c[i] + HW + 2.8), Math.min(pk.b.mx[0], net.c[i + 1] - HW - 2.8),
      Math.max(pk.b.mn[2], net.c[j] + HW + 2.8), Math.min(pk.b.mx[2], net.c[j + 1] - HW - 2.8),
    ];
    if (r[1] - r[0] < 2 || r[3] - r[2] < 2) continue;
    B.box('grass', r[0], r[1], 0.12, pk.b.mx[1], r[2], r[3], pk.rgb);
    grass.push([...r, pk.b.mx[1]]);
  }
  const crowns = is(/^tree_crown_/);
  const trees = is(/^tree_trunk_/).map((p, i) => {
    const { b, rgb } = crowns[i];
    return { x: p.b.c[0], z: p.b.c[2], h: p.b.mx[1], y: b.c[1], r: b.s[0] / 2, sy: b.s[1] / b.s[0], rgb };
  });
  // Chiroqlar bordyur yoniga, yo'lga qaratib qo'yiladi
  const near = (v) => net.c.reduce((a, c) => (Math.abs(c - v) < Math.abs(a - v) ? c : a));
  const lamps = is(/^streetlight_pole/).filter((p) => p.b.c[0] < net.max && p.b.c[2] > -net.max).map((p) => {
    const x = near(p.b.c[0]), z = near(p.b.c[2]), sx = Math.sign(p.b.c[0] - x), sz = Math.sign(p.b.c[2] - z);
    return { x: x + sx * (HW + 0.55), z: z + sz * (HW + 3.4), dx: -sx, dz: 0 };
  });
  finish({
    B, id: 'center', name: 'Shahar markazi', file: 'center.glb', parts: parts.length, net, buildings, trees, lamps, grass, rnd: rng(11),
    extraColliders: is(/^bench_seat/).map(({ b }) => [b.mn[0], b.mx[0], b.mn[2] - 0.2, b.mx[2], b.mx[1], 0]),
    info: { roadY: 0.14, walkY: 0.33, edge: [-180, 180, -180, 180], spawn: [7.6, 21, Math.PI], water: null },
  });
}

// ---------------------------------------------------------------- 2) Katta Toshkent (city.glb)
function convertTashkent() {
  cell = 150;
  const { json, acc } = readGlb(path.join(SRC, 'city.glb'));
  const pr = json.meshes[0].primitives[0];
  const P = acc(pr.attributes.POSITION), C = acc(pr.attributes.COLOR_0), I = acc(pr.indices);
  // Bitta yaxlit mesh bog'langan qismlarga ajratiladi
  const parent = Int32Array.from({ length: P.length / 3 }, (_, i) => i);
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < I.length; i += 3) { parent[root(I[i])] = root(I[i + 1]); parent[root(I[i + 1])] = root(I[i + 2]); }
  const groups = new Map();
  for (let i = 0; i < I.length; i += 3) {
    const r = root(I[i]);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(I[i], I[i + 1], I[i + 2]);
  }
  const parts = [...groups.values()].map((tri) => {
    const map = new Map(), pos = [], idx = [];
    for (const v of tri) {
      if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
      idx.push(map.get(v));
    }
    const rgb = [C[tri[0] * 4], C[tri[0] * 4 + 1], C[tri[0] * 4 + 2]];
    return { pos, idx, rgb, n: pos.length / 3, b: bounds(pos), key: rgb.join() };
  });
  const TRUNK = '91,66,45', BAND = '107,114,122', GLASS = '56,81,102', WHITE = '237,234,224', PATH = '214,209,193', POOL = '140,178,198';
  // Asl skriptda silindrlar yonboshlab qolgan (trimesh o'qi Z): tana, minora va favvoralar tik qo'yiladi
  for (const p of parts) {
    if (p.key !== TRUNK && !(p.key === WHITE && p.n > 8) && p.n !== 42) continue;
    const [, cy, cz] = p.b.c;
    for (let i = 0; i < p.pos.length; i += 3) {
      const y = p.pos[i + 1] - cy, z = p.pos[i + 2] - cz;
      p.pos[i + 1] = cy + z;
      p.pos[i + 2] = cz - y;
    }
    p.b = bounds(p.pos);
  }

  const B = new Builder();
  const left = new Set(parts); // har bir qism aynan bir marta ishlatilishi kerak
  const take = (f) => { const r = [...left].filter(f); for (const p of r) left.delete(p); return r; };
  const thin = (p) => Math.min(p.b.s[0], p.b.s[2]);
  const [asphalt] = take((p) => p.key === '61,61,66'), [canal] = take((p) => p.key === '56,114,142');
  for (const p of take((p) => p.key === '122,147,102')) B.part('ground', p);
  B.part('asphalt', asphalt);
  B.part('water', canal);
  const walks = take((p) => p.n === 8 && p.b.s[0] > 60 && p.b.s[2] > 60 && p.b.s[1] < 0.3);
  for (const p of walks) B.part('walk', p);
  const lawns = take((p) => p.key === '91,153,76' && p.n === 8);
  for (const p of lawns) B.part('grass', p);
  for (const p of take((p) => p.key === PATH && p.n === 8)) B.part('walk', p);
  for (const p of take((p) => p.key === POOL && p.n === 42)) B.part('water', p);
  const basins = take((p) => p.key === PATH), trunks = take((p) => p.key === TRUNK), crowns = take((p) => p.n === 12);
  const bands = take((p) => (p.key === BAND || p.key === GLASS) && thin(p) < 0.2), caps = take((p) => p.key === BAND);
  const roofs = take((p) => p.key === '153,81,56'), minarets = take((p) => p.key === WHITE && p.n > 8), dome = take((p) => p.key === '51,140,158');
  const boxes = take((p) => p.n === 8 && p.b.s[1] > 2);
  if (left.size) throw new Error(`Tasniflanmagan qismlar: ${left.size} (${[...left][0].key})`);

  // Yo'l tarmog'i trotuarlar orasidagi bo'shliqlardan aniqlanadi
  const spans = [...new Map(walks.map((p) => [Math.round(p.b.mn[0]), [p.b.mn[0], p.b.mx[0]]])).values()].sort((a, b) => a[0] - b[0]);
  const net = { c: [], hw: [], lanes: [], min: spans[0][0], max: spans.at(-1)[1], cycle: 60 };
  spans.forEach(([, end], i) => {
    const hw = ((spans[i + 1]?.[0] ?? asphalt.b.mx[0] - 2) - end) / 2;
    net.c.push(r2(end + hw));
    net.hw.push(r2(hw));
    net.lanes.push(hw > 10 ? [4.6, 8.6] : [2]);
  });

  for (const p of [...boxes, ...roofs, ...minarets, ...dome, ...caps, ...basins]) B.part(cellName('solid', p.b), p, roofs.includes(p));
  for (const p of bands) outwardQuad(B, p, boxes, Math.round(Math.max(p.b.s[0], p.b.s[2]) / 1.6));

  // Modelda bo'sh qolgan devorlarga oyna va eshik qo'shiladi
  const pane = [120, 150, 170];
  const SIDES = [['x', 0, 2], ['z', 2, 0]].flatMap(([axis, k, o]) => [-1, 1].map((sg) => ({ axis, k, o, sg })));
  for (const p of boxes) {
    const { mn, mx, c, s } = p.b, H = mx[1], g = cellName('glass', p.b), d = cellName('detail', p.b);
    const face = (k, sg) => (sg > 0 ? mx[k] : mn[k]) + sg * 0.05;
    if (p.key === WHITE) { // masjid: baland derazalar
      for (const { axis, k, o, sg } of SIDES) for (let u = mn[o] + 5; u < mx[o] - 3; u += 6) B.quad(g, axis, sg, face(k, sg), u, u + 1.8, 2.2, 7.4, [40, 120, 135], 2);
    } else if (H < 6) { // mahalla uyi
      for (const sg of [-1, 1]) {
        for (const f of [0.14, 0.66]) B.quad(g, 'z', sg, face(2, sg), mn[0] + s[0] * f, mn[0] + s[0] * f + 1.6, 1.3, 2.7, pane, 2);
        B.quad(g, 'x', sg, face(0, sg), c[2] + 0.9, c[2] + 2.5, 1.3, 2.7, pane, 2);
      }
      B.box(d, c[0] - 0.55, c[0] + 0.55, 0.25, 2.45, mx[2] - 0.05, mx[2] + 0.07, [96, 62, 40]);
      B.box(d, c[0] - 1.1, c[0] + 1.1, 2.6, 2.7, mx[2], mx[2] + 1, [120, 84, 60]);
    } else if (s[0] > 40) { // panel uy: tasmalar orasidagi qavatlar, kirish eshiklari
      for (const sg of [-1, 1]) {
        const z = face(2, sg);
        for (let y = 6.7; y < H - 1.6; y += 6.4) for (let x = mn[0] + 1.4; x < mx[0] - 1.6; x += 3) B.quad(g, 'z', sg, z, x, x + 1.6, y, y + 1.4, pane, 2);
        for (let x = mn[0] + 1.4, n = 0; x < mx[0] - 1.6; x += 3, n++) {
          if (n % 5 !== 2) { B.quad(g, 'z', sg, z, x, x + 1.6, 1.3, 2.6, pane, 2); continue; }
          B.box(d, x + 0.1, x + 1.5, 0.25, 2.5, z - 0.08, z + 0.08, [88, 74, 66]);
          B.box(d, x - 0.4, x + 2, 2.7, 2.82, Math.min(z, z + sg * 1.3), Math.max(z, z + sg * 1.3), [150, 150, 148]);
        }
      }
    } else { // shisha minora: tasmalar orasiga yana oyna qatorlari, pastda vitrina
      for (const { axis, k, o, sg } of SIDES) {
        const at = face(k, sg), n = Math.round(s[o] / 1.6);
        for (let y = 5.2; y < H - 2; y += 5) B.quad(g, axis, sg, at, mn[o] + 0.4, mx[o] - 0.4, y, y + 1.9, [86, 120, 146], n);
        B.quad(g, axis, sg, at, mn[o] + 1, mx[o] - 1, 0.4, 2.7, [70, 100, 120], 6);
      }
    }
  }

  // Daraxtlar: tana va ustidagi toj juftlanadi
  const key = (x, z) => `${Math.round(x / 4)},${Math.round(z / 4)}`, grid = new Map();
  for (const c of crowns) { const k = key(c.b.c[0], c.b.c[2]); grid.set(k, [...(grid.get(k) ?? []), c]); }
  const trees = trunks.map((t) => {
    const [x, , z] = t.b.c;
    let best = null, bd = Infinity;
    for (const i of [-4, 0, 4]) for (const j of [-4, 0, 4]) for (const c of grid.get(key(x + i, z + j)) ?? []) {
      const d = Math.hypot(c.b.c[0] - x, c.b.c[2] - z);
      if (d < bd) { bd = d; best = c; }
    }
    if (!best) throw new Error('Tojsiz daraxt');
    const r = (best.b.s[0] + best.b.s[2]) / 4;
    const median = net.c.some((c, i) => net.hw[i] > 10 && (Math.abs(c - x) < 2.5 || Math.abs(c - z) < 2.5));
    return { x, z, h: 3.4, y: best.b.c[1], r, sy: best.b.s[1] / 2 / r, rgb: best.rgb, median };
  });
  const rect = ({ b }) => [b.mn[0], b.mx[0], b.mn[2], b.mx[2], b.mx[1]];
  finish({
    B, id: 'tashkent', name: 'Katta Toshkent', file: 'tashkent.glb', parts: parts.length, net, buildings: boxes, trees, lamps: [], rnd: rng(23),
    grass: lawns.map(rect), extraColliders: [...minarets, ...basins].map((p) => [...rect(p), 0]),
    info: { roadY: 0.05, walkY: 0.25, edge: [-545, 535, -535, 535], spawn: [49.6, 42, Math.PI], water: [canal.b.mn[0], canal.b.mx[0]] },
  });
}

convertCenter();
convertTashkent();
