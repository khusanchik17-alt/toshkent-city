// Shahar materiallari: rasm teksturalari + relyef (normal) xaritalari, devor va oyna shaderlari.
// Rasmlar tools/make_textures.py bilan choksiz qilib tayyorlangan (assets/textures).
import * as THREE from 'three';

const FILES = import.meta.glob('../assets/textures/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export type TexName = 'asphalt' | 'brick' | 'concrete' | 'grass' | 'leaves' | 'paving' | 'shops';
export type Textures = Record<TexName | `${TexName}_n`, THREE.Texture>;
export async function loadTextures(onEach: () => void): Promise<Textures> {
  const loader = new THREE.TextureLoader();
  return Object.fromEntries(await Promise.all(Object.entries(FILES).map(async ([path, url]) => {
    const name = path.split('/').pop()!.replace('.webp', ''), t = await loader.loadAsync(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = name.endsWith('_n') ? 2 : 8;
    if (!name.endsWith('_n')) t.colorSpace = THREE.SRGBColorSpace;
    onEach();
    return [name, t];
  }))) as Textures;
}
export const TEXTURE_COUNT = Object.keys(FILES).length;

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
/** Tun darajasi (0..1): oyna chiroqlari, faralar va ko'cha chiroqlari shu qiymatga bog'liq. */
export const night = { value: 0 };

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
        float near = 1.0 - smoothstep(0.06, 0.3, max(fw.x, fw.y));
        float curtain = step(0.35, lamp) * (1.0 - smoothstep(0.16 + lamp * 0.2, 0.2 + lamp * 0.2, min(pane.x, 1.0 - pane.x))) * (0.8 + 0.2 * sin(pane.x * 90.0) * near);
        curtain = max(curtain, step(0.8, lamp) * step(1.0 - fract(lamp * 7.0) * 0.8, pane.y) * (0.85 + 0.15 * sin(pane.y * 70.0) * near));
        vec3 room = diffuseColor.rgb * mix(0.35, 0.75, lamp);
        room = mix(room, mix(vec3(0.42, 0.38, 0.32), vec3(0.3, 0.34, 0.38), fract(lamp * 13.0)), curtain * 0.55);
        room *= mix(0.45, 1.0, smoothstep(0.0, 0.16, 1.0 - pane.y)) * mix(0.7, 1.0, smoothstep(0.0, 0.1, pane.x)); // deraza chuqurligi soyasi
        diffuseColor.rgb = mix(room, vec3(0.62) * mix(0.75, 1.0, step(0.04, pane.y)), frame);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.7, max(frame, curtain * 0.35));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - frame;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += (1.0 - frame) * step(0.52, lamp) * uNight * mix(vec3(1.0, 0.62, 0.28), vec3(0.75, 0.85, 1.0), step(0.86, lamp)) * (0.5 + lamp * 0.7);`);
  };
  return m;
}

/** Kameraga shundan yaqin daraxt va ustunlar shaffoflashadi; ko'z bilan qaraganda deyarli o'chiriladi. */
export const fadeDist = { value: 3.2 };
/** Kamera va qahramon orasidagi daraxt, ustun kabi narsalar shaffoflashadi (nuqtali), ko'rinishni to'smaydi. */
export function fadeNear<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.uniforms.fadeDist = fadeDist;
    s.fragmentShader = s.fragmentShader.replace('void main() {', `uniform float fadeDist;
    void main() {
      float nearK = smoothstep(fadeDist * 0.72, fadeDist, length(vViewPosition));
      if (nearK < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= nearK) discard;`);
  };
  return m;
}

const NOISE = `
float hx(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hx(i), hx(i + vec2(1, 0)), f.x), mix(hx(i + vec2(0, 1)), hx(i + vec2(1, 1)), f.x), f.y); }`;

/** Takrorlanuvchi tekstura ko'zga tashlanmasligi uchun yirik dog'lar qo'shiladi. */
function ground(p: THREE.MeshStandardMaterialParameters, freq: number, amount: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...p });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vGround;${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float blotch = noise2(vGround * ${freq.toFixed(3)}) * 0.6 + noise2(vGround * ${(freq * 3.7).toFixed(3)}) * 0.4;
        diffuseColor.rgb *= 1.0 + (blotch - 0.5) * ${amount.toFixed(2)};`);
  };
  m.customProgramCacheKey = () => `ground${freq}|${amount}`;
  return m;
}

