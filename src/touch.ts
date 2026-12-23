// Telefon boshqaruvi: piyoda va mashina rejimlari, multi-touch (pointer events)
export const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
/** steer: -1 (chap) .. 1 (o'ng). */
export const touch = { x: 0, y: 0, run: false, gas: false, brake: false, steer: 0, lookDx: 0, lookDy: 0 };
const svg = (d: string) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
/** Belgilar shrift/emojiga bog'liq emas: har qanday telefonda bir xil. */
export const ICON = {
  car: svg('M5 11l1.6-4.4A2 2 0 0 1 8.5 5.3h7a2 2 0 0 1 1.9 1.3L19 11a2 2 0 0 1 1.5 2v5h-2.6v-1.8H6.1V18H3.5v-5A2 2 0 0 1 5 11zm2.2 0h9.6l-1.2-3.4H8.4zM6.8 14.8a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2zm10.4 0a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2z'),
  exit: svg('M4 3h9v4h-2V5H6v14h5v-2h2v4H4zM15.5 7.5L20 12l-4.500 4.500-1.400-1.400L16.200 13H9v-2h7.200l-2.100-2.100z'),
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
/** Yaqinda mashina bo'lsa o'tirish tugmasi ajralib turadi. */
export function setCanEnter(on: boolean): void {
  root?.querySelector('#bAct')?.classList.toggle('ready', on);
}

export type ActionBtn = 'wave' | 'punch' | 'bend' | 'phone' | 'sit';
export function setupTouch(canvas: HTMLElement, steer: SteerMode, onJump: () => void, onAction: () => void, onActBtn?: (a: ActionBtn) => void, onCamera?: () => void): void {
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
    <div class="pad l car arrows"><button id="bL">◀</button><button id="bR">▶</button></div>
    <div class="pad r foot"><button id="bAct">${ICON.car}<small>O‘TIR</small></button><button id="bJump">SAKRA</button><button id="bRun" class="big">YUGUR</button></div>
    <div class="pad r car"><button id="bOut">${ICON.exit}<small>TUSH</small></button><button id="bBrake">TORMOZ</button><button id="bGas" class="big">GAZ</button><button id="bCamCar">KAMERA</button></div>
    <div class="pad act foot">
      <button id="bWave">SALOM</button><button id="bPunch">MUSHT</button>
      <button id="bBend">ENGASH</button><button id="bPhone">TELEFON</button>
      <button id="bSit">O‘TIR</button><button id="bCam">KAMERA</button>
    </div>`;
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
  button('#bJump', (v) => v && onJump());
  button('#bAct', (v) => v && onAction());
  button('#bOut', (v) => v && onAction());
  const actBtn = (s: string, a: ActionBtn) => button(s, (v) => v && onActBtn?.(a));
  actBtn('#bWave', 'wave');
  actBtn('#bPunch', 'punch');
  actBtn('#bBend', 'bend');
  actBtn('#bPhone', 'phone');
  actBtn('#bSit', 'sit');
  button('#bCam', (v) => v && onCamera?.());
  button('#bCamCar', (v) => v && onCamera?.());
  const arrows = { l: false, r: false };
  const steerBy = (k: 'l' | 'r') => (v: boolean) => { arrows[k] = v; touch.steer = (arrows.r ? 1 : 0) - (arrows.l ? 1 : 0); };
  button('#bL', steerBy('l'));
  button('#bR', steerBy('r'));

  const stick = q('#stick'), knob = q('#knob');
  const drag = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect(), R = r.width * 0.36;
    let dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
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
    touch.lookDx += e.clientX - lx;
    touch.lookDy += e.clientY - ly;
    lx = e.clientX;
    ly = e.clientY;
  }, none);
  window.addEventListener('blur', releaseTouch);
  for (const t of [canvas, el]) t.addEventListener('contextmenu', (e) => e.preventDefault());
}
