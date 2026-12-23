// Odam harakati: bo'g'im burchaklari bo'yicha quriladi (klip emas), shuning uchun har qanday tezlikda oyoq yerda sirpanmaydi.
// Yurish va yugurish egri chiziqlari odam qadamining biomexanik o'lchovlariga asoslangan: tovon tushadi, og'irlik ko'chadi,
// tizza bukilib oyoq oldinga o'tadi, tos va yelkalar qarama-qarshi buriladi. Burchaklar gradusda, tanaga nisbatan mutlaq.
import * as THREE from 'three';
import { BONES, makeSkeleton } from './person';
import { clamp } from './util';

/** Poza kanallari. L/R juftlari yonma-yon: R indeksi = L + 1. */
export const enum C {
  HipL, HipR, KneeL, KneeR, AnkL, AnkR, AbdL, AbdR, // oyoq: son oldinga, tizza, kaft yuqoriga, yonga
  ArmL, ArmR, ElbL, ElbR, OutL, OutR, TwL, TwR, // qo'l: yelka oldinga, tirsak, yonga, ichkariga
  PelP, PelY, PelR, ChP, ChY, ChR, HdP, HdY, // tos, ko'krak, bosh: egilish, burilish, qiyshayish
  X, Z, Seat, // tos siljishi (m); Seat: 0 — oyoqda turadi, 1 — tos SeatY balandlikda
  SeatY, N,
}
export type Pose = Float32Array;
export const pose = (v: Partial<Record<C, number>> = {}): Pose => {
  const p = new Float32Array(C.N);
  for (const k in v) p[+k] = (v as Record<string, number>)[k];
  return p;
};
export const blend = (to: Pose, from: Pose, w: number, a = 0, b: number = C.N): void => { if (w > 0) for (let i = a; i < b; i++) to[i] += (from[i] - to[i]) * w; };