/** Devor turi vertexda beriladi: x — g'isht ulushi, y — panel choklari kuchi. */
function wallMaterial(t: Textures, relief: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: t.concrete, normalMap: relief ? t.concrete_n : null, roughness: 0.86 });
  m.normalScale.setScalar(1.1);
  m.onBeforeCompile = (s) => {
    s.uniforms.brickMap = { value: t.brick };
    s.uniforms.brickNormal = { value: t.brick_n };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 kind; varying vec2 vKind; varying vec3 vPos; varying float vWall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPos = position; vWall = 1.0 - abs(normal.y); vKind = kind;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vKind; varying vec3 vPos; varying float vWall; uniform sampler2D brickMap, brickNormal;${NOISE}`)
      .replace('#include <map_fragment>', `
        vec2 brickUv = vMapUv * vec2(2.1333, 2.6667); // 1.5 x 1.2 m
        float brickK = vWall > 0.5 ? vKind.x : 0.0;
        diffuseColor *= mix(texture2D(map, vMapUv), texture2D(brickMap, brickUv), brickK);
        float side = vMapUv.x * 3.2;
        float fy = fwidth(vPos.y) + 1e-4, seams = 0.0, plinth = 0.0;
        if (vWall > 0.5) {
          plinth = 1.0 - smoothstep(0.9, 0.9 + fy, vPos.y - 0.3);
          float fx = fwidth(side) + 1e-4;
          vec2 q = abs(fract(vec2(side / 3.2, (vPos.y - 1.0) / 2.8)) - 0.5);
          seams = max(smoothstep(0.492 - fx * 0.3, 0.496, q.x), smoothstep(0.49 - fy * 0.3, 0.495, q.y)) * vKind.y * (1.0 - smoothstep(0.08, 0.4, max(fx, fy)));
          float streak = noise2(vec2(side * 1.7, vPos.y * 0.09)) * 0.6 + noise2(vec2(side * 6.0, vPos.y * 0.25)) * 0.4;
          float blot = noise2(vec2(side, vPos.y) * 0.21);
          diffuseColor.rgb *= (0.84 + 0.2 * streak + 0.1 * blot) * mix(0.78, 1.0, smoothstep(0.0, 4.5, vPos.y)) * (1.0 - 0.38 * plinth) * (1.0 - 0.45 * seams);
        } else diffuseColor.rgb *= 0.8 + 0.3 * noise2(vPos.xz * 0.3);`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(brickNormal, brickUv).xyz, brickK) * 2.0 - 1.0;
          mapN.xy *= normalScale;
          normal = normalize(tbn * mapN);
        #endif`);
  };
  return m;
}

/** Vitrinalar: kunduzi oyna, tunda ichidan yorug'. */
export function shopMaterial(t: Textures): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: t.shops, vertexColors: true, emissiveMap: t.shops, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.42, metalness: 0.1 });
}
/** Barglar: rasmli kartochkalar, normal tojdan tashqariga qaraydi — yumshoq yorug'lik. */
export function leafMaterial(t: Textures): THREE.MeshStandardMaterial {
  const m = fadeNear(new THREE.MeshStandardMaterial({ map: t.leaves, vertexColors: true, roughness: 0.9, alphaTest: 0.4, side: THREE.DoubleSide, envMapIntensity: 0.6 })), fade = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    fade.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * 0.06;');
  };
  m.customProgramCacheKey = () => 'leaf';
  return m;
}

export type LayerName = 'ground' | 'asphalt' | 'walk' | 'mark' | 'grass' | 'water' | 'solid' | 'glass' | 'detail';
/** uv qadami (m): shu masofada tekstura bir marta takrorlanadi. 0 — tekstura yo'q. */
export const TILE: Record<LayerName, number> = { ground: 5, asphalt: 6, walk: 2.5, mark: 0, grass: 3.2, water: 0, solid: 3.2, glass: 0, detail: 3.2 };

/** relief=false — past grafika: relyef xaritalarisiz (tezroq). */
export function cityMaterials(t: Textures, relief: boolean): Record<LayerName, THREE.MeshStandardMaterial> {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...p });
  const nm = (n: THREE.Texture, k: number) => (relief ? { normalMap: n, normalScale: new THREE.Vector2(k, k) } : {});
  return {
    ground: ground({ map: t.grass, roughness: 1, ...nm(t.grass_n, 0.7) }, 0.09, 0.5),
    asphalt: ground({ color: new THREE.Color(2.5, 2.42, 2.3), map: t.asphalt, roughness: 0.88, ...nm(t.asphalt_n, 0.9) }, 0.17, 0.5),
    walk: ground({ map: t.paving, roughness: 0.82, ...nm(t.paving_n, 1) }, 0.3, 0.36),
    mark: std({ roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    grass: ground({ color: new THREE.Color(1.25, 1.2, 1.1), map: t.grass, roughness: 1, ...nm(t.grass_n, 0.8) }, 0.2, 0.5),
    water: std({ roughness: 0.08, metalness: 0.35, envMapIntensity: 1.3 }),
    solid: wallMaterial(t, relief),
    glass: glassMaterial(),
    detail: std({ map: t.concrete, roughness: 0.75 }),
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
