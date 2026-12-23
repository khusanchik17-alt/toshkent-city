// Telefon boshqaruvi: piyoda va mashina rejimlari, multi-touch (pointer events)
import { toLocal } from './screen';

export const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
/** steer: -1 (chap) .. 1 (o'ng). */
export const touch = { x: 0, y: 0, run: false, gas: false, brake: false, hand: false, steer: 0, lookDx: 0, lookDy: 0 };
const svg = (d: string) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
/** Belgilar shrift/emojiga bog'liq emas: har qanday telefonda bir xil. */
export const ICON = {
  car: svg('M5 11l1.6-4.4A2 2 0 0 1 8.5 5.3h7a2 2 0 0 1 1.9 1.3L19 11a2 2 0 0 1 1.5 2v5h-2.6v-1.8H6.1V18H3.5v-5A2 2 0 0 1 5 11zm2.2 0h9.6l-1.2-3.4H8.4zM6.8 14.8a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2zm10.4 0a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2z'),
  exit: svg('M4 3h9v4h-2V5H6v14h5v-2h2v4H4zM15.5 7.5L20 12l-4.5 4.5-1.4-1.400L16.2 13H9v-2h7.200l-2.1-2.100z'),
  run: svg('M14.6 5.6a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.800zM9.3 7.200l4.2-1.100c.8-.2 1.5.1 1.9.8l1.2 2.2 2.7.9-.6 1.8-3.5-1.1-.9-1.5-1.4 3.3 2.7 2.4.6 5.600h-2l-.6-4.7-3.3-2.7-1.3 3.2-5 1.1-.4-1.9 3.9-.9 2.7-6.8-1.6.4-1.2 2.3-1.7-.9z'),
  jump: svg('M12 2.500l6 6.500h-3.800v6h-4.400V9H6zM5 18h14v2.600H5z'),
  punch: svg('M4.5 8.800a1.6 1.6 0 0 1 3.2 0V12H4.500zM8.2 7.600a1.6 1.6 0 0 1 3.2 0V12H8.200zM11.9 7.300a1.6 1.6 0 0 1 3.2 0V12h-3.200zM15.6 8a1.6 1.6 0 0 1 3.2 0v5.500c0 2.3-.8 3.7-2 4.700v2.300H8.500v-2.100c-2.4-1.1-4-2.9-4-5.600h7.600a1.5 1.5 0 0 1 0 3H9.500v.9h2.800a2.4 2.4 0 0 0 2.3-2.400c0-.9-.4-1.5-.9-1.800h1.900z'),
  crouch: svg('M15.5 7.600a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 8.500l5.5-.6 3 3.3 2.8.6-.4 1.8-3.5-.7-2-2-1.9 3 3 1.8-1.3 4.800h-2l.9-3.7-3.5-1.7-1.7 5.400H4.800l2.5-7.9 2.5-2.7-1.6.2z'),
  sit: svg('M9 6.300a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 7.500h3.200l1.1 4.200h3.900l2.8 5.6-1.8.9-2.2-4.500H8.300zM4.5 18.500h15v2.300h-15z'),
  wave: svg('M8 11V5.500a1.2 1.2 0 0 1 2.4 0V10h.6V3.700a1.2 1.2 0 0 1 2.4 0V10h.6V4.700a1.2 1.2 0 0 1 2.4 0V11h.6V7a1.2 1.2 0 0 1 2.3 0v7.500c0 3.9-2.3 6.5-6 6.5-2.7 0-4.2-1-5.5-3.300L4.9 13c-.6-1.2.9-2.3 1.9-1.300z'),
  camera: svg('M4 7h3.500L9 5h6l1.5 2H20a1.5 1.5 0 0 1 1.5 1.500v9A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.500v-9A1.5 1.5 0 0 1 4 7zm8 9.700a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0-1.900a2.1 2.1 0 1 1 0-4.2 2.1 2.1 0 0 1 0 4.200z'),
  horn: svg('M3.5 9.500h3.700L14 5v14l-6.8-4.500H3.500zM16 8.500c1.4 1 2 2.2 2 3.500s-.6 2.5-2 3.500zM17.5 5.300c2.7 1.7 4 4 4 6.700s-1.3 5-4 6.700l-.9-1.500c2-1.4 3-3.2 3-5.200s-1-3.8-3-5.200z'),
  light: svg('M12 5c5 0 8.5 3 8.5 7S17 19 12 19c-1-2-1.5-4.3-1.5-7S11 7 12 5zM3 7l5.5 1.2-.3 1.700L2.8 8.700zM2.5 11.200H8v1.700H2.500zM2.8 15.500l5.4-1.2.3 1.700L3 17.200z'),
  hand: svg('M12 3.500a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zm0 2a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM9.5 8h3.300c1.8 0 3 1 3 2.700s-1.2 2.7-3 2.700h-1.400V16H9.500zm1.9 1.600v2.200h1.200c.8 0 1.3-.4 1.3-1.100s-.5-1.1-1.3-1.100z'),
  brake: svg('M6 6h12v12H6z'),
  gas: svg('M12 3.500l8 9h-4.500V20h-7v-7.500H4z'),
  pause: svg('M6 5h4v14H6zM14 5h4v14h-4z'),
  full: svg('M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z'),
};
export type SteerMode = 'wheel' | 'buttons';

