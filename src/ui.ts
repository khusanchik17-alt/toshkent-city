// Boshlash oynasi, pauza menyusi, grafika sozlamalari, to'liq ekran, jon ko'rsatkichi
import { MAPS, MapId } from './glbcity';
import { WEATHERS, Weather } from './env';
import { ICON, isTouchDevice, SteerMode } from './touch';

export type Quality = 'low' | 'medium' | 'high';
export interface QualitySpec {
  ratio: number; // eng katta piksel zichligi
  shadow: number; range: number; // soya xaritasi va qamrovi (m)
  far: number; // ko'rinish masofasi
  detail: number; props: number; lod: number; // balkon/eshik, daraxt/chiroq, yuqori sifatli LOD chegarasi
  people: number; cars: number; carLod: number;
  nCars: number; nWalk: number;
}
export const QUALITY: Record<Quality, QualitySpec> = {
  low: { ratio: 0.9, shadow: 0, range: 40, far: 260, detail: 40, props: 75, lod: 0, people: 55, cars: 150, carLod: 28, nCars: 16, nWalk: 16 },
  medium: { ratio: 1.3, shadow: 1024, range: 48, far: 460, detail: 90, props: 120, lod: 38, people: 80, cars: 230, carLod: 55, nCars: 24, nWalk: 28 },
  high: { ratio: 2, shadow: 2048, range: 75, far: 1000, detail: 180, props: 190, lod: 85, people: 130, cars: 380, carLod: 110, nCars: 34, nWalk: 44 },
};

const get = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* xotira yopiq bo'lishi mumkin */ } };

export function savedQuality(mobile: boolean): Quality {
  const q = get('tc-quality');
  if (q && q in QUALITY) return q as Quality;
  // kuchsiz telefonlarda past sozlamadan boshlanadi
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  return !mobile ? 'high' : mem <= 3 || navigator.hardwareConcurrency <= 4 ? 'low' : 'medium';
}
export function savedMap(): MapId {
  const m = new URLSearchParams(location.search).get('map') ?? get('tc-map');
  return m && m in MAPS ? (m as MapId) : 'center';
}
export const savedSteer = (): SteerMode => (get('tc-steer') === 'buttons' ? 'buttons' : 'wheel');
export function savedWeather(): Weather | 'auto' {
  const w = get('tc-weather');
  return w === 'auto' || WEATHERS.some((x) => x.id === w) ? (w as Weather | 'auto') : 'auto';
}

/** IFrame (masalan, Arena preview) ichidami: unda orientation.lock ishlamaydi va ekran burilib qoladi. */
export const inIframe = (() => { try { return window.top !== window.self; } catch { return true; } })();

export async function goFullscreen(on = true): Promise<void> {
  if (inIframe) return; // iframe'da to'liq ekran / yo'nalish qulfi o'yinni burib yuboradi — oddiy oynada o'ynash qulayroq
  try {
    if (!on) return void (await document.exitFullscreen());
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch { /* brauzer ruxsat bermasa o'yin oddiy oynada davom etadi */ }
}
/** Tanlangan xarita bilan sahifani qayta ochadi. */
function switchMap(id: string): void {
  set('tc-map', id);
  const u = new URL(location.href);
  u.searchParams.delete('map');
  location.replace(u);
}

export function setupMapPicker(current: MapId): void {
  const box = document.getElementById('maps')!;
  for (const [id, m] of Object.entries(MAPS)) {
    const b = document.createElement('button');
    b.textContent = m.name;
    b.dataset.map = id;
    b.classList.toggle('on', id === current);
    b.addEventListener('click', (e) => { e.stopPropagation(); if (id !== current) switchMap(id); });
    box.append(b);
  }
}

export interface UIHooks {
  quality: Quality; map: MapId; weather: Weather | 'auto';
  onQuality: (q: Quality) => void;
  onPause: (paused: boolean) => void;
  onSteer: (m: SteerMode) => void;
  onWeather: (w: Weather | 'auto') => void;
}
export function setupUI(h: UIHooks) {
  const add = (html: string) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    const el = d.firstElementChild as HTMLElement;
    document.body.insertBefore(el, document.getElementById('start'));
    return el;
  };
  const canFull = !!document.documentElement.requestFullscreen;
  const bar = add(`<div id="bar"><button id="pauseBtn" aria-label="Pauza">${ICON.pause}</button>${canFull ? `<button id="fullBtn" aria-label="To‘liq ekran">${ICON.full}</button>` : ''}</div>`);
  const maps = Object.entries(MAPS).map(([id, m]) => `<button data-map="${id}">${m.name}</button>`).join('');
  const menu = add(`<div id="menu" hidden><h2>PAUZA</h2><button data-a="resume" class="main">▶ Davom etish</button>
    <div>Grafika <button data-q="low">Past</button><button data-q="medium">O‘rta</button><button data-q="high">Yuqori</button></div>
    <div>Ob-havo <button data-w="auto">🔄 Avto</button>${WEATHERS.map((w) => `<button data-w="${w.id}">${w.icon} ${w.name}</button>`).join('')}</div>
    <div>Xarita ${maps}</div>
    ${isTouchDevice ? '<div>Boshqaruv <button data-s="wheel">Rul</button><button data-s="buttons">◀ ▶</button></div>' : ''}
    <div><button data-a="fps">FPS ko‘rsatish</button>${canFull ? '<button data-a="full">To‘liq ekran</button>' : ''}<button data-a="restart">↻ Qayta boshlash</button></div>
    <small>Mashina va piyodalar soni qayta boshlangandan keyin o‘zgaradi.</small></div>`);
  const hp = document.querySelector('#hp i') as HTMLElement;
  const fps = add('<div id="fps" hidden></div>');
  const mark = (attr: string, v: string) => menu.querySelectorAll<HTMLElement>(`[data-${attr}]`).forEach((b) => b.classList.toggle('on', b.dataset[attr] === v));
  mark('q', h.quality);
  mark('map', h.map);
  mark('s', savedSteer());
  mark('w', h.weather);
  const pause = (p: boolean) => { if (menu.hidden === !p) return; menu.hidden = !p; h.onPause(p); };
  bar.querySelector('#pauseBtn')!.addEventListener('click', () => pause(true));
  bar.querySelector('#fullBtn')?.addEventListener('click', () => void goFullscreen(!document.fullscreenElement));
  window.addEventListener('keydown', (e) => { if (!e.repeat && (e.code === 'KeyP' || e.code === 'Escape')) pause(menu.hidden); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  menu.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const { q, a, s, map, w } = b.dataset;
    if (w) { mark('w', w); set('tc-weather', w); h.onWeather(w as Weather | 'auto'); }
    else if (q) { mark('q', q); set('tc-quality', q); h.onQuality(q as Quality); }
    else if (s) { mark('s', s); set('tc-steer', s); h.onSteer(s as SteerMode); }
    else if (map) { if (map !== h.map) switchMap(map); }
    else if (a === 'resume') pause(false);
    else if (a === 'restart') location.reload();
    else if (a === 'fps') { fps.hidden = !fps.hidden; b.classList.toggle('on', !fps.hidden); }
    else if (a === 'full') void goFullscreen(!document.fullscreenElement);
  });
  return {
    health: (v: number) => (hp.style.width = `${Math.max(0, v)}%`),
    fps: (text: string) => { if (!fps.hidden) fps.textContent = text; },
  };
}
