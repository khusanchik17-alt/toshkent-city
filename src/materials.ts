// Protsedural teksturalar va shahar materiallari (rasm fayllari yuklanmaydi)
import * as THREE from 'three';
import { mulberry32 } from './util';

const rnd = mulberry32(77);

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2D canvas ishlamayapti');
  draw(g);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
/** Mayda dog'lar: o'rtacha yorqinligi oq atrofida, vertex rangga ko'paytiriladi. */
function speckle(g: CanvasRenderingContext2D, size: number, n: number, max: number, alpha: number): void {
  for (let i = 0; i < n; i++) {
    const r = 0.5 + rnd() * max, x = rnd() * size, y = rnd() * size;
    const tone = rnd() < 0.5 ? '0,0,0' : '255,255,255', a = (rnd() * alpha).toFixed(3);
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { // chok ko'rinmasligi uchun chetdagilar takrorlanadi
      const cx = x + ox, cy = y + oy;
      if (cx + r < 0 || cy + r < 0 || cx - r > size || cy - r > size) continue;
      if (r > 4) { // katta dog'lar chekkasi yumshoq
        const soft = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        soft.addColorStop(0, `rgba(${tone},${a})`);
        soft.addColorStop(1, `rgba(${tone},0)`);
        g.fillStyle = soft;
      } else g.fillStyle = `rgba(${tone},${a})`;
      g.beginPath();
      g.arc(cx, cy, r, 0, 7);
      g.fill();
    }
  }
}
const base = (g: CanvasRenderingContext2D, size: number, c: string) => { g.fillStyle = c; g.fillRect(0, 0, size, size); };

const asphaltTex = () => canvasTexture(512, (g) => {
  base(g, 512, '#d8d8d8');
  speckle(g, 512, 26, 60, 0.07);
  speckle(g, 512, 7000, 0.9, 0.2);
  g.strokeStyle = 'rgba(0,0,0,.35)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    let x = rnd() * 512, y = rnd() * 512;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 9; k++) g.lineTo((x += rnd() * 36 - 18), (y += rnd() * 30 - 8));
    g.stroke();
  }
});
const pavingTex = () => canvasTexture(256, (g) => {
  base(g, 256, '#e4e4e4');
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 214 + Math.floor(rnd() * 34);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(i * 64 + 1.5, j * 64 + 1.5, 61, 61);
  }
  speckle(g, 256, 900, 1.2, 0.2);
});
const plasterTex = () => canvasTexture(256, (g) => {
  base(g, 256, '#eeeeee');
  speckle(g, 256, 30, 44, 0.05);
  speckle(g, 256, 1500, 1.4, 0.1);
  g.fillStyle = 'rgba(0,0,0,.10)'; // panel choklari
  g.fillRect(0, 0, 256, 2);
  g.fillRect(0, 0, 1.5, 256);
});
const grassTex = () => canvasTexture(256, (g) => {
  base(g, 256, '#d2d2d2');
  speckle(g, 256, 40, 30, 0.12);
  for (let i = 0; i < 3600; i++) {
    g.fillStyle = `rgba(${rnd() < 0.55 ? '20,40,0' : '240,255,170'},${(rnd() * 0.3).toFixed(2)})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1.3, 3 + rnd() * 4);
  }
});

/** Tun darajasi (0..1): oyna chiroqlari, faralar va ko'cha chiroqlari shu qiymatga bog'liq. */
export const night = { value: 0 };
/** Shamol kuchi (0..1) va vaqt: daraxt tojlari shu parametrlar bilan tebranadi. */
export const WIND = { value: 0.25 };
export const WIND_TIME = { value: 0 };

/** Oynalar: rom va panellar uv bo'yicha, tunda ayrimlarida chiroq yonadi. */
function glassMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.5, envMapIntensity: 1.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  m.defines = { ...m.defines, USE_UV: '' };
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; uniform float uNight;\nfloat h21(vec3 p){return fract(sin(dot(p,vec3(12.99,78.23,37.72)))*43758.55);}')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 pane = vec2(fract(vUv.x), vUv.y), fw = fwidth(vUv) + 1e-4;
        vec2 edge = smoothstep(vec2(0.05), vec2(0.05) + fw, pane) * smoothstep(vec2(0.05), vec2(0.05) + fw, 1.0 - pane);
        float frame = 1.0 - edge.x * edge.y;
        frame *= 1.0 - smoothstep(0.25, 0.8, max(fw.x, fw.y));
        vec3 id = floor(vWorld / vec3(3.1, 2.7, 3.1));
        float lamp = h21(id);
        diffuseColor.rgb = mix(diffuseColor.rgb * mix(0.35, 0.75, lamp), vec3(0.62), frame);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.7, frame);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - frame;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += (1.0 - frame) * step(0.52, lamp) * uNight * mix(vec3(1.0, 0.62, 0.28), vec3(0.75, 0.85, 1.0), step(0.86, lamp)) * (0.5 + lamp * 0.7);`);
  };
  return m;
}

/** Kamera va qahramon orasidagi daraxt, ustun kabi narsalar shaffoflashadi (nuqtali), ko'rinishni to'smaydi. */
export function fadeNear<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('void main() {', `void main() {
      float nearK = smoothstep(2.6, 4.4, length(vViewPosition));
      if (nearK < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > nearK * 0.88 + 0.12) discard;`);
  };
  return m;
}

/** Bino devorlari: yer yaqinida to'q poydevor va qavat choklari (modelda devorlar bir tekis). */
function wallMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.82 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPos; varying float vWall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPos = position; vWall = 1.0 - abs(normal.y);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPos; varying float vWall;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vWall > 0.5) {
          float fy = fwidth(vPos.y) + 1e-4;
          float plinth = 1.0 - smoothstep(1.0, 1.0 + fy, vPos.y);
          float seam = (1.0 - smoothstep(0.03, 0.03 + fy, abs(mod(vPos.y - 1.0, 3.0) - 1.5) * -1.0 + 1.5)) * (1.0 - smoothstep(0.1, 0.5, fy));
          diffuseColor.rgb *= (1.0 - 0.42 * plinth) * (1.0 - 0.16 * seam) * mix(0.82, 1.0, smoothstep(0.0, 6.0, vPos.y));
        }`);
  };
  return m;
}

export type LayerName = 'ground' | 'asphalt' | 'walk' | 'mark' | 'grass' | 'water' | 'solid' | 'glass' | 'detail';
/** uv qadami (m): shu masofada tekstura bir marta takrorlanadi. 0 — tekstura yo'q. */
export const TILE: Record<LayerName, number> = { ground: 9, asphalt: 11, walk: 4.8, mark: 0, grass: 6, water: 0, solid: 3.2, glass: 0, detail: 0 };

export function cityMaterials(): Record<LayerName, THREE.MeshStandardMaterial> {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...p });
  const grass = grassTex();
  return {
    ground: std({ map: grass, roughness: 1 }),
    asphalt: std({ color: new THREE.Color(2.3, 2.2, 2.05), map: asphaltTex(), roughness: 0.9 }),
    walk: std({ map: pavingTex(), roughness: 0.85 }),
    mark: std({ roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    grass: std({ map: grass, roughness: 1 }),
    water: std({ roughness: 0.08, metalness: 0.35, envMapIntensity: 1.3 }),
    solid: wallMaterial(plasterTex()),
    glass: glassMaterial(),
    detail: std({ roughness: 0.7 }),
  };
}

/** Yerga tushgan yorug'lik dog'i (chiroq va fara uchun). */
export function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.4, 'rgba(255,255,255,.45)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}