const WHEEL_MAX = 110; // rulning eng katta burilishi (daraja)
let root: HTMLElement | null = null;
const resets: (() => void)[] = [];

/** Barcha bosilgan tugmalarni qo'yib yuboradi (pauza, rejim almashganda). */
export function releaseTouch(): void {
  for (const r of resets) r();
  touch.lookDx = touch.lookDy = 0;
}
export function setTouchMode(mode: 'foot' | 'car'): void {
  releaseTouch();
  if (root) root.dataset.mode = mode;
}
export function setSteerMode(mode: SteerMode): void {
  releaseTouch();
  if (root) root.dataset.steer = mode;
}
/** Yoqilgan holatdagi tugmalar (o'tirish, engashish, chiroq) ajralib turadi. */
export function setActive(id: string, on: boolean): void {
  root?.querySelector(`#${id}`)?.classList.toggle('active', on);
}
/** Yaqinda mashina bo'lsa o'tirish tugmasi ajralib turadi. */
export function setCanEnter(on: boolean): void {
  root?.querySelector('#bAct')?.classList.toggle('ready', on);
}

export interface TouchHooks { jump(): void; action(): void; punch(): void; crouch(): void; sit(): void; wave(): void; camera(): void; lights(): void; horn(on: boolean): void }
/** Joylashuv: o'ng pastki burchakdan x, y va o'lcham (tugma birligida). Doiralar bir-biriga tegmaydi. */
const PAD: [id: string, mode: 'foot' | 'car', x: number, y: number, size: number, icon: string, label: string][] = [
  ['bRun', 'foot', 0, 0, 1.45, ICON.run, 'YUGUR'], ['bJump', 'foot', 0.1, 1.6, 1.1, ICON.jump, 'SAKRA'], ['bPunch', 'foot', 1.6, 0.05, 1.2, ICON.punch, 'MUSHT'],
  ['bAct', 'foot', 1.45, 1.4, 1.05, ICON.car, 'MASHINA'], ['bCrouch', 'foot', 2.95, 0, 0.95, ICON.crouch, 'ENGASH'], ['bSit', 'foot', 2.65, 1.1, 0.95, ICON.sit, 'O‘TIR'],
  ['bWave', 'foot', 0.15, 2.8, 0.85, ICON.wave, 'SALOM'], ['bCam', 'foot', 1.2, 2.55, 0.85, ICON.camera, 'KAMERA'],
  ['bGas', 'car', 0, 0, 1.5, ICON.gas, 'GAZ'], ['bBrake', 'car', 1.65, 0, 1.25, ICON.brake, 'TORMOZ'], ['bHand', 'car', 1.5, 1.45, 0.95, ICON.hand, 'QO‘L'],
  ['bHorn', 'car', 0.15, 1.7, 1, ICON.horn, 'SIGNAL'], ['bLight', 'car', 0.15, 2.85, 0.85, ICON.light, 'CHIROQ'], ['bCam2', 'car', 1.3, 2.55, 0.85, ICON.camera, 'KAMERA'], ['bOut', 'car', 2.85, 1.2, 1, ICON.exit, 'TUSH'],
];

