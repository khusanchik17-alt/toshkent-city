// Harakat mantig'i (Three.js'siz, shuning uchun Node'da sinaladi: npm test)

/** Yo'l tarmog'i: x va z o'qlari bo'yicha bir xil. c — o'q chiziqlari, hw — yarim kenglik. */
export interface RoadNet {
  c: number[];
  hw: number[];
  lanes: number[][]; // o'qdan qatorgacha masofa, ichkaridan tashqariga
  min: number; // trotuarlar chegarasi
  max: number;
  cycle: number; // svetofor sikli (soniya)
}
export type Axis = 'x' | 'z';
export type Signal = 'green' | 'yellow' | 'red';
type Dir = [number, number];

const YELLOW = 3;
const phase = (a: Axis, t: number, cycle: number) => (t + (a === 'z' ? 0 : cycle / 2)) % cycle;
/** Avval z yo'nalishi yashil, siklning ikkinchi yarmida x. */
export const signalState = (a: Axis, t: number, cycle: number): Signal => {
  const p = phase(a, t, cycle);
  return p < cycle / 2 - YELLOW ? 'green' : p < cycle / 2 ? 'yellow' : 'red';
};

export type Rnd = () => number;
export interface Pt { x: number; z: number }
interface Gate {
  at: number; end: number; key: string; dx: number; dz: number;
  left: boolean; turn: boolean; solo: boolean; ex: number; ez: number; exit: Pt;
}
export interface SimCar {
  x: number; z: number; h: number; v: number; cruise: number; len: number; kind: number;
  ai: 'drive' | 'player' | 'parked';
  pts: Pt[]; cum: number[]; s: number; gates: Gate[]; held: boolean;
  node: Dir; dir: Dir; lane: number; stuck: number; brake: boolean; home: boolean;
}
export interface Walker {
  x: number; z: number; h: number; v: number; speed: number;
  a: number; b: number; pa: number; pb: number; crossing: boolean;
  state: 'walk' | 'wait' | 'react' | 'down'; timer: number; panic: number; kx: number; kz: number;
  fear?: boolean; // zarbadan keyin qochadi
}
/** O'yinchi holati: piyoda yoki mashinada. */
export interface Threat extends Pt { v: number; h: number; car: boolean }
export interface World {
  net: RoadNet; lines: { v: number; road: number }[];
  cars: SimCar[]; walkers: Walker[]; time: number; rnd: Rnd; player: Threat | null;
}