// ---- Qadam egri chiziqlari ---------------------------------------------------
type Keys = [number, number][];
/** Davriy silliq egri chiziq (Catmull-Rom), 64 qadamli jadvalga yoziladi. */
function curve(keys: Keys): (t: number) => number {
  const n = keys.length, S = 64, tab = new Float32Array(S);
  const at = (i: number): [number, number] => { const k = ((i % n) + n) % n; return [keys[k][0] + Math.floor(i / n), keys[k][1]]; };
  for (let s = 0; s < S; s++) {
    const t = s / S;
    let i = n - 1;
    while (i > 0 && keys[i][0] > t) i--;
    const [t0, v0] = at(i), [t1, v1] = at(i + 1), [ta, va] = at(i - 1), [tb, vb] = at(i + 2), h = t1 - t0, u = (t - t0) / h;
    const m0 = ((v1 - va) / (t1 - ta)) * h, m1 = ((vb - v0) / (tb - t0)) * h, u2 = u * u, u3 = u2 * u;
    tab[s] = (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * v1 + (u3 - u2) * m1;
  }
  return (t) => { const f = (t - Math.floor(t)) * S, i = Math.floor(f), k = f - i; return tab[i % S] * (1 - k) + tab[(i + 1) % S] * k; };
}
// 0 — tovon yerga tushishi. Yurishda oyoq siklning 60% ida, yugurishda 28% ida yerda.
const WALK = {
  hip: curve([[0, 27], [0.1, 23], [0.2, 14], [0.3, 4], [0.4, -5], [0.5, -11], [0.6, -3], [0.7, 15], [0.8, 27], [0.9, 30]]),
  knee: curve([[0, 4], [0.07, 13], [0.15, 17], [0.27, 10], [0.4, 5], [0.5, 11], [0.6, 36], [0.7, 60], [0.79, 51], [0.9, 17], [0.96, 4]]),
  ankle: curve([[0, 1], [0.06, -6], [0.14, -1], [0.3, 7], [0.42, 10], [0.52, 2], [0.61, -17], [0.7, -9], [0.82, 1], [0.92, 2]]),
};
const RUN = {
  hip: curve([[0, 38], [0.07, 31], [0.15, 13], [0.22, -5], [0.29, -16], [0.37, -13], [0.46, 10], [0.55, 38], [0.65, 60], [0.75, 67], [0.86, 58], [0.94, 45]]),
  knee: curve([[0, 17], [0.07, 34], [0.13, 40], [0.21, 29], [0.29, 17], [0.37, 44], [0.46, 86], [0.55, 114], [0.65, 108], [0.75, 80], [0.86, 40], [0.94, 18]]),
  ankle: curve([[0, 3], [0.07, 14], [0.13, 23], [0.21, 8], [0.29, -25], [0.37, -17], [0.5, -4], [0.7, 5], [0.88, 5]]),
};
const TAU = Math.PI * 2, wave = (t: number, shift = 0): number => Math.cos((t - shift) * TAU);

/** Har odamning o'z yurishi: qo'l silkishi, tos harakati, gavda egilishi. */
export interface Gait { arms: number; sway: number; lean: number; toes: number }
export const GAIT: Gait = { arms: 1, sway: 1, lean: 0, toes: 6 };

/** Yurish/yugurish pozasi. ph — sikl fazasi (chap tovon 0 da), run — 0..1, amp — qadam kengligi. */
export function gaitPose(o: Pose, ph: number, run: number, amp: number, g: Gait): void {
  const w = 1 - run;
  for (let s = 0; s < 2; s++) {
    const t = ph + s * 0.5;
    o[C.HipL + s] = (WALK.hip(t) * w + RUN.hip(t) * run) * amp;
    o[C.KneeL + s] = (WALK.knee(t) * w + RUN.knee(t) * run) * (0.35 + 0.65 * amp);
    o[C.AnkL + s] = (WALK.ankle(t) * w + RUN.ankle(t) * run) * amp;
    o[C.AbdL + s] = -1.5 * w - 3.5 * run;
    // qo'l o'z tomonidagi oyoqqa qarama-qarshi silkinadi
    const sw = -wave(t, 0.03);
    o[C.ArmL + s] = (sw * 21 * amp * g.arms + 2) * w + (sw * 42 * amp - 12) * run;
    o[C.ElbL + s] = (17 + (sw + 1) * 9 * amp) * w + (92 + sw * 16) * run;
    o[C.OutL + s] = 5 * w + 13 * run;
    o[C.TwL + s] = 12 * w + (9 + sw * 7) * run;
  }
  const c = wave(ph, 0.02);
  o[C.PelY] = -c * (5 * w + 8 * run) * amp;
  o[C.PelR] = Math.sin((ph - 0.02) * TAU) * (3.4 * g.sway * w + 4 * run) * amp;
  o[C.PelP] = 3 * w + 9 * run;
  o[C.ChY] = c * (7 * w + 15 * run) * amp;
  o[C.ChR] = -o[C.PelR] * 0.45;
  o[C.ChP] = 2 + g.lean + 10 * run + Math.cos(ph * TAU * 2) * (0.7 + run);
  o[C.HdP] = 1 + g.lean * 0.4 + 3 * run;
  o[C.HdY] = 0;
  o[C.X] = Math.sin((ph - 0.04) * TAU) * (0.02 * w * g.sway + 0.012 * run);
  o[C.Z] = Math.cos(ph * TAU * 2 + 0.8) * 0.008 * amp;
  o[C.Seat] = o[C.SeatY] = 0;
}

/** Turish: nafas olish va og'irlikni oyoqdan oyoqqa ko'chirish. */
export function idlePose(o: Pose, t: number, g: Gait): void {
  const s = Math.sin(t * 0.55) + 0.35 * Math.sin(t * 0.83 + 1), k = clamp(s * 1.6, -1, 1), b = Math.sin(t * 1.55);
  o[C.HipL] = 4 - k * 3; o[C.HipR] = 4 + k * 3;
  o[C.KneeL] = 6 - k * 5; o[C.KneeR] = 6 + k * 5;
  o[C.AnkL] = 2 - k * 2; o[C.AnkR] = 2 + k * 2;
  o[C.AbdL] = 3.5 + k * 1.2; o[C.AbdR] = 3.5 - k * 1.2;
  o[C.ArmL] = 2 + b * 0.8; o[C.ArmR] = 1 - b * 0.6;
  o[C.ElbL] = 14 + b; o[C.ElbR] = 16 - b;
  o[C.OutL] = o[C.OutR] = 5.5;
  o[C.TwL] = o[C.TwR] = 14;
  o[C.PelP] = 2; o[C.PelY] = k * 2.5; o[C.PelR] = k * 2.6 * g.sway;
  o[C.ChP] = 1.5 + g.lean + b * 1.1; o[C.ChY] = -k * 2; o[C.ChR] = -k * 1.6;
  o[C.HdP] = 1 + g.lean * 0.4 - b * 0.5;
  o[C.HdY] = 9 * Math.sin(t * 0.37 + 2) * Math.max(0, Math.sin(t * 0.21));
  o[C.X] = -k * 0.022;
  o[C.Z] = o[C.Seat] = o[C.SeatY] = 0;
}

// ---- Tayyor pozalar ----------------------------------------------------------
export const RISE = pose({ [C.HipL]: 52, [C.HipR]: 12, [C.KneeL]: 78, [C.KneeR]: 42, [C.AnkL]: -12, [C.AnkR]: -28, [C.ArmL]: 38, [C.ArmR]: 62, [C.ElbL]: 62, [C.ElbR]: 70, [C.OutL]: 26, [C.OutR]: 26, [C.TwL]: 10, [C.TwR]: 10, [C.PelP]: 6, [C.ChP]: 9, [C.HdP]: -4 });
export const DROP = pose({ [C.HipL]: 30, [C.HipR]: 8, [C.KneeL]: 34, [C.KneeR]: 24, [C.AnkL]: -14, [C.AnkR]: -18, [C.ArmL]: 14, [C.ArmR]: 8, [C.ElbL]: 48, [C.ElbR]: 48, [C.OutL]: 48, [C.OutR]: 48, [C.PelP]: 3, [C.ChP]: 7, [C.HdP]: 9 });
export const LAND = pose({ [C.HipL]: 58, [C.HipR]: 48, [C.KneeL]: 84, [C.KneeR]: 80, [C.AnkL]: 27, [C.AnkR]: 32, [C.AbdL]: 5, [C.AbdR]: 5, [C.ArmL]: -14, [C.ArmR]: -10, [C.ElbL]: 34, [C.ElbR]: 34, [C.OutL]: 22, [C.OutR]: 22, [C.PelP]: 26, [C.ChP]: 34, [C.HdP]: 8 });
/** Yerda o'tirish: tizzalar ko'tarilgan, qo'llar tizzada. */
export const SIT = pose({ [C.HipL]: 136, [C.HipR]: 140, [C.KneeL]: 99, [C.KneeR]: 107, [C.AnkL]: -37, [C.AnkR]: -33, [C.AbdL]: 9, [C.AbdR]: 9, [C.ArmL]: 62, [C.ArmR]: 64, [C.ElbL]: 30, [C.ElbR]: 34, [C.OutL]: 6, [C.OutR]: 6, [C.TwL]: 26, [C.TwR]: 30, [C.PelP]: -30, [C.ChP]: 12, [C.HdP]: 0, [C.Seat]: 1, [C.SeatY]: 0.13, [C.Z]: -0.36 });
/** Chalqancha yotish. */
export const LIE = pose({ [C.HipL]: 90, [C.HipR]: 104, [C.KneeL]: 8, [C.KneeR]: 44, [C.AnkL]: -12, [C.AnkR]: 6, [C.AbdL]: 9, [C.AbdR]: 12, [C.ArmL]: 4, [C.ArmR]: 8, [C.ElbL]: 22, [C.ElbR]: 52, [C.OutL]: 38, [C.OutR]: 30, [C.TwL]: 30, [C.TwR]: 60, [C.PelP]: -89, [C.ChP]: -86, [C.HdP]: -78, [C.HdY]: 12, [C.Seat]: 1, [C.SeatY]: 0.13, [C.Z]: -0.35 });
/** Qo'rquv: qo'llar bosh oldida, gavda engashgan. */
export const COWER = pose({ [C.HipL]: 34, [C.HipR]: 28, [C.KneeL]: 46, [C.KneeR]: 44, [C.AnkL]: 12, [C.AnkR]: 16, [C.AbdL]: 3, [C.AbdR]: 3, [C.ArmL]: 84, [C.ArmR]: 92, [C.ElbL]: 128, [C.ElbR]: 122, [C.OutL]: 16, [C.OutR]: 16, [C.TwL]: 16, [C.TwR]: 16, [C.PelP]: 14, [C.ChP]: 24, [C.HdP]: 24 });
export const GUARD = pose({ [C.HipL]: 20, [C.HipR]: -9, [C.KneeL]: 26, [C.KneeR]: 20, [C.AnkL]: 6, [C.AnkR]: 20, [C.AbdL]: 5, [C.AbdR]: 7, [C.ArmL]: 46, [C.ArmR]: 40, [C.ElbL]: 118, [C.ElbR]: 124, [C.OutL]: 12, [C.OutR]: 14, [C.TwL]: 28, [C.TwR]: 34, [C.PelP]: 5, [C.PelY]: -14, [C.ChP]: 9, [C.ChY]: -20, [C.HdP]: 6 });

/** Zarba: s — qaysi qo'l (0 chap, 1 o'ng), e — cho'zilish (-0.25 tortish .. 1 to'liq). Oyoqdan kuch olib, tos va yelka buriladi. */
export function punchPose(o: Pose, s: number, e: number): void {
  o.set(GUARD);
  const d = s ? 1 : -1; // o'ng qo'l uchun ko'krak chapga buriladi
  o[C.ArmL + s] += (90 - o[C.ArmL + s]) * e;
  o[C.ElbL + s] += (5 - o[C.ElbL + s]) * e;
  o[C.TwL + s] *= 1 - Math.max(0, e);
  o[C.OutL + s] += (3 - o[C.OutL + s]) * e;
  o[C.ChY] += d * 52 * e * (s ? 1 : 0.45);
  o[C.PelY] += d * 32 * e * (s ? 1 : 0.4);
  o[C.ChP] += 7 * e;
  o[C.HipL] += 9 * e; o[C.KneeL] += 9 * e; o[C.HipR] -= 8 * e; o[C.AnkR] -= 16 * Math.max(0, e);
  o[C.Z] = 0.09 * e;
}
/** Engashib yurish: mavjud pozaga k ulushda qo'shiladi. */
export function crouch(o: Pose, k: number): void {
  if (k <= 0) return;
  for (let s = 0; s < 2; s++) {
    o[C.HipL + s] = o[C.HipL + s] * (1 - 0.25 * k) + 52 * k;
    o[C.KneeL + s] = o[C.KneeL + s] * (1 - 0.4 * k) + 80 * k;
    o[C.AnkL + s] = o[C.AnkL + s] * (1 - 0.3 * k) + 27 * k;
    o[C.AbdL + s] += 3 * k;
    o[C.ArmL + s] = o[C.ArmL + s] * (1 - 0.4 * k) + 10 * k;
    o[C.ElbL + s] += (46 - o[C.ElbL + s]) * 0.8 * k;
    o[C.OutL + s] += 6 * k;
  }
  o[C.PelP] += 20 * k;
  o[C.ChP] += 34 * k;
  o[C.HdP] += 2 * k;
}

// ---- Skeletga qo'llash -------------------------------------------------------
const id = (n: string): number => BONES.findIndex((b) => b.name === n);
const REST = makeSkeleton();
const restQ = REST.bones.map((b) => b.getWorldQuaternion(new THREE.Quaternion()));
const restP = REST.bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
const B = Object.fromEntries(BONES.map((b, i) => [b.name, i])) as Record<string, number>;
const SIDE = [Math.sign(restP[B.FootL].x), Math.sign(restP[B.FootR].x)];
const DEG = Math.PI / 180, XA = new THREE.Vector3(1, 0, 0), YA = new THREE.Vector3(0, 1, 0), ZA = new THREE.Vector3(0, 0, 1), DOWN = new THREE.Vector3(0, -1, 0);
/** Qo'l suyagini tik osilgan holatga keltiruvchi burilish. */
const hang = ['L', 'R'].map((s) => [['UpperArm', 'ForeArm'], ['ForeArm', 'Hand']].map(([a, b]) => new THREE.Quaternion().setFromUnitVectors(restP[id(b + s)].clone().sub(restP[id(a + s)]).normalize(), DOWN)));
const LEG = [['UpperLeg', 'LowerLeg'], ['LowerLeg', 'Foot']].map(([a, b]) => restP[id(`${b}L`)].distanceTo(restP[id(`${a}L`)]));
const SOLE = restP[B.FootL].y; // to'piq balandligi
const HEEL = new THREE.Vector3(0, -SOLE, -0.07), TOE = new THREE.Vector3(0, -SOLE + 0.004, 0.17);

const world = BONES.map(() => new THREE.Quaternion());
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v = new THREE.Vector3(), w = new THREE.Vector3();
const rot = (o: THREE.Quaternion, y: number, z: number, x: number): THREE.Quaternion =>
  o.setFromAxisAngle(YA, y * DEG).multiply(qb.setFromAxisAngle(ZA, z * DEG)).multiply(qb.setFromAxisAngle(XA, x * DEG));
const R = { pel: new THREE.Quaternion(), ch: new THREE.Quaternion(), hd: new THREE.Quaternion(), a: new THREE.Quaternion(), b: new THREE.Quaternion(), c: new THREE.Quaternion() };
const put = (i: number, r: THREE.Quaternion): void => { world[i].copy(r).multiply(restQ[i]); };

/** Oyoqlarni hisoblaydi va eng past tovon/uchning tos markaziga nisbatan balandligini (manfiy) qaytaradi. */
function legs(p: Pose): number {
  let low = 0;
  rot(R.pel, p[C.PelY], p[C.PelR], p[C.PelP]);
  for (let s = 0; s < 2; s++) {
    const n = s ? 'R' : 'L', d = SIDE[s];
    rot(R.a, p[C.PelY] * 0.3, d * p[C.AbdL + s], -p[C.HipL + s]);
    R.b.copy(R.a).multiply(qa.setFromAxisAngle(XA, p[C.KneeL + s] * DEG));
    R.c.copy(R.b).multiply(qa.setFromAxisAngle(XA, -p[C.AnkL + s] * DEG)).multiply(qa.setFromAxisAngle(YA, d * 5 * DEG));
    put(B[`UpperLeg${n}`], R.a); put(B[`LowerLeg${n}`], R.b); put(B[`Foot${n}`], R.c);
    v.copy(restP[B[`UpperLeg${n}`]]).sub(restP[0]).applyQuaternion(R.pel).add(w.set(0, -LEG[0], 0).applyQuaternion(R.a)).add(w.set(0, -LEG[1], 0).applyQuaternion(R.b));
    low = Math.min(low, v.y + w.copy(HEEL).applyQuaternion(R.c).y, v.y + w.copy(TOE).applyQuaternion(R.c).y);
    foot[s] = v.z;
  }
  return low;
}
const foot = [0, 0];

// Yugurishda uchish bosqichi bor: tos balandligi oldindan hisoblanadi (tayanchda oyoqqa, uchishda parabolaga mos)
const STANCE = 0.29, SN = 64;
const flight = (() => {
  const p = pose(), h: number[] = [];
  const low = (ph: number) => { gaitPose(p, ph, 1, 1, GAIT); for (const c of [C.HipR, C.KneeR]) p[c] = c === C.HipR ? 0 : 150; return -legs(p); };
  const a = low(STANCE), b = low(0);
  for (let i = 0; i < SN; i++) {
    const t = ((i / SN) * 2) % 1 / 2;
    if (t <= STANCE) h.push(low(t));
    else { const u = (t - STANCE) / (0.5 - STANCE); h.push(a + (b - a) * u + 0.16 * u * (1 - u)); }
  }
  return h.map((_, i) => { let s = 0; for (let k = -3; k <= 3; k++) s += h[(i + k + SN) % SN] * (4 - Math.abs(k)); return s / 16; });
})();

/** Bir siklda bosib o'tiladigan yo'l (m), tayanch oyog'ining tosga nisbatan surilishidan. */
const strideOf = (run: number, len: number) => { const p = pose(); gaitPose(p, 0.02, run, 1, GAIT); legs(p); const z0 = foot[0]; gaitPose(p, len, run, 1, GAIT); legs(p); return (z0 - foot[0]) / (len - 0.02); };
export const STRIDE = { walk: strideOf(0, 0.52), run: strideOf(1, STANCE - 0.03) };

const HAND = [B.HandL, B.HandR];
/** Pozani suyaklarga yozadi. ph/run — yugurish uchish bosqichi uchun, fist — musht tugilishi (0..1). */
export function applyPose(bones: THREE.Object3D[], p: Pose, ph: number, run: number, fist = 0): void {
  for (const h of HAND) bones[h].scale.set(1 + 0.3 * fist, 1 - 0.42 * fist, 1 + 0.12 * fist);
  const support = -legs(p), f = ph * SN, i = Math.floor(f) % SN, fly = flight[i] + (flight[(i + 1) % SN] - flight[i]) * (f - Math.floor(f));
  let y = support + (Math.max(support - 0.02, fly) - support) * run;
  y = Math.max(y + (p[C.SeatY] - y) * p[C.Seat], support); // o'tirayotganda ham kaft yerga kirmaydi
  bones[0].position.set(p[C.X], y, p[C.Z]);
  put(B.Hips, R.pel);
  rot(R.ch, p[C.ChY], p[C.ChR], p[C.ChP]);
  put(B.Spine, R.a.copy(R.pel).slerp(R.ch, 0.5));
  put(B.Chest, R.ch);
  rot(R.hd, p[C.HdY], 0, p[C.HdP]);
  put(B.Neck, R.a.copy(R.ch).slerp(R.hd, 0.5));
  put(B.Head, R.hd);
  // qo'llar ko'krak bilan buriladi, egilishning faqat bir qismini oladi (og'irlik kuchi pastga tortadi)
  rot(R.pel, p[C.ChY], p[C.ChR], p[C.Seat] * p[C.ChP]);
  for (let s = 0; s < 2; s++) {
    const n = s ? 'R' : 'L', d = SIDE[s];
    R.a.copy(R.pel).multiply(rot(qa, 0, d * p[C.OutL + s], -p[C.ArmL + s])).multiply(qa.setFromAxisAngle(YA, -d * p[C.TwL + s] * DEG));
    R.b.copy(R.a).multiply(qa.setFromAxisAngle(XA, -p[C.ElbL + s] * DEG));
    put(B[`UpperArm${n}`], R.c.copy(R.a).multiply(hang[s][0]));
    R.c.copy(R.b).multiply(hang[s][1]);
    put(B[`ForeArm${n}`], R.c);
    put(B[`Hand${n}`], R.c);
  }
  for (let k = 0; k < bones.length; k++) {
    const par = BONES[k].parent;
    if (par < 0) bones[k].quaternion.copy(world[k]);
    else bones[k].quaternion.copy(world[par]).invert().multiply(world[k]);
  }
}