export function setupTouch(canvas: HTMLElement, steer: SteerMode, on: TouchHooks): void {
  if (!isTouchDevice) return;
  document.body.classList.add('touch');
  const el = (root = document.createElement('div'));
  el.id = 'touch';
  el.dataset.mode = 'foot';
  el.dataset.steer = steer;
  el.innerHTML = `
    <div id="stick" class="foot"><div id="knob"></div></div>
    <div id="wheel" class="car wheel"><svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="43" fill="none" stroke="#14161acc" stroke-width="13"/><circle cx="50" cy="50" r="43" fill="none" stroke="#fff9" stroke-width="1.5"/>
      <path d="M10 46h28l4-6h16l4 6h28v9H64l-8 10v26H44V65l-8-10H10z" fill="#14161acc" stroke="#fff9"/><path d="M46 3h8v9h-8z" fill="#ffb27a"/></svg></div>
    <div class="car arrows"><button id="bL" style="--x:0;--y:.1;--s:1.35" aria-label="Chapga">◀</button><button id="bR" style="--x:1.55;--y:.1;--s:1.35" aria-label="O‘ngga">▶</button></div>
    ${PAD.map(([id, mode, x, y, size, icon, label]) => `<button id="${id}" class="k ${mode}" style="--x:${x};--y:${y};--s:${size}">${icon}<small>${label}</small></button>`).join('')}`;
  document.body.insertBefore(el, document.getElementById('start'));
  const q = (s: string) => el.querySelector(s) as HTMLElement;

  /** Ushlab turiladigan element: har biri o'z barmog'ini kuzatadi. */
  const hold = (t: HTMLElement, down: (e: PointerEvent) => void, move: (e: PointerEvent) => void, up: () => void) => {
    let id: number | null = null;
    const end = (e?: PointerEvent) => {
      if (e && e.pointerId !== id) return;
      id = null;
      t.classList.remove('on');
      up();
    };
    t.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (id !== null) return;
      id = e.pointerId;
      try { t.setPointerCapture(id); } catch { /* barmoq allaqachon ko'tarilgan */ }
      t.classList.add('on');
      down(e);
    });
    t.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    t.addEventListener('pointerup', end);
    t.addEventListener('pointercancel', end);
    t.addEventListener('lostpointercapture', end);
    resets.push(() => end());
  };
  const none = () => {};
  const button = (s: string, set: (on: boolean) => void) => hold(q(s), () => set(true), none, () => set(false));
  button('#bRun', (v) => (touch.run = v));
  button('#bGas', (v) => (touch.gas = v));
  button('#bBrake', (v) => (touch.brake = v));
  button('#bHand', (v) => (touch.hand = v));
  button('#bHorn', on.horn);
  const taps: [string, () => void][] = [['#bJump', on.jump], ['#bAct', on.action], ['#bOut', on.action], ['#bPunch', on.punch], ['#bCrouch', on.crouch], ['#bSit', on.sit], ['#bWave', on.wave], ['#bCam', on.camera], ['#bCam2', on.camera], ['#bLight', on.lights]];
  for (const [id, f] of taps) button(id, (v) => v && f());
  const arrows = { l: false, r: false };
  const steerBy = (k: 'l' | 'r') => (v: boolean) => { arrows[k] = v; touch.steer = (arrows.r ? 1 : 0) - (arrows.l ? 1 : 0); };
  button('#bL', steerBy('l'));
  button('#bR', steerBy('r'));

  const stick = q('#stick'), knob = q('#knob');
  const drag = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect(), R = r.width * 0.36;
    let [dx, dy] = toLocal(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    const k = Math.max(1, Math.hypot(dx, dy) / R);
    dx /= k; dy /= k;
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    touch.x = dx / R;
    touch.y = -dy / R;
  };
  hold(stick, drag, drag, () => { knob.style.transform = ''; touch.x = touch.y = 0; });

  // rul: barmoq markaz atrofida aylantiriladi, qo'yib yuborilsa o'rtaga qaytadi
  const wheel = q('#wheel'), rim = wheel.firstElementChild as SVGElement;
  let last = 0, turned = 0;
  const angle = (e: PointerEvent) => {
    const r = wheel.getBoundingClientRect();
    return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI;
  };
  const turn = (deg: number) => { turned = deg; touch.steer = turned / WHEEL_MAX; rim.style.transform = `rotate(${turned}deg)`; };
  hold(wheel, (e) => { last = angle(e); rim.style.transition = ''; }, (e) => {
    const a = angle(e), d = ((a - last + 540) % 360) - 180;
    last = a;
    turn(Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, turned + d)));
  }, () => { rim.style.transition = 'transform .18s'; turn(0); });

  let lx = 0, ly = 0;
  hold(canvas, (e) => { lx = e.clientX; ly = e.clientY; }, (e) => {
    const [dx, dy] = toLocal(e.clientX - lx, e.clientY - ly);
    touch.lookDx += dx;
    touch.lookDy += dy;
    lx = e.clientX;
    ly = e.clientY;
  }, none);
  window.addEventListener('blur', releaseTouch);
  for (const t of [canvas, el]) t.addEventListener('contextmenu', (e) => e.preventDefault());
}
