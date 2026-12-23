// Trafik va piyodalar AI sinovi: har ikki shaharning haqiqiy yo'l tarmog'ida (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addParked, bump, circles, createWorld, honk, recycle, resume, scare, signalState, step } from '../src/sim.ts';
import { mulberry32, ColliderGrid, resolveCircle } from '../src/util.ts';

function cityOf(name) {
  const b = fs.readFileSync(new URL(`../assets/game/${name}.glb`, import.meta.url));
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()).scenes[0].extras.city;
}
const SPECS = [4.7, 4.7, 4.5, 4.8, 5.3, 8.6, 7.4, 4.1].map((len, kind) => ({ len, kind }));

for (const [name, nCars, area] of [['center', 28, undefined], ['tashkent', 34, { x: 20, z: 64, r: 230 }]]) {
  const city = cityOf(name);
  test(`${name}: 10 daqiqalik trafik va piyodalar`, () => {
    const w = createWorld(city.net, mulberry32(5), SPECS, nCars, 40, area);
    assert.equal(w.cars.length, nCars);
    const grid = new ColliderGrid(city.colliders.map(([minX, maxX, minZ, maxZ, top, wall]) => ({ minX, maxX, minZ, maxZ, top, wall: !!wall })));
    const inRoad = (v) => city.net.c.findIndex((c, i) => Math.abs(v - c) < city.net.hw[i]);
    const seen = { ran: 0, overlap: 0, jay: 0, inWall: 0, turns: 0, crossings: 0, stuck: 0, hitWalker: 0, offRoad: 0 };
    const dt = 1 / 30, prev = new Map();
    for (let n = 0; n < 600 / dt; n++) {
      step(w, dt);
      for (const c of w.cars) {
        const g = c.gates[0], front = g.at - c.s - c.len / 2, old = prev.get(c);
        if (old && old.g === g && old.front > -0.2 && front <= -0.2) {
          if (signalState(g.dx ? 'x' : 'z', w.time, city.net.cycle) === 'red') seen.ran++;
          if (g.turn) seen.turns++;
        }
        prev.set(c, { g, front });
        if (c.stuck > 90) seen.stuck++;
        if (n % 10 === 0) for (const q of circles(c)) if (inRoad(q.x) < 0 && inRoad(q.z) < 0) seen.offRoad++;
      }
      if (n % 5 === 0) {
        for (let i = 0; i < w.cars.length; i++) for (let j = i + 1; j < w.cars.length; j++) {
          const a = w.cars[i], b = w.cars[j];
          if (Math.hypot(a.x - b.x, a.z - b.z) < 10 && circles(a).some((p) => circles(b).some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 1.7))) seen.overlap++;
        }
        for (const p of w.walkers) {
          if (p.crossing && p.state === 'walk' && p.v) seen.crossings++;
          if ((inRoad(p.x) >= 0 || inRoad(p.z) >= 0) && !p.crossing) seen.jay++;
          if (grid.near(p.x, p.z, 0.1).some((c) => c.wall)) seen.inWall++;
          if (w.cars.some((c) => c.v > 2 && circles(c).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1.1))) seen.hitWalker++;
        }
      }
    }
    console.log(name, seen);
    assert.equal(seen.ran, 0, 'qizilda chiziqdan o\'tish');
    assert.equal(seen.overlap, 0, 'mashinalar ustma-ust');
    assert.equal(seen.jay, 0, 'zebradan tashqarida yo\'l kesish');
    assert.equal(seen.inWall, 0, 'piyoda bino ichida');
    assert.equal(seen.stuck, 0, 'tiqilib qolgan mashina');
    assert.equal(seen.hitWalker, 0, 'mashina piyodani urdi');
    assert.equal(seen.offRoad, 0, 'mashina yo\'ldan chiqdi');
    assert.ok(seen.turns > 50 && seen.crossings > 50);
  });

  test(`${name}: o'yinchi atrofida qayta joylash va mashinani qaytarish`, () => {
    const w = createWorld(city.net, mulberry32(9), SPECS, 20, 20, area);
    const at = { x: city.net.c[1] + 20, z: city.net.c[1] + 20 };
    for (let n = 0; n < 3000; n++) { step(w, 1 / 30); recycle(w, at, 160, 70, () => false); }
    assert.ok(w.cars.filter((c) => Math.hypot(c.x - at.x, c.z - at.z) < 200).length > 14);
    const c = w.cars[0];
    c.ai = 'parked';
    c.x = at.x; c.z = at.z;
    assert.ok(resume(w, c));
    assert.equal(c.ai, 'drive');
  });

  test(`${name}: joylashuv`, () => {
    const near = (x, z, pad) => city.net.c.some((c, i) => Math.abs(x - c) < city.net.hw[i] + pad || Math.abs(z - c) < city.net.hw[i] + pad);
    const walls = city.colliders.filter((c) => c[5]);
    for (const [x, z] of city.trees) assert.ok(!walls.some((b) => x > b[0] && x < b[1] && z > b[2] && z < b[3]), `daraxt binoda ${x},${z}`);
    if (name === 'center') for (const [x, z] of city.trees) assert.ok(!near(x, z, 0.2), `daraxt yo'lda ${x},${z}`);
    for (const [x, z] of city.lamps) assert.ok(!near(x, z, 0.2), `chiroq yo'lda ${x},${z}`);
    for (const b of walls) assert.ok(!near(b[0], b[2], 0) || b[1] - b[0] > 0, 'bino');
    const w = createWorld(city.net, mulberry32(1), SPECS, 0, 0);
    for (const [x, z, h] of city.parked) addParked(w, SPECS[0], x, z, h ? Math.PI / 2 : 0);
    for (const c of w.cars) for (const q of circles(c)) assert.ok(!walls.some((b) => q.x > b[0] - 0.9 && q.x < b[1] + 0.9 && q.z > b[2] - 0.9 && q.z < b[3] + 0.9));
  });
}