const DIRS: Dir[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const STOP = 4; // to'xtash chizig'i: chorraha chetidan

// ---- Mashinalar yo'li -------------------------------------------------------
function push(c: SimCar, p: Pt): void {
  const q = c.pts[c.pts.length - 1];
  const d = q ? Math.hypot(p.x - q.x, p.z - q.z) : 0;
  if (q && d < 0.01) return;
  c.cum.push(q ? c.cum[c.cum.length - 1] + d : 0);
  c.pts.push(p);
}
const inNet = (n: RoadNet, i: number, j: number) => i >= 0 && j >= 0 && i < n.c.length && j < n.c.length;

/** Keyingi chorrahadan o'tish yo'lini qo'shadi (to'g'ri / o'ngga / chapga). */
function extend(net: RoadNet, c: SimCar, rnd: Rnd): void {
  const [ix, iz] = c.node, [dx, dz] = c.dir;
  const road = dx ? iz : ix, cross = dx ? ix : iz;
  const inner = c.lane === 0, outer = c.lane === net.lanes[road].length - 1;
  const isLeft = ([ex, ez]: Dir) => ex === dz && ez === -dx && (ex !== dx || ez !== dz);
  const isRight = ([ex, ez]: Dir) => ex === -dz && ez === dx && (ex !== dx || ez !== dz);
  const all = DIRS.filter(([ex, ez]) => !(ex === -dx && ez === -dz) && inNet(net, ix + ex, iz + ez));
  // chapga faqat ichki, o'ngga faqat tashqi qatordan buriladi
  const legal = all.filter((d) => (isLeft(d) ? inner : isRight(d) ? outer : true));
  const opts = legal.length ? legal : all;
  const out = opts[Math.floor(rnd() * opts.length)];
  const [ex, ez] = out;
  const left = isLeft(out), right = isRight(out), turn = left || right;
  const road2 = ex ? iz : ix, cross2 = ex ? ix : iz;
  const lane2 = left ? 0 : right ? net.lanes[road2].length - 1 : c.lane;
  const L = net.lanes[road][c.lane], L2 = net.lanes[road2][lane2];
  const box = net.hw[cross] + STOP, box2 = net.hw[cross2] + STOP;
  // o'ng tomonlama harakat: o'ng = (-dz, dx)
  const E = { x: net.c[ix] - dx * box - dz * L, z: net.c[iz] - dz * box + dx * L };
  const X = { x: net.c[ix] + ex * box2 - ez * L2, z: net.c[iz] + ez * box2 + ex * L2 };
  push(c, E);
  const at = c.cum[c.cum.length - 1];
  if (turn) {
    const k = (X.x - E.x) * dx + (X.z - E.z) * dz, k2 = (X.x - E.x) * ex + (X.z - E.z) * ez;
    const M = { x: E.x + dx * k, z: E.z + dz * k };
    // o'ngga burilish radiusi trotuar burchagiga chiqmaydigan qilib tanlanadi
    const R = right ? Math.min(k, k2, (c.len > 6 ? 0.5 : 1.5) + 1.5 * Math.min(net.hw[road] - L, net.hw[road2] - L2)) : Math.min(k, k2);
    const P = { x: M.x - dx * R, z: M.z - dz * R }, Q = { x: M.x + ex * R, z: M.z + ez * R };
    for (let n = 0; n <= 12; n++) {
      const t = n / 12, u = 1 - t;
      push(c, { x: u * u * P.x + 2 * u * t * M.x + t * t * Q.x, z: u * u * P.z + 2 * u * t * M.z + t * t * Q.z });
    }
  }
  push(c, X);
  c.gates.push({ at, end: c.cum[c.cum.length - 1], key: `${ix},${iz}`, dx, dz, left, turn, solo: !legal.length, ex, ez, exit: X });
  c.node = [ix + ex, iz + ez];
  c.dir = out;
  c.lane = lane2;
}
function pointAt(c: SimCar, s: number): Pt {
  let i = 1;
  while (i < c.pts.length - 1 && c.cum[i] < s) i++;
  const a = c.pts[i - 1], b = c.pts[i];
  const t = Math.max(0, Math.min(1, (s - c.cum[i - 1]) / (c.cum[i] - c.cum[i - 1] || 1)));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

interface Spot { ix: number; iz: number; d: Dir; along: number; lane: number; x: number; z: number }
/** (ix,iz) chorrahadan d tomonga chiqqan bo'lakdagi nuqta; along 0..1. */
function spotOn(net: RoadNet, ix: number, iz: number, d: Dir, lane: number, f: number, len: number): Spot | null {
  if (!inNet(net, ix, iz) || !inNet(net, ix + d[0], iz + d[1])) return null;
  const a = d[0] ? ix : iz, b = a + d[0] + d[1], road = d[0] ? iz : ix;
  const from = net.hw[a] + STOP + len / 2 + 1, to = Math.abs(net.c[b] - net.c[a]) - net.hw[b] - STOP - len / 2 - 1;
  if (to < from) return null;
  const k = Math.min(lane, net.lanes[road].length - 1), L = net.lanes[road][k];
  const along = from + (to - from) * Math.max(0, Math.min(1, f));
  return { ix, iz, d, along, lane: k, x: net.c[ix] + d[0] * along - d[1] * L, z: net.c[iz] + d[1] * along + d[0] * L };
}
function startOnLane(net: RoadNet, c: SimCar, p: Spot, rnd: Rnd): void {
  c.pts = []; c.cum = []; c.gates = [];
  Object.assign(c, { held: false, s: 0, dir: p.d, node: [p.ix + p.d[0], p.iz + p.d[1]], lane: p.lane, x: p.x, z: p.z, h: Math.atan2(p.d[0], p.d[1]), ai: 'drive', v: 0, stuck: 0 });
  push(c, { x: p.x - p.d[0] * c.len / 2, z: p.z - p.d[1] * c.len / 2 });
  c.s = c.len / 2;
  push(c, { x: p.x, z: p.z });
  while (c.gates.length < 2) extend(net, c, rnd);
}
const roomFor = (w: World, c: SimCar, p: Pt, gap = 4) => w.cars.every((o) => o === c || Math.hypot(o.x - p.x, o.z - p.z) > (o.len + c.len) / 2 + gap);

function randomSpot(w: World, len: number): Spot | null {
  const n = w.net.c.length, r = w.rnd;
  const ix = Math.floor(r() * n), iz = Math.floor(r() * n), d = DIRS[Math.floor(r() * 4)];
  return spotOn(w.net, ix, iz, d, Math.floor(r() * 2), r(), len);
}
/** O'yinchi qoldirgan mashinani eng yaqin bo'sh qatorga qaytaradi. */
export function resume(w: World, c: SimCar): boolean {
  const n = w.net.c.length;
  let best: Spot | null = null, bd = 70;
  for (let ix = 0; ix < n; ix++) for (let iz = 0; iz < n; iz++) {
    if (Math.abs(w.net.c[ix] - c.x) > 110 || Math.abs(w.net.c[iz] - c.z) > 110) continue;
    for (const d of DIRS) for (const f of [0.2, 0.5, 0.8]) {
      const p = spotOn(w.net, ix, iz, d, 1, f, c.len);
      const e = p ? Math.hypot(p.x - c.x, p.z - c.z) : Infinity;
      if (p && e < bd && roomFor(w, c, p)) { best = p; bd = e; }
    }
  }
  if (best) startOnLane(w.net, c, best, w.rnd);
  return !!best;
}
/** Mashina hajmi: ketma-ket doiralar (uzunlariga 5 ta, oralarida bo'shliq qolmasin). */
export function circles(c: { x: number; z: number; h: number; len: number }): Pt[] {
  const k = c.len / 2 - 1.05;
  return (c.len > 6 ? [-k, -k / 2, 0, k / 2, k] : [-k, 0, k]).map((o) => ({ x: c.x + Math.sin(c.h) * o, z: c.z + Math.cos(c.h) * o }));
}
function mayEnter(w: World, c: SimCar, g: Gate): boolean {
  for (const o of w.cars) {
    if (o === c || Math.hypot(o.x - c.x, o.z - c.z) > 80) continue;
    const h = o.held ? o.gates[0] : null;
    if (h && h.key === g.key) {
      const same = h.dx === g.dx && h.dz === g.dz && !h.solo && !g.solo;
      const opposite = h.dx === -g.dx && h.dz === -g.dz && !h.left && !g.left;
      if (!same && !opposite) return false;
    }
    // chiqish yo'lagida joy bo'lmasa chorrahaga kirmaydi
    const along = (o.x - g.exit.x) * g.ex + (o.z - g.exit.z) * g.ez;
    const side = Math.abs((o.x - g.exit.x) * g.ez - (o.z - g.exit.z) * g.ex);
    if (side < 1.9 && along > -3 && along < (c.len + o.len) / 2 + 3 && (o.v < 2 || o.ai !== 'drive')) return false;
    if (h && h.exit.x === g.exit.x && h.exit.z === g.exit.z && o.v < 3) return false;
  }
  return true;
}
function updateCar(w: World, c: SimCar, dt: number): void {
  const half = c.len / 2;
  let target = c.cruise;
  const g = c.gates[0];
  const front = g.at - c.s - half; // bamperdan to'xtash chizig'igacha
  const sig = signalState(g.dx ? 'x' : 'z', w.time, w.net.cycle);
  const need = (c.v * c.v) / 16;
  // chiziqdan o'tmagan va to'xtay oladigan bo'lsa, qizilda ruxsat bekor qilinadi
  if (c.held && sig !== 'green' && front >= -0.4 && front >= need * 0.8 - 0.4 && (sig === 'red' || front > 6 || c.v < 4)) c.held = false;
  if (!c.held && front < 25) {
    const go = sig === 'green' || (sig === 'yellow' && front < need - 0.6);
    if (go && front < need + 3 && mayEnter(w, c, g)) c.held = true;
    else target = Math.min(target, Math.sqrt(12 * Math.max(0, front)));
  }
  if (c.held && g.turn) target = Math.min(target, 6);
  // oldidagi to'siqlar: mashinalar, piyodalar, o'yinchi
  const obst: { x: number; z: number; r: number }[] = [];
  for (const o of w.cars) if (o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 30) for (const p of circles(o)) obst.push({ ...p, r: 1.05 });
  for (const p of w.walkers) if (Math.hypot(p.x - c.x, p.z - c.z) < 24) obst.push({ x: p.x, z: p.z, r: 0.4 });
  if (w.player && !w.player.car) obst.push({ x: w.player.x, z: w.player.z, r: 0.5 });
  if (obst.length) scan: for (let d = 0; d <= 14; d += 0.7) {
    const q = pointAt(c, c.s + half + d - 0.5);
    for (const o of obst) {
      if (Math.hypot(o.x - q.x, o.z - q.z) < 1.1 + o.r) {
        target = Math.min(target, Math.sqrt(10 * Math.max(0, d - 1.8)));
        break scan;
      }
    }
  }
  c.brake = target < c.v - 0.3 || c.v < 0.1;
  c.v = c.v < target ? Math.min(target, c.v + 3.5 * dt) : Math.max(target, c.v - 16 * dt);
  c.s += c.v * dt;
  // oldingi va orqa o'q yo'l chizig'i ustida yuradi (uzun mashina burilishda ham)
  const axle = half * 0.7, a = pointAt(c, c.s + axle), b = pointAt(c, c.s - axle);
  c.x = (a.x + b.x) / 2; c.z = (a.z + b.z) / 2;
  c.h = Math.atan2(a.x - b.x, a.z - b.z);
  if (c.s - half > g.end) {
    c.gates.shift();
    c.held = false;
    extend(w.net, c, w.rnd);
    while (c.pts.length > 2 && c.cum[1] < c.s - 9) { c.pts.shift(); c.cum.shift(); }
  }
  // uzoq tiqilib qolsa, chorraha bandligini bo'shatadi
  c.stuck = c.v < 0.2 ? c.stuck + dt : 0;
  if (c.stuck > 12 && c.held && c.s + half < g.at) c.held = false;
}

// ---- Piyodalar: har yo'lning ikki yonidagi trotuar chiziqlari ----------------
export const WALK_OFF = 1.6; // bordyurdan
export function walkLines(net: RoadNet): { v: number; road: number }[] {
  return net.c.flatMap((c, road) => [-1, 1].map((s) => ({ v: c + s * (net.hw[road] + WALK_OFF), road }))).filter((l) => l.v > net.min && l.v < net.max);
}
const isRoad = (w: World, a: number, b: number) => a !== b && w.lines[a].road === w.lines[b].road;

function goal(w: World, p: Walker): Pt {
  const dx = Math.sign(p.a - p.pa), dz = Math.sign(p.b - p.pb);
  return { x: w.lines[p.a].v - dz * 0.55, z: w.lines[p.b].v + dx * 0.55 };
}
function setLeg(w: World, p: Walker, a: number, b: number): void {
  p.pa = p.a; p.pb = p.b; p.a = a; p.b = b;
  p.crossing = isRoad(w, p.a, p.pa) || isRoad(w, p.b, p.pb);
  p.state = p.crossing ? 'wait' : 'walk';
}
function choose(w: World, p: Walker): void {
  const n = w.lines.length;
  const opts = DIRS.map(([x, z]) => [p.a + x, p.b + z])
    .filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n && !(a === p.pa && b === p.pb) && !(p.panic > 0 && (isRoad(w, a, p.a) || isRoad(w, b, p.b))));
  const [a, b] = opts[Math.floor(w.rnd() * opts.length)] ?? [p.pa, p.pb];
  setLeg(w, p, a, b);
}
/** Yo'lni kesishga ruxsat: mashinalar uchun qizil va vaqt yetarli. */
export function mayCross(w: World, p: Walker): boolean {
  const onX = isRoad(w, p.a, p.pa), axis: Axis = onX ? 'z' : 'x';
  const width = 2 * (w.net.hw[w.lines[onX ? p.a : p.b].road] + WALK_OFF);
  const ph = phase(axis, w.time, w.net.cycle);
  return ph >= w.net.cycle / 2 + 1.5 && w.net.cycle - ph >= (width - 1.4) / p.speed + 0.5;
}
/** Kvartal chetidagi tasodifiy trotuar bo'lagiga qo'yadi (yo'l ustiga emas). */
export function placeWalker(w: World, p: Walker, near?: { x: number; z: number; r0: number; r1: number }): boolean {
  const n = w.lines.length;
  for (let tries = 0; tries < 60; tries++) {
    const a = Math.floor(w.rnd() * n), b = Math.floor(w.rnd() * (n - 1));
    if (isRoad(w, b, b + 1)) continue;
    const t = w.rnd(), u = w.lines[a].v, v = w.lines[b].v + (w.lines[b + 1].v - w.lines[b].v) * t, flip = w.rnd() < 0.5;
    const x = flip ? v : u, z = flip ? u : v;
    if (near) {
      const d = Math.hypot(x - near.x, z - near.z);
      if (d < near.r0 || d > near.r1) continue;
    }
    const [f, e] = w.rnd() < 0.5 ? [b, b + 1] : [b + 1, b];
    Object.assign(p, flip ? { a: e, pa: f, b: a, pb: a } : { a, pa: a, b: e, pb: f }, { x, z, v: 0, crossing: false, state: 'walk', timer: 0, panic: 0, kx: 0, kz: 0 });
    return true;
  }
  return false;
}
export function newWalker(w: World): Walker {
  const p: Walker = { x: 0, z: 0, h: 0, v: 0, speed: 1.25 + w.rnd() * 0.6, a: 0, b: 0, pa: 0, pb: 0, crossing: false, state: 'walk', timer: 0, panic: 0, kx: 0, kz: 0 };
  while (!placeWalker(w, p));
  return p;
}
export function bump(p: Walker, from: Pt, hard: boolean): void {
  if (p.state === 'down' || (p.state === 'react' && !hard)) return;
  const dx = p.x - from.x, dz = p.z - from.z, d = Math.hypot(dx, dz) || 1;
  const k = hard ? 6 : 2.2; // turtki tezligi: joyidan "sakramaydi", surilib boradi
  p.kx = (dx / d) * k; p.kz = (dz / d) * k;
  p.h = Math.atan2(-dx, -dz);
  p.state = hard ? 'down' : 'react';
  p.timer = hard ? 3.5 : 1.3;
  p.v = 0;
}
/** Xavfdan qochish: trotuar bo'ylab uzoqlashadi, yo'lda bo'lsa tezroq o'tib ketadi. */
export function scare(w: World, p: Walker, from: Pt, seconds = 3.5): void {
  if (p.state === 'down' || p.panic > 0) return;
  p.panic = seconds;
  if (p.state === 'react') p.state = 'walk';
  if (p.state === 'wait') { const { pa, pb } = p; setLeg(w, p, pa, pb); choose(w, p); return; }
  if (p.crossing) return;
  const g = goal(w, p);
  if ((g.x - p.x) * (from.x - p.x) + (g.z - p.z) * (from.z - p.z) > 0) [p.a, p.b, p.pa, p.pb] = [p.pa, p.pb, p.a, p.b];
}
/** Tezlik va yo'nalish asta o'zgaradi: odam birdan to'xtamaydi va joyida "burilib qolmaydi". */
function move(p: Walker, want: number, h: number, dt: number): void {
  const hurry = p.panic > 0, off = Math.atan2(Math.sin(h - p.h), Math.cos(h - p.h)), max = (hurry ? 7.5 : 4) * dt;
  p.h += Math.max(-max, Math.min(max, off));
  want *= Math.max(0, Math.cos(Math.min(Math.PI / 2, Math.abs(off) * 0.9))); // keskin burilishda sekinlaydi
  p.v += Math.max((want ? -6 : -9) * dt, Math.min((hurry ? 9 : 2.6) * dt, want - p.v));
  p.x += Math.sin(p.h) * p.v * dt;
  p.z += Math.cos(p.h) * p.v * dt;
}
function updateWalker(w: World, p: Walker, dt: number): void {
  if (p.panic > 0) p.panic -= dt;
  if (p.kx || p.kz) {
    p.x += p.kx * dt; p.z += p.kz * dt;
    const k = Math.exp(-5 * dt);
    p.kx *= k; p.kz *= k;
    if (Math.abs(p.kx) + Math.abs(p.kz) < 0.05) p.kx = p.kz = 0;
  }
  const pl = w.player;
  const ox = pl ? p.x - pl.x : 99, oz = pl ? p.z - pl.z : 99, od = Math.hypot(ox, oz);
  // tez kelayotgan mashina yoki yugurib kelayotgan o'yinchidan qochadi
  if (pl && od < (pl.car ? 6 + pl.v * 0.7 : 3.2) && pl.v > (pl.car ? 6 : 5.5)) {
    const ahead = (ox * Math.sin(pl.h) + oz * Math.cos(pl.h)) / (od || 1);
    if (ahead > 0.8) scare(w, p, pl);
  }
  if (p.state === 'react' || p.state === 'down') {
    p.v = 0;
    p.timer -= dt;
    if (p.timer <= 0) { const flee = p.state === 'down' || p.fear; p.state = 'walk'; p.fear = false; if (flee && pl) scare(w, p, pl, 6); }
    return;
  }
  if (p.state === 'wait') {
    if (!mayCross(w, p)) return move(p, 0, p.h, dt);
    p.state = 'walk';
  }
  const g = goal(w, p);
  let pace = p.panic > 0 ? 4.6 / p.speed : 1;
  // o'yinchi yaqinlashsa sekinlab, chetlab o'tadi
  if (pl && !pl.car && od < 2.2 && od > 0.01 && p.panic <= 0) {
    pace = 0.55;
    p.x += (ox / od) * 0.7 * dt;
    p.z += (oz / od) * 0.7 * dt;
  }
  const dx = g.x - p.x, dz = g.z - p.z, d = Math.hypot(dx, dz);
  if (d < (p.panic > 0 ? 1 : 0.7)) { choose(w, p); return move(p, p.v, p.h, dt); }
  const nx = p.x + (dx / d) * 0.9, nz = p.z + (dz / d) * 0.9;
  // harakatlanayotgan mashina oldiga chiqmaydi
  const blocked = w.cars.some((c) => (c.v > 1 || c.ai === 'player') && Math.abs(c.x - nx) + Math.abs(c.z - nz) < 12 && circles(c).some((q) => Math.hypot(q.x - nx, q.z - nz) < 1.7));
  move(p, blocked ? 0 : p.speed * pace, Math.atan2(dx, dz), dt);
}
/** Signal: yaqin atrofdagi, mashina oldidagi piyodalar chetga shoshiladi. */
export function honk(w: World, at: Pt & { h: number }): void {
  for (const p of w.walkers) {
    const dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz);
    if (d < 5 || (d < 14 && (dx * Math.sin(at.h) + dz * Math.cos(at.h)) / d > 0.75)) scare(w, p, at, 1.8);
  }
}
export function step(w: World, dt: number): void {
  w.time += dt;
  for (const c of w.cars) if (c.ai === 'drive') updateCar(w, c, dt);
  for (const p of w.walkers) updateWalker(w, p, dt);
  const ws = w.walkers;
  for (let i = 0; i < ws.length; i++)
    for (let j = i + 1; j < ws.length; j++) {
      const a = ws[i], b = ws[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      if (Math.abs(dx) > 0.8 || Math.abs(dz) > 0.8) continue;
      const d = Math.hypot(dx, dz);
      if (d >= 0.8) continue;
      const k = (0.8 - d) / 2, ux = d ? dx / d : 1, uz = d ? dz / d : 0;
      a.x -= ux * k; a.z -= uz * k; b.x += ux * k; b.z += uz * k;
    }
  // turtilib ketsa ham trotuar chizig'idan (devorga yoki yo'lga) chiqib ketmaydi
  for (const p of ws) {
    const lx = w.lines[p.a].v, lz = w.lines[p.b].v;
    if (p.a === p.pa) p.x = Math.max(lx - 0.9, Math.min(lx + 0.9, p.x));
    if (p.b === p.pb) p.z = Math.max(lz - 0.9, Math.min(lz + 0.9, p.z));
  }
}

/**
 * Katta shaharda hayot o'yinchi atrofida to'planadi: uzoqda qolgan mashina va
 * piyodalar halqa ichidagi ko'rinmaydigan joydan qayta kiradi (har qadamda bittadan).
 */
export function recycle(w: World, at: Pt, carR: number, walkR: number, visible: (p: Pt) => boolean): void {
  const c = w.cars.find((o) => o.ai === 'drive' && !o.home && Math.hypot(o.x - at.x, o.z - at.z) > carR);
  if (c) for (let k = 0; k < 30; k++) {
    const p = randomSpot(w, c.len);
    const d = p ? Math.hypot(p.x - at.x, p.z - at.z) : 0;
    if (!p || d < carR * 0.4 || d > carR * 0.95 || visible(p) || !roomFor(w, c, p, 6)) continue;
    startOnLane(w.net, c, p, w.rnd);
    c.v = c.cruise * 0.7;
    break;
  }
  const p = w.walkers.find((o) => Math.hypot(o.x - at.x, o.z - at.z) > walkR);
  if (p) {
    const old = { ...p };
    if (!placeWalker(w, p, { ...at, r0: walkR * 0.25, r1: walkR * 0.9 }) || visible(p)) Object.assign(p, old);
  }
}

export interface CarSpec { len: number; kind: number }
export function createWorld(net: RoadNet, rnd: Rnd, specs: CarSpec[], nCars: number, nWalk: number, at?: Pt & { r: number }): World {
  const w: World = { net, lines: walkLines(net), cars: [], walkers: [], time: 0, rnd, player: null };
  for (let tries = 0; w.cars.length < nCars && tries < 40000; tries++) {
    const spec = specs[w.cars.length % specs.length], p = randomSpot(w, spec.len);
    if (!p || (at && Math.hypot(p.x - at.x, p.z - at.z) > at.r)) continue;
    const c = { ...spec, cruise: 8 + rnd() * 6, home: false, brake: false } as SimCar;
    if (!roomFor(w, c, p)) continue;
    startOnLane(net, c, p, rnd);
    w.cars.push(c);
  }
  while (w.walkers.length < nWalk) {
    const p = newWalker(w);
    if (at) placeWalker(w, p, { x: at.x, z: at.z, r0: 6, r1: Math.min(at.r, 90) });
    w.walkers.push(p);
  }
  return w;
}
export function addParked(w: World, spec: CarSpec, x: number, z: number, h: number): SimCar {
  const c: SimCar = { ...spec, x, z, h, v: 0, cruise: 9, ai: 'parked', pts: [], cum: [], s: 0, gates: [], held: false, node: [0, 0], dir: [0, 1], lane: 0, stuck: 0, brake: false, home: true };
  w.cars.push(c);
  return c;
}
