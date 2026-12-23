// Ekran: o'yin doim yotiq (landscape). Telefon tik ushlansa, butun sahifa 90° buriladi.
// Tugma va xarita o'lchamlari haqiqiy bo'sh joydan hisoblanadi, shuning uchun juda past oynada ham ustma-ust tushmaydi.
import { clamp } from './util';

const coarse = window.matchMedia('(pointer: coarse)').matches;
export const view = { w: 1, h: 1, rotated: false };
const listeners: (() => void)[] = [];
export const onFit = (f: () => void): void => { listeners.push(f); };

export function fit(): void {
  const W = window.innerWidth, H = window.innerHeight, b = document.body;
  view.rotated = coarse && H > W;
  view.w = view.rotated ? H : W;
  view.h = view.rotated ? W : H;
  const { w, h } = view;
  const btn = clamp(Math.min(h * 0.155, w * 0.082), 26, 82); // tugma birligi
  const map = clamp(Math.min(h * 0.36, h - btn * 2.6 - 58, w * 0.22), 48, 200);
  const vars = { '--vw': w, '--vh': h, '--b': btn, '--map': map, '--k': clamp(h * 0.11, 28, 46), '--f': clamp(h * 0.052, 12, 24) };
  for (const [k, v] of Object.entries(vars)) b.style.setProperty(k, `${v.toFixed(1)}px`);
  b.classList.toggle('rot', view.rotated);
  b.classList.toggle('low', h < 440);
  b.classList.toggle('tiny', h < 270);
  for (const f of listeners) f();
}
/** Ekrandagi siljishni o'yin koordinatasiga o'tkazadi (sahifa burilgan bo'lsa). */
export const toLocal = (dx: number, dy: number): [number, number] => (view.rotated ? [dy, -dx] : [dx, dy]);
window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => setTimeout(fit, 120));
fit();