test('piyoda silliq harakat qiladi: tezlik va yo\'nalish sakramaydi', () => {
  const city = cityOf('center'), w = createWorld(city.net, mulberry32(4), SPECS, 10, 20), dt = 1 / 30;
  for (let n = 0; n < 9000; n++) {
    const old = w.walkers.map((p) => [p.v, p.h]);
    step(w, dt);
    w.walkers.forEach((p, i) => {
      assert.ok(Math.abs(p.v - old[i][0]) <= 9.1 * dt, 'tezlik sakradi');
      const turn = Math.abs(Math.atan2(Math.sin(p.h - old[i][1]), Math.cos(p.h - old[i][1])));
      assert.ok(turn <= 7.6 * dt, 'yo\'nalish sakradi');
    });
  }
});

test('signal va musht', () => {
  const city = cityOf('center'), w = createWorld(city.net, mulberry32(3), SPECS, 0, 1), p = w.walkers[0];
  honk(w, { x: p.x - 8, z: p.z, h: Math.PI / 2 });
  assert.ok(p.panic > 0);
  const x = p.x;
  bump(p, { x: p.x - 1, z: p.z }, true);
  assert.equal(p.state, 'down');
  for (let n = 0; n < 60; n++) step(w, 1 / 30);
  assert.ok(Math.abs(p.x - x) > 0.3 || p.a === p.pa, 'zarba itaradi');
  for (let n = 0; n < 60; n++) step(w, 1 / 30);
  assert.equal(p.state === 'down', false);
});

test('piyoda xavfdan qochadi', () => {
  const city = cityOf('center');
  const w = createWorld(city.net, mulberry32(3), SPECS, 0, 1);
  const p = w.walkers[0], from = { x: p.x + 1, z: p.z + 1 };
  scare(w, p, from);
  const d0 = Math.hypot(p.x - from.x, p.z - from.z);
  for (let n = 0; n < 60; n++) step(w, 1 / 30);
  assert.ok(Math.hypot(p.x - from.x, p.z - from.z) > d0 + 4);
});

test('to\'qnashuv: devordan o\'tib bo\'lmaydi', () => {
  const box = { minX: 0, maxX: 10, minZ: 0, maxZ: 10, top: 20, wall: true };
  let x = -3;
  for (let n = 0; n < 200; n++) x = resolveCircle(x + 0.35, 5, 0.42, [box]).x;
  assert.ok(x <= -0.41);
  assert.ok(new ColliderGrid([box]).inWall(5, 3, 5, 0));
});
