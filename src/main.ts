import * as THREE from 'three';
import { Environment, weatherLabel, Weather } from './env';
import { Humanoid, HumanoidLook } from './character';
import { loadCity } from './glbcity';
import { Minimap, Speedometer } from './hud';
import { addParked, bump, circles, createWorld, Pt, recycle, resume, scare, signalState, SimCar, step } from './sim';
import { ActionBtn, isTouchDevice, releaseTouch, setCanEnter, setSteerMode, setTouchMode, setupTouch, touch } from './touch';
import { goFullscreen, inIframe, Quality, QUALITY, savedMap, savedQuality, savedSteer, savedWeather, setupMapPicker, setupUI } from './ui';
import { angleDiff, clamp, Collider, damp, lerpAngle, mulberry32, Push, resolveCircle } from './util';
import { CAR_SPECS, Fleet, KINDS, KIND_NAMES, statsOf } from './vehicles';

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} topilmadi`);
  return el;
}
const canvas = $('game') as HTMLCanvasElement;
const startEl = $('start');
const startBtn = startEl.querySelector('.btn') as HTMLElement;
const locEl = $('loc');
const speedEl = $('speed') as HTMLCanvasElement;
const promptEl = $('prompt');
const weatherEl = $('weather');
const moneyEl = $('money');
const starsEl = $('stars');
let money = 24873;
let stars = 0;
let playerPhone = false;
const mobile = isTouchDevice;
if (inIframe) document.body.classList.add('in-iframe'); // preview'da portret rejimda ham o'ynash mumkin
if (mobile) $('how').textContent = 'Chapda joystick, o‘ngda tugmalar. Kamerani ekranning bo‘sh joyidan suring.';

/** Qora ekran o'rniga tushunarli xabar va qayta urinish. */
function fail(text: string, e?: unknown): never {
  startEl.style.display = '';
  startBtn.textContent = '↻ Qayta urinish';
  startBtn.style.setProperty('--p', '100%');
  startBtn.onclick = () => location.reload();
  const p = document.createElement('p');
  p.className = 'err';
  p.textContent = text;
  startBtn.before(p);
  throw e instanceof Error ? e : new Error(text);
}

// ---- Renderer / sahna -------------------------------------------------------
let quality = savedQuality(mobile);
let Q = QUALITY[quality];
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
} catch (e) {
  fail('Bu qurilma yoki brauzer WebGL 2 ni qo‘llamaydi. Chrome brauzerini yangilab ko‘ring.', e);
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
let contextLost = false;
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); contextLost = true; });
canvas.addEventListener('webglcontextrestored', () => { contextLost = false; });

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.25, 2000);
const env = new Environment(scene, renderer);

const mapId = savedMap();
setupMapPicker(mapId);
const city = await loadCity(mapId, scene, (f) => {
  startBtn.textContent = `Yuklanmoqda… ${Math.round(f * 100)}%`;
  startBtn.style.setProperty('--p', `${Math.round(f * 100)}%`);
}).catch((e) => fail('Shahar modeli yuklanmadi. Internet aloqasini tekshirib, qayta urining.', e));
const { data, grid, groundY } = city;
const rnd = mulberry32(20261222);

// ---- Qahramon holati --------------------------------------------------------
const [SX, SZ, SH] = data.spawn;
let mode: 'foot' | 'car' = 'foot';
let px = SX;
let py = groundY(SX, SZ);
let pz = SZ;
let hvx = 0; // gorizontal tezlik
let hvz = 0;
let vy = 0;
let grounded = true;
let heading = SH;
let jumpQueued = false;
let stagger = 0;

let carEntry: SimCar | null = null;
let carX = 0;
let carZ = 0;
let carHeading = 0;
let carSpeed = 0;
let steerNow = 0;

let health = 100;
let calm = 0; // oxirgi zarbadan beri o'tgan vaqt
let paused = false;
let started = false;

let yaw = SH + Math.PI; // kamera burchagi
let pitch = 0.2;
let dist = 5.2;
let userCamTimer = 0;
let dragging = false;

const keys = new Set<string>();
const held = (...codes: string[]): boolean => codes.some((c) => keys.has(c));

// ---- Mashinalar va piyodalar -------------------------------------------------
const world = createWorld(data.net, rnd, CAR_SPECS, Q.nCars, Q.nWalk, { x: SX, z: SZ, r: Math.min(Q.cars, 260) });
const spotsNear = [...data.parked].sort((a, b) => Math.hypot(a[0] - SX, a[1] - SZ) - Math.hypot(b[0] - SX, b[1] - SZ));
const PARK_ORDER = ['sports', 'suv', 'sedan', 'hatchback', 'van', 'taxi', 'byd', 'mercedes'] as const;
spotsNear.slice(0, 18).forEach(([x, z, h], i) => {
  const spec = CAR_SPECS[KINDS.indexOf(PARK_ORDER[i % PARK_ORDER.length])];
  addParked(world, spec, x, z, h ? Math.PI / 2 : 0);
});
const fleet = new Fleet(scene, world.cars, rnd);

const SKINS = [0xc68a5c, 0x9a6443, 0xd9a679, 0xe3b48c, 0xb87a50];
const HAIRS = [0x0d0b0a, 0x1d1410, 0x3a2616, 0x5c4430, 0x77716a];
const SHIRTS = [0xa12a30, 0x24508f, 0xdedede, 0x26282d, 0xc9962a, 0x2f7048, 0x79818c, 0x6d3a80, 0xd98fa0, 0x3a8a98, 0x8a5a3a];
const PANTS = [0x1d2a44, 0x222326, 0x5a4a3a, 0x3b3f4a, 0x8a8068, 0x34506e];
const SHOES = [0xe4e4e0, 0x17171a, 0x5a3a24, 0x8d2f2f];
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)];
/** Erkak va ayollar: bo'y, gavda, soch, kiyim va rang har xil. */
const randomLook = (i: number): HumanoidLook => {
  const woman = i % 2 === 1;
  return {
    woman,
    height: woman ? 1.56 + rnd() * 0.16 : 1.68 + rnd() * 0.2,
    build: woman ? 0.86 + rnd() * 0.1 : 0.96 + rnd() * 0.16,
    skin: pick(SKINS), hair: pick(HAIRS), top: pick(SHIRTS), bottom: pick(PANTS), boots: pick(SHOES),
    hairStyle: woman ? pick(['long', 'long', 'bun', 'scarf'] as const) : pick(['short', 'short', 'short', 'cap'] as const),
    sleeves: rnd() < 0.5 ? 'long' : 'short',
    legs: woman ? pick(['skirt', 'skirt', 'pants'] as const) : rnd() < 0.2 ? 'shorts' : 'pants',
    backpack: rnd() < 0.22 ? pick(SHIRTS) : undefined,
  };
};
const hums = world.walkers.map((_, i) => {
  const hum = new Humanoid(randomLook(i));
  scene.add(hum.root);
  return hum;
});
const greeted = new Map<number, number>(); // piyoda -> oxirgi salom vaqti
const phoneUntil = new Array<number>(world.walkers.length).fill(0); // piyoda telefonda gaplashgani qadar vaqt

// Rasmdagi personaj: oq futbolka, qora shim, qisqa soch, terisi jigarrang
const player = new Humanoid({ height: 1.85, build: 1.08, skin: 0x8a5a3c, hair: 0x0d0b0a, top: 0xf0f0ec, bottom: 0x1b1c21, boots: 0xf0f0ee });
scene.add(player.root);

/** O'yinchi harakati: salom, musht, engashish, telefon, o'tirish. */
function doPlayerAction(a: ActionBtn): void {
  if (!started || paused || mode !== 'foot') return;
  switch (a) {
    case 'wave': player.wave(); break;
    case 'punch': player.doPunch(); break;
    case 'bend': player.doBend(); break;
    case 'phone': playerPhone = !playerPhone; player.setPhone(playerPhone); break;
    case 'sit': player.setSit(!player.isSitting()); player.setPhone(false); playerPhone = false; break;
  }
}

// ---- Kiritish ---------------------------------------------------------------
function toggleCar(): void {
  if (!started || paused) return;
  if (mode === 'car') exitCar();
  else {
    const c = nearestCar();
    if (c) enterCar(c);
  }
}
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (!started || e.repeat) return;
  if (e.code === 'KeyE') toggleCar();
  if (e.code === 'Space' && mode === 'foot') jumpQueued = true;
  if (e.code === 'KeyF') doPlayerAction('wave');
  if (e.code === 'KeyG') doPlayerAction('punch');
  if (e.code === 'KeyB') doPlayerAction('bend');
  if (e.code === 'KeyT') doPlayerAction('phone');
  if (e.code === 'KeyC') doPlayerAction('sit');
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

/** Kursor qulfi ishlamasa ham sichqoncha tugmasini bosib aylantirish ishlaydi. */
function lockPointer(): void {
  if (mobile) return;
  try {
    (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
  } catch { /* ixtiyoriy */ }
}
canvas.addEventListener('mousedown', () => {
  if (!started || mobile) return;
  dragging = true;
  lockPointer();
});
window.addEventListener('mouseup', () => (dragging = false));
function look(dx: number, dy: number): void {
  yaw -= dx;
  pitch = clamp(pitch + dy, -0.3, 1.1);
  userCamTimer = 1.8;
}
window.addEventListener('mousemove', (e) => {
  if (started && !paused && (document.pointerLockElement === canvas || dragging)) look(e.movementX * 0.003, e.movementY * 0.002);
});
canvas.addEventListener('wheel', (e) => { dist = clamp(dist + e.deltaY * 0.006, 2.6, 14); }, { passive: true });

/** KAMERA tugmasi: kamera masofasi qadamlari bo'yicha almashinadi. */
function cycleCamera(): void {
  if (!started || paused) return;
  const steps = [4.2, 6.5, 9.5, 12.5];
  dist = steps.find((d) => d > dist + 0.3) ?? steps[0];
  userCamTimer = 1.2;
}
startEl.addEventListener('click', () => {
  if (!ready) return;
  started = true;
  startEl.style.display = 'none';
  if (mobile && !inIframe) void goFullscreen();
  else lockPointer();
});

// ---- To'qnashuvlar ----------------------------------------------------------
const CAR_R = 0.92;
const STEP_UP = 0.5; // shundan past buyum ustiga chiqish mumkin
/** Oyoq ostidagi balandlik: yer, skameyka yoki mashina usti. */
function floorAt(x: number, z: number, y: number): number {
  let f = groundY(x, z);
  for (const c of grid.near(x, z, 0.15)) if (c.top <= y + STEP_UP && c.top > f) f = c.top;
  return f;
}
/** Mashinalar doiralari (o'yinchi haydayotganidan tashqari). */
function carPush(x: number, z: number, r: number, y: number): Push {
  const sx = x, sz = z;
  let hit = false;
  if (y < 1.2) for (const c of world.cars) {
    if (c === carEntry || Math.abs(c.x - x) > 8 || Math.abs(c.z - z) > 8) continue;
    for (const p of circles(c)) {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 0.01, min = r + CAR_R;
      if (d >= min) continue;
      hit = true;
      x = p.x + (dx / d) * min;
      z = p.z + (dz / d) * min;
    }
  }
  const l = Math.hypot(x - sx, z - sz);
  return { x, z, hit, nx: l ? (x - sx) / l : 0, nz: l ? (z - sz) / l : 0 };
}
const solidNear = (x: number, z: number, r: number, y: number): Collider[] => grid.near(x, z, r + 0.5).filter((c) => c.top > y + STEP_UP);

function nearestCar(): SimCar | null {
  let best: SimCar | null = null;
  let bd = 2.9;
  for (const c of world.cars) {
    if (c.v > 5 || Math.abs(c.x - px) > 8 || Math.abs(c.z - pz) > 8) continue;
    for (const p of circles(c)) {
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < bd) { bd = d; best = c; }
    }
  }
  return best;
}
function enterCar(c: SimCar): void {
  c.ai = 'player';
  c.held = false;
  c.v = 0;
  carEntry = c;
  mode = 'car';
  carX = c.x;
  carZ = c.z;
  carHeading = c.h;
  carSpeed = steerNow = 0;
  userCamTimer = 0;
  setTouchMode('car');
  player.root.visible = false;
  speedEl.hidden = false;
}
function exitCar(force = false): void {
  const c = carEntry;
  if (!c || (!force && Math.abs(carSpeed) > 4)) return; // tez ketayotganda tushib bo'lmaydi
  c.ai = 'parked';
  c.v = 0;
  carEntry = null;
  mode = 'foot';
  // haydovchi eshigi (chap), band bo'lsa o'ng tomon, orqa yoki old
  const s = Math.sin(carHeading), k = Math.cos(carHeading), side = 1.95, end = c.len / 2 + 0.9;
  const spots = [[k * side, -s * side], [-k * side, s * side], [-s * end, -k * end], [s * end, k * end]].map(([x, z]) => [carX + x, carZ + z]);
  const free = spots.find(([x, z]) => !resolveCircle(x, z, 0.4, solidNear(x, z, 0.4, 0)).hit && !carPush(x, z, 0.4, 0).hit) ?? spots[0];
  px = free[0];
  pz = free[1];
  py = groundY(px, pz);
  hvx = hvz = vy = carSpeed = 0;
  grounded = true;
  heading = carHeading;
  const pose = fleet.poses[world.cars.indexOf(c)];
  Object.assign(pose, { pitch: 0, roll: 0, steer: 0 });
  player.root.visible = true;
  speedEl.hidden = true;
  setTouchMode('foot');
}

// ---- Jon --------------------------------------------------------------------
function hurt(amount: number): void {
  if (calm < 1) return;
  calm = 0;
  stars = Math.min(5, stars + 1);
  starsEl.textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
  health -= amount;
  if (health > 0) return;
  // hushdan ketsa boshlang'ich joyda tiklanadi
  exitCar(true);
  [px, pz, heading] = data.spawn;
  py = groundY(px, pz);
  yaw = heading + Math.PI;
  hvx = hvz = vy = 0;
  snapCamera();
  health = 100;
}
function updateHealth(dt: number): void {
  calm += dt;
  if (calm > 6) health = Math.min(100, health + 5 * dt);
  if (mode === 'foot' && py < 1.2 && world.cars.some((c) => c.ai === 'drive' && c.v > 2 && Math.abs(c.x - px) < 7 && Math.abs(c.z - pz) < 7 && circles(c).some((q) => Math.hypot(q.x - px, q.z - pz) < CAR_R + 0.55))) hurt(25);
  ui.health(health);
}

// ---- Yangilash --------------------------------------------------------------
function updateFoot(dt: number): void {
  if (player.isSitting()) { // o'tirgan holatda joyidan qozmaydi, faqat turishi mumkin
    hvx = hvz = vy = 0;
    player.root.position.set(px, py, pz);
    player.root.rotation.y = heading;
    player.update(dt, 0);
    return;
  }
  // Kamera orqasidan qaraganda oldinga (fx, fz) va o'ngga (rx, rz) yo'nalishlar
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx;
  const ix = (held('KeyD', 'ArrowRight') ? 1 : 0) - (held('KeyA', 'ArrowLeft') ? 1 : 0) + touch.x;
  const iz = (held('KeyW', 'ArrowUp') ? 1 : 0) - (held('KeyS', 'ArrowDown') ? 1 : 0) + touch.y;
  let dx = rx * ix + fx * iz;
  let dz = rz * ix + fz * iz;
  const len = Math.hypot(dx, dz);
  if (len > 0) { dx /= len; dz /= len; }
  // joystick chetigacha surilsa ham yuguradi; kichik surishda sekin yuradi
  const sprint = held('ShiftLeft', 'ShiftRight') || touch.run || Math.hypot(touch.x, touch.y) > 0.98;
  if (stagger > 0) stagger -= dt; // piyoda bilan to'qnashganda sekinlashadi
  const target = (len > 0.12 ? (sprint ? 7 : 1.2 + 1.8 * Math.min(1, len)) : 0) * (stagger > 0 ? 0.35 : 1);
  const k = damp(grounded ? (len > 0 ? 9 : 12) : 2.5, dt);
  hvx += (dx * target - hvx) * k;
  hvz += (dz * target - hvz) * k;
  px += hvx * dt;
  pz += hvz * dt;
  const v = Math.hypot(hvx, hvz);
  if (v > 0.3) heading = lerpAngle(heading, Math.atan2(hvx, hvz), damp(11, dt));

  if (jumpQueued && grounded) { vy = 6.2; grounded = false; }
  jumpQueued = false;

  for (let n = 0; n < 2; n++) { // burchaklarda ikki marta
    const a = resolveCircle(px, pz, 0.36, solidNear(px, pz, 0.36, py)), b = carPush(a.x, a.z, 0.36, py);
    px = b.x;
    pz = b.z;
    if (!a.hit && !b.hit) break;
    // devorga tiralganda tezlik devor bo'ylab sirpanadi
    for (const h of [a, b]) {
      const into = Math.min(0, hvx * h.nx + hvz * h.nz);
      hvx -= h.nx * into;
      hvz -= h.nz * into;
    }
  }
  const floor = floorAt(px, pz, py);
  if (grounded && floor > py - STEP_UP) py += (floor - py) * damp(18, dt); // bordyurga silliq chiqadi
  else {
    grounded = false;
    vy -= 19 * dt;
    py += vy * dt;
    if (py <= floor && vy <= 0) { py = floor; vy = 0; grounded = true; }
  }

  player.root.position.set(px, py, pz);
  player.root.rotation.y = heading;
  player.update(dt, grounded ? v : v * 0.4, grounded ? 'none' : 'jump');

  // kamera qo'yib yuborilsa, yurish yo'nalishiga asta buriladi (telefonda bir qo'l bilan o'ynash uchun)
  if (mobile && userCamTimer <= 0 && v > 1) yaw += Math.sin(angleDiff(yaw, heading + Math.PI)) * damp(0.9, dt);
}

function updateCar(dt: number): void {
  const c = carEntry!, s = statsOf(c), pose = fleet.poses[world.cars.indexOf(c)];
  const throttle = (held('KeyW', 'ArrowUp') || touch.gas ? 1 : 0) - (held('KeyS', 'ArrowDown') || touch.brake ? 1 : 0);
  const wanted = clamp((held('KeyD', 'ArrowRight') ? 1 : 0) - (held('KeyA', 'ArrowLeft') ? 1 : 0) + touch.steer, -1, 1);
  steerNow += (wanted - steerNow) * damp(8, dt); // rul silliq buriladi
  const before = carSpeed;
  if (throttle > 0) carSpeed += (carSpeed < 0 ? 20 : s.acc * (1 - Math.max(0, carSpeed) / s.max)) * dt;
  else if (throttle < 0) carSpeed += (carSpeed > 0.3 ? -20 : -5) * dt;
  else carSpeed -= carSpeed * 0.35 * dt + Math.sign(carSpeed) * Math.min(Math.abs(carSpeed), 0.8 * dt);
  if (held('Space')) carSpeed -= Math.sign(carSpeed) * Math.min(Math.abs(carSpeed), 26 * dt);
  carSpeed = clamp(carSpeed, -7, s.max);

  // velosiped modeli: burilish g'ildiraklar orasiga, katta tezlikda shina ushlashiga bog'liq
  const angle = steerNow * 0.6 * (1 - 0.72 * clamp(Math.abs(carSpeed) / 32, 0, 1));
  const base = s.axles[1] - s.axles[0], lim = s.grip / Math.max(1, Math.abs(carSpeed));
  const rate = clamp((carSpeed / base) * Math.tan(angle), -lim, lim);
  carHeading -= rate * dt;
  carX += Math.sin(carHeading) * carSpeed * dt;
  carZ += Math.cos(carHeading) * carSpeed * dt;

  // kuzov bo'ylab doiralar alohida tekshiriladi: burchagi bilan ham devorga kirmaydi
  let impact = 0;
  const me = { x: carX, z: carZ, h: carHeading, len: c.len };
  for (const q of circles(me)) {
    const off = [q.x - me.x, q.z - me.z];
    const a = resolveCircle(carX + off[0], carZ + off[1], CAR_R, solidNear(carX + off[0], carZ + off[1], CAR_R, 0));
    const b = carPush(a.x, a.z, CAR_R, 0);
    const mx = b.x - carX - off[0], mz = b.z - carZ - off[1];
    if (!a.hit && !b.hit) continue;
    carX += mx;
    carZ += mz;
    const l = Math.hypot(mx, mz) || 1, dir = (Math.sin(carHeading) * mx + Math.cos(carHeading) * mz) / l;
    impact = Math.max(impact, Math.abs(dir));
    // zarba mashinani devor bo'ylab buradi
    carHeading += clamp(((off[1] * mx - off[0] * mz) / (c.len * c.len)) * 1.2, -0.05, 0.05);
  }
  if (impact) {
    const lost = Math.abs(carSpeed) * impact;
    if (lost > 11) hurt((lost - 11) * 2);
    carSpeed *= 1 - 0.75 * impact ** 2;
    if (impact < 0.35) carSpeed *= 1 - 0.8 * dt; // devorga ishqalanish
  }
  Object.assign(c, { x: carX, z: carZ, h: carHeading, v: Math.abs(carSpeed), brake: throttle < 0 || held('Space') });

  const acc = clamp((carSpeed - before) / Math.max(dt, 0.001), -20, 12), side = rate * carSpeed;
  pose.pitch += (-acc * 0.0032 - pose.pitch) * damp(7, dt);
  pose.roll += (clamp(side * 0.006, -0.06, 0.06) - pose.roll) * damp(7, dt);
  pose.steer = -steerNow * 0.5;
  player.root.position.set(carX, 0, carZ);
}

const focus = new THREE.Vector3(px, py + 1.55, pz);
/** Personaj boshqa joyga ko'chirilganda kamera shahar oralab uchib o'tmaydi. */
const snapCamera = (): void => { focus.set(px, py + 1.55, pz); camDist = 1; };
const want = new THREE.Vector3();
let camDist = dist;
function updateCamera(dt: number): void {
  if (touch.lookDx || touch.lookDy) {
    look(touch.lookDx * 0.0062, touch.lookDy * 0.0042);
    touch.lookDx = touch.lookDy = 0;
  }
  if (userCamTimer > 0) userCamTimer -= dt;
  const car = mode === 'car', sp = Math.abs(carSpeed);
  if (car && userCamTimer <= 0 && carSpeed > -0.5) {
    yaw = lerpAngle(yaw, carHeading + Math.PI, damp(1.2 + Math.min(2.4, sp * 0.2), dt));
    pitch += (0.2 - pitch) * damp(1.5, dt);
  }
  // piyodada kamera GTA uslubida biroz o'ng yelkadan qaraydi
  let shoulder = car ? 0 : 0.35;
  while (shoulder > 0.02 && grid.inWall(px + Math.cos(yaw) * shoulder, py + 1.55, pz - Math.sin(yaw) * shoulder, 0.3)) shoulder -= 0.1; // devor yonida markazga qaytadi
  shoulder = Math.max(0, shoulder);
  if (car) want.set(carX, groundY(carX, carZ) + 1.45 + (statsOf(carEntry!).len - 4.5) * 0.25, carZ);
  else want.set(px + Math.cos(yaw) * shoulder, py + 1.55, pz - Math.sin(yaw) * shoulder);
  const k = damp(car ? 16 : 13, dt);
  focus.x += (want.x - focus.x) * (car ? 1 : k);
  focus.z += (want.z - focus.z) * (car ? 1 : k);
  focus.y += (want.y - focus.y) * k;

  const long = car ? dist + 0.6 + statsOf(carEntry!).len * 0.32 + sp * 0.05 : dist;
  const cp = Math.cos(pitch), dx = Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = Math.cos(yaw) * cp;
  let free = long;
  for (let d = 0.15; d <= long; d += 0.25) { // kamera bino ichiga kirmaydi
    if (!grid.inWall(focus.x + dx * d, focus.y + dy * d, focus.z + dz * d, 0.3)) continue;
    free = Math.max(0.05, d - 0.3);
    break;
  }
  camDist = free < camDist ? free : camDist + (free - camDist) * damp(4, dt);
  const cx = focus.x + dx * camDist, cz = focus.z + dz * camDist;
  camera.position.set(cx, Math.max(groundY(cx, cz) + 0.35, focus.y + dy * camDist), cz);
  camera.lookAt(focus);
  // personaj kameraga juda yaqin kelsa ekranni to'smaydi
  if (!car) player.root.visible = camDist > 1.1;
  const fov = (camera.aspect < 1 ? 72 : 58) + (car ? Math.min(12, sp * 0.3) : 0);
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * damp(4, dt);
    camera.updateProjectionMatrix();
  }
}

const view = new THREE.Frustum();
const sphere = new THREE.Sphere(new THREE.Vector3(), 3);
const inView = (p: Pt): boolean => {
  sphere.center.set(p.x, 1, p.z);
  return view.intersectsSphere(sphere) && Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 120;
};

function updateTrafficAndWalkers(dt: number): void {
  const car = mode === 'car';
  world.player = !started ? null : car
    ? { x: carX, z: carZ, v: Math.abs(carSpeed), h: carHeading + (carSpeed < 0 ? Math.PI : 0), car: true }
    : { x: px, z: pz, v: Math.hypot(hvx, hvz), h: heading, car: false };
  step(world, dt);
  const fx = car ? carX : px, fz = car ? carZ : pz;
  recycle(world, { x: fx, z: fz }, Q.cars * 0.95, Q.people * 1.1, inView);

  // o'yinchi ↔ piyoda, haydalayotgan mashina ↔ piyoda
  for (const p of world.walkers) {
    if (Math.abs(p.x - fx) > 9 || Math.abs(p.z - fz) > 9) continue;
    if (!car && started) {
      const dx = px - p.x, dz = pz - p.z, d = Math.hypot(dx, dz);
      if (d < 0.75 && py < 1.5 && p.state !== 'down') {
        const fast = Math.hypot(hvx, hvz) > 5;
        bump(p, { x: px, z: pz }, fast);
        px = p.x + (dx / (d || 1)) * 0.75;
        pz = p.z + (dz / (d || 1)) * 0.75;
        stagger = fast ? 0.6 : 0.4;
      }
    } else if (carEntry && Math.abs(carSpeed) > 1 && p.state !== 'down' && circles(carEntry).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < CAR_R + 0.4)) {
      const hard = Math.abs(carSpeed) > 4;
      bump(p, carEntry, hard);
      carSpeed *= 0.85;
      // atrofdagilar qochadi
      if (hard) for (const o of world.walkers) if (o !== p && Math.hypot(o.x - p.x, o.z - p.z) < 18) scare(world, o, p, 5);
    }
  }
  world.cars.forEach((c) => {
    // o'yinchi uzoqlashsa, qoldirilgan mashina harakatni davom ettiradi (hovlidagilar emas)
    if (c.ai === 'parked' && !c.home && Math.hypot(c.x - px, c.z - pz) > 60 && !inView(c)) resume(world, c);
  });
  fleet.update(dt, camera.position.x, camera.position.z, Q.cars, Q.carLod, groundY, carSpeed);

  world.walkers.forEach((p, i) => {
    const hum = hums[i], { root } = hum;
    const d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
    root.visible = d < Q.people;
    if (!root.visible) return;
    if (d < 40) { // turtilgan yoki qochayotgan piyoda ham devorga kirmaydi
      const out = resolveCircle(p.x, p.z, 0.25, grid.near(p.x, p.z, 0.3).filter((c) => c.wall));
      p.x = out.x;
      p.z = out.z;
    }
    const y = groundY(p.x, p.z);
    const jumpTo = Math.hypot(root.position.x - p.x, root.position.z - p.z) > 3;
    root.position.set(p.x, jumpTo ? y : root.position.y + (y - root.position.y) * damp(10, dt), p.z);
    root.rotation.y = lerpAngle(root.rotation.y, p.h, damp(9, dt));
    // yaqinlashgan o'yinchiga qaraydi, ba'zan qo'l silkiydi
    let lookAt = 0;
    const near = started && !car ? Math.hypot(px - p.x, pz - p.z) : 99;
    if (near < 5 && p.state !== 'down') {
      const a = angleDiff(root.rotation.y, Math.atan2(px - p.x, pz - p.z));
      if (Math.abs(a) < 2) lookAt = clamp(a, -1.1, 1.1);
      if (near < 3.5 && Math.abs(a) < 1 && p.panic <= 0 && p.state !== 'react' && world.time - (greeted.get(i) ?? -99) > 25) {
        greeted.set(i, world.time);
        if (i % 2 === 0) hum.wave();
      }
    }
    hum.setShadow(d < 45);
    // dam olgan / svetoforda kutgan piyodalar telefonda gaplashadi
    if ((p.state === 'idle' || p.state === 'wait') && world.time > phoneUntil[i]) phoneUntil[i] = world.time + 3 + rnd() * 4;
    hum.setPhone(p.state === 'idle' || p.state === 'wait');
    hum.update(dt, p.v, p.state === 'down' ? (p.timer > 1.2 ? 'down' : 'none') : p.panic > 0 || p.state === 'react' ? 'scared' : 'none', lookAt, d > 60 ? 0.1 : d > 28 ? 0.045 : 0);
  });
}

/** Hudud nomi: joylashuv va xaritaga qarab. */
function districtName(x: number, z: number): string {
  const d = Math.hypot(x, z);
  if (mapId === 'tashkent') {
    if (x < -500) return 'Kanal bo‘yi';
    if (d < 95) return 'Markaz';
    return d < 245 ? 'Panel uylar massivi' : 'Mahalla';
  }
  if (x < -116) return 'Kanal bo‘yi hududi';
  if (x > 116) return 'Turar joy hududi';
  return d < 100 ? 'Markaziy blok' : 'O‘rta shahar';
}

// ---- HUD --------------------------------------------------------------------
const minimap = new Minimap($('minimap') as HTMLCanvasElement, city);
const speedo = new Speedometer(speedEl);
let hudTimer = 0;
const setText = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; };
function updateHud(dt: number, x: number, z: number): void {
  const car = mode === 'car';
  if (car) speedo.draw(Math.abs(carSpeed) * 3.6, statsOf(carEntry!).max * 3.6, carSpeed < -0.3);
  if (car && started && Math.abs(carSpeed) > 5) { // haydash — taksi/tashish daromadi
    money += Math.abs(carSpeed) * dt * 0.6;
    setText(moneyEl, `$${String(Math.floor(money)).padStart(8, '0')}`);
  }
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 1 / 20; // xarita sekundiga 20 marta yetarli
  setText(locEl, `${districtName(x, z)} · ${env.clock()}`);
  setText(weatherEl, `${weatherLabel(env.weather)} · ${car ? KIND_NAMES[KINDS[carEntry!.kind]] : 'Piyoda'}`);
  const near = started && !car && !!nearestCar();
  setCanEnter(near);
  const prompt = !started || mobile ? (near ? 'O‘TIR — mashinaga o‘tirish' : '') : car ? '[E] Mashinadan tushish' : near ? '[E] Mashinaga o‘tirish' : '';
  if (prompt) setText(promptEl, prompt);
  promptEl.style.opacity = prompt ? '1' : '0';
  minimap.draw(x, z, car ? carHeading : heading, yaw, car, world);
}

// ---- Grafika sifati va 60 FPS nazorati ---------------------------------------
let scaleNow = 1; // FPS tushsa ichki o'lcham kamayadi (0.6 .. 1)
let slow = 0;
let fast = 0;
let frames = 0;
let frameTime = 0;
function applySize(): void {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.ratio) * scaleNow);
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
function watchFps(raw: number): void {
  if (raw > 0.5) return; // boshqa oynadan qaytish
  frames++;
  frameTime += raw;
  if (frameTime < 1) return;
  const fps = frames / frameTime;
  frames = frameTime = 0;
  slow = fps < 50 ? slow + 1 : 0;
  fast = fps > 57 ? fast + 1 : 0;
  if (slow >= 2 && scaleNow > 0.6) { scaleNow = Math.max(0.6, scaleNow - 0.1); slow = 0; applySize(); }
  if (fast >= 8 && scaleNow < 1) { scaleNow = Math.min(1, scaleNow + 0.1); fast = 0; applySize(); }
  ui.fps(`${Math.round(fps)} FPS · ${Math.round(scaleNow * 100)}% · ${renderer.info.render.calls} chizish · ${Math.round(renderer.info.render.triangles / 1000)}k uchburchak`);
}
/** Grafika sifatini darhol qo'llash. */
function applyQuality(q: Quality): void {
  quality = q;
  Q = QUALITY[q];
  scaleNow = 1;
  env.setShadow(Q.shadow, Q.range);
  env.setFar(Q.far);
  camera.far = Q.far * 1.05;
  applySize();
  city.update(px, pz, Q, true);
}
const initialWeather = savedWeather();
env.setWeather(initialWeather);
const ui = setupUI({
  quality, map: mapId, weather: initialWeather, onQuality: applyQuality, onSteer: setSteerMode,
  onWeather: (w: Weather | 'auto') => env.setWeather(w),
  onPause: (p) => {
    paused = p;
    keys.clear();
    releaseTouch();
    if (p) document.exitPointerLock?.();
  },
});
window.addEventListener('resize', applySize);
setupTouch(canvas, savedSteer(), () => { if (started && !paused && mode === 'foot') jumpQueued = true; }, toggleCar, (a) => doPlayerAction(a), cycleCamera);

// ---- Asosiy sikl ------------------------------------------------------------
const clock = new THREE.Clock();
let ready = false;
function frame(): void {
  const raw = clock.getDelta();
  if (contextLost) return;
  if (paused) { renderer.render(scene, camera); return; }
  const dt = Math.min(raw, 0.05);
  if (started) {
    if (mode === 'foot') updateFoot(dt);
    else updateCar(dt);
  } else {
    yaw += dt * 0.06; // boshlash oynasida kamera sekin aylanadi
    player.root.position.set(px, py, pz);
    player.root.rotation.y = heading;
    player.update(dt, 0);
  }
  updateCamera(dt);
  camera.updateMatrixWorld();
  view.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  updateTrafficAndWalkers(dt);
  updateHealth(dt);
  const fx = mode === 'car' ? carX : px, fz = mode === 'car' ? carZ : pz;
  env.update(dt, camera.position, fx, fz);
  city.setSignals(signalState('z', world.time, data.net.cycle), signalState('x', world.time, data.net.cycle));
  city.update(fx, fz, Q);
  updateHud(dt, fx, fz);
  renderer.render(scene, camera);
  if (ready) watchFps(raw);
}

applyQuality(quality);
frame(); // birinchi kadr yuklash oynasi ortida chiziladi: shaderlar tayyor bo'ladi
ready = true;
startBtn.textContent = '▶ Boshlash';
renderer.setAnimationLoop(frame);

/** ?debug bilan ochilganda brauzer sinovlari uchun holat. */
declare global { interface Window { __tc?: unknown } }
if (new URLSearchParams(location.search).has('debug')) {
  window.__tc = {
    world, city, renderer, env, camera,
    state: () => ({ mode, started, paused, x: mode === 'car' ? carX : px, y: py, z: mode === 'car' ? carZ : pz, heading: mode === 'car' ? carHeading : heading, speed: mode === 'car' ? carSpeed : Math.hypot(hvx, hvz), yaw, pitch, health, grounded, quality, scaleNow, camDist }),
    teleport: (x: number, z: number, h = heading) => { px = x; pz = z; py = groundY(x, z); heading = h; yaw = h + Math.PI; hvx = hvz = 0; snapCamera(); },
    view: (y: number, p: number, d?: number) => { yaw = y; pitch = p; if (d) dist = d; userCamTimer = 9; },
  };
}
