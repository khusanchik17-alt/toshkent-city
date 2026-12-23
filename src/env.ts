// Kun va tun sikli: osmon gumbazi, quyosh, atrof-muhit aksi, tuman va ufqdagi tog'lar
// Ob-havo: quyoshli, bulutli, yomg'irli, tumanli, shamolli + avtomatik almashinuv
import * as THREE from 'three';
import { night, WIND, WIND_TIME } from './materials';
import { clamp } from './util';

const DAY_SECONDS = 480; // to'liq kun necha soniya davom etadi

export type Weather = 'sunny' | 'cloudy' | 'rain' | 'fog' | 'wind';
export const WEATHERS: { id: Weather; name: string; icon: string }[] = [
  { id: 'sunny', name: 'Quyoshli', icon: '☀️' },
  { id: 'cloudy', name: 'Bulutli', icon: '☁️' },
  { id: 'rain', name: 'Yomg‘irli', icon: '🌧️' },
  { id: 'fog', name: 'Tumanli', icon: '🌫️' },
  { id: 'wind', name: 'Shamolli', icon: '💨' },
];
export const weatherLabel = (w: Weather): string => `${WEATHERS.find((x) => x.id === w)?.icon ?? ''} ${WEATHERS.find((x) => x.id === w)?.name ?? ''}`;

type Pal = Record<'top' | 'mid' | 'hor' | 'hemi' | 'sun', THREE.Color>;
const palette = (top: number, mid: number, hor: number, hemi: number, sun: number): Pal => ({
  top: new THREE.Color(top), mid: new THREE.Color(mid), hor: new THREE.Color(hor), hemi: new THREE.Color(hemi), sun: new THREE.Color(sun),
});
const NIGHT = palette(0x0a1024, 0x18264a, 0x33466c, 0x7f93c8, 0x9db4e6);
const SUNSET = palette(0x2b3a6e, 0x9a6a86, 0xffb27a, 0xffc49a, 0xff9a55);
const DAY = palette(0x2f74c8, 0x7fb6e6, 0xcfe4f3, 0xf2f1ee, 0xfff0d8);

const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }';
const SKY_FRAG = `
varying vec3 vDir; uniform vec3 top, mid, hor, sunCol, sunDir; uniform float uNight, uTime, uCloud, uGloom;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.22, y));
  c = mix(c, top, smoothstep(0.18, 0.85, y));
  float s = max(dot(d, sunDir), 0.0);
  c += sunCol * (pow(s, 900.0) * 6.0 + pow(s, 18.0) * 0.22) * step(-0.05, sunDir.y);
  if (y > 0.02) {
    vec2 p = d.xz / (y + 0.12) * 1.3 + uTime * 0.004;
    float cl = n(p) * 0.55 + n(p * 2.3) * 0.3 + n(p * 5.1) * 0.15;
    cl = smoothstep(max(0.1, 0.52 - uCloud * 0.4), max(0.35, 0.82 - uCloud * 0.35), cl) * smoothstep(0.02, 0.2, y);
    vec3 cloudCol = mix(hor * 1.08 + sunCol * 0.12, mid * 0.5, uNight);
    cloudCol = mix(cloudCol, vec3(0.42, 0.46, 0.52), uGloom * (1.0 - uNight * 0.6));
    c = mix(c, cloudCol, clamp(cl * (0.75 + uCloud * 0.35), 0.0, 1.0));
    vec2 g = floor(d.xz / (y + 0.4) * 130.0);
    c += step(0.9965, h(g)) * uNight * (1.0 - cl) * 0.8 * h(g + 3.0);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Environment {
  time = 0.4; // 0..1, boshlanish: ertalab soat to'qqiz yarim
  weather: Weather = 'sunny';
  weatherAuto = true;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x4a4a48, 1);
  private readonly fog = new THREE.Fog(0xffffff, 200, 1000);
  private baseFar = 1000;
  private weatherTimer = 75;
  private readonly rain: Rain;
  private readonly dir = new THREE.Vector3();
  private readonly uniforms = {
    top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() },
    sunCol: { value: new THREE.Color() }, sunDir: { value: this.dir }, uNight: night, uTime: { value: 0 },
    uCloud: { value: 0 }, uGloom: { value: 0 },
  };
  private readonly sky: THREE.Mesh;
  private readonly hills: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly skyScene = new THREE.Scene();
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envTime = -1;

  constructor(private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
    const geo = new THREE.SphereGeometry(1, 24, 16);
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = 10; // oxirida chiziladi: binolar yopgan piksellar bekor hisoblanmaydi
    this.sky.frustumCulled = false;
    this.sky.scale.setScalar(50);
    this.hills = new THREE.Mesh(hillsGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false }));
    this.hills.renderOrder = 11;
    this.hills.frustumCulled = false;
    this.skyScene.add(new THREE.Mesh(geo, mat));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    scene.add(this.sky, this.hills, this.hemi, this.sun, this.sun.target);
    this.rain = new Rain(scene);
  }

  /** Ob-havoni qo'lda o'zgartiradi (auto=false) yoki avtomatik siklga qaytaradi. */
  setWeather(w: Weather | 'auto'): void {
    if (w === 'auto') { this.weatherAuto = true; this.weatherTimer = 75; return; }
    this.weatherAuto = false;
    this.weather = w;
    this.weatherTimer = 75;
  }

  /** Hozirgi ob-havo parametrlari: bulut, zulmat, shamol, tuman chegarasi. */
  private weatherParams(): { cloud: number; gloom: number; wind: number; fogNear: number; fogFar: number; sunK: number } {
    const far = this.baseFar;
    switch (this.weather) {
      case 'cloudy': return { cloud: 0.85, gloom: 0.55, wind: 0.5, fogNear: far * 0.28, fogFar: far * 0.85, sunK: 0.45 };
      case 'rain': return { cloud: 1, gloom: 0.85, wind: 0.65, fogNear: far * 0.1, fogFar: far * 0.6, sunK: 0.22 };
      case 'fog': return { cloud: 0.3, gloom: 0.45, wind: 0.3, fogNear: far * 0.02, fogFar: far * 0.32, sunK: 0.5 };
      case 'wind': return { cloud: 0.35, gloom: 0.15, wind: 1, fogNear: far * 0.4, fogFar: far, sunK: 0.9 };
      default: return { cloud: 0.12, gloom: 0, wind: 0.25, fogNear: far * 0.4, fogFar: far, sunK: 1 };
    }
  }

  /** Soya xaritasi o'lchami va qamrovi. size=0 — soyasiz. */
  setShadow(size: number, range: number): void {
    const s = this.sun.shadow;
    this.sun.castShadow = size > 0;
    if (!size) return;
    if (s.mapSize.x !== size) {
      s.mapSize.set(size, size);
      s.map?.dispose();
      s.map = null;
    }
    Object.assign(s.camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: 420 });
    s.camera.updateProjectionMatrix();
  }
  setFar(far: number): void {
    this.baseFar = far;
    this.fog.near = far * 0.4;
    this.fog.far = far;
    this.sky.scale.setScalar(far * 0.9);
    this.hills.scale.setScalar(far * 0.9);
  }

  clock(): string {
    const m = Math.floor(this.time * 1440);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  update(dt: number, cam: THREE.Vector3, fx: number, fz: number): void {
    if (this.weatherAuto) {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        const seq: Weather[] = ['sunny', 'cloudy', 'wind', 'cloudy', 'fog', 'sunny', 'rain'];
        this.weather = seq[Math.floor(Math.random() * seq.length)];
        this.weatherTimer = 60 + Math.random() * 45;
      }
    }
    const wp = this.weatherParams();
    const dampK = 1 - Math.exp(-1.2 * dt);
    this.uniforms.uCloud.value += (wp.cloud - this.uniforms.uCloud.value) * dampK;
    this.uniforms.uGloom.value += (wp.gloom - this.uniforms.uGloom.value) * dampK;
    WIND.value += (wp.wind - WIND.value) * dampK;
    WIND_TIME.value += dt * (1 + wp.wind * 1.6);
    this.fog.near += (wp.fogNear - this.fog.near) * dampK;
    this.fog.far += (wp.fogFar - this.fog.far) * dampK;
    this.rain.setActive(this.weather === 'rain', WIND.value);
    this.rain.update(dt, cam);
    this.time = (this.time + dt / DAY_SECONDS) % 1;
    const th = 2 * Math.PI * (this.time - 0.25), elev = Math.sin(th);
    const wd = clamp((elev - 0.02) / 0.3, 0, 1), wn = clamp(-elev / 0.2, 0, 1), ws = Math.max(0, 1 - wd - wn);
    const mix = (k: keyof Pal, out: THREE.Color) => out.setRGB(
      NIGHT[k].r * wn + SUNSET[k].r * ws + DAY[k].r * wd, NIGHT[k].g * wn + SUNSET[k].g * ws + DAY[k].g * wd, NIGHT[k].b * wn + SUNSET[k].b * ws + DAY[k].b * wd);
    night.value = clamp((0.16 - elev) / 0.24, 0, 1);
    const u = this.uniforms;
    mix('top', u.top.value); mix('mid', u.mid.value); mix('hor', u.hor.value); mix('sun', u.sunCol.value); mix('hemi', this.hemi.color);
    u.uTime.value += dt;
    this.dir.set(-0.6 * Math.cos(th), elev, 0.55 * Math.cos(th) + 0.25).normalize();
    this.fog.color.copy(u.hor.value);
    this.hills.material.color.copy(u.hor.value);
    this.sky.position.copy(cam);
    this.hills.position.set(cam.x, 0, cam.z);

    // kechasi quyosh o'rniga xira oy nuri tushadi
    const moon = elev < -0.03;
    this.sun.color.copy(u.sunCol.value);
    this.sun.intensity = moon ? 0.9 * clamp((-elev - 0.03) * 8, 0, 1) : 3.4 * clamp((elev + 0.03) * 4, 0, 1) * wp.sunK;
    this.hemi.intensity = (0.85 + 0.45 * wd + 0.35 * ws) * (1 + wp.gloom * 0.45);
    this.scene.environmentIntensity = 0.3 + 0.12 * wd + 0.2 * ws;

    // soya kamerasi teksel qadami bilan suriladi — chekkalari "qaynamaydi"
    const s = this.sun.shadow, texel = (s.camera.right - s.camera.left) / s.mapSize.x * 8;
    const L = moon ? new THREE.Vector3(-this.dir.x, -elev + 0.3, -this.dir.z).normalize() : this.dir;
    this.sun.target.position.set(Math.round(fx / texel) * texel, 0, Math.round(fz / texel) * texel);
    this.sun.position.copy(this.sun.target.position).addScaledVector(L, 200);

    if (Math.abs(this.time - this.envTime) > 0.035) {
      this.envTime = this.time;
      const old = this.envRT;
      this.envRT = this.pmrem.fromScene(this.skyScene, 0, 0.1, 10);
      this.scene.environment = this.envRT.texture;
      old?.dispose();
    }
  }
}

/** Yomg'ir: kameraning atrofida doimiy yog'uvchi tomchilar (InstancedMesh). */
class Rain {
  private readonly mesh: THREE.InstancedMesh;
  private readonly drops: Float32Array; // x, y, z — kamera nisbiy
  private readonly dummy = new THREE.Object3D();
  private active = false;
  private wind = 0.3;
  constructor(scene: THREE.Scene) {
    const n = 700;
    this.drops = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * 60;
      this.drops[i * 3 + 1] = Math.random() * 25;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }
    const geo = new THREE.BoxGeometry(0.02, 0.55, 0.02);
    const mat = new THREE.MeshBasicMaterial({ color: 0xaec6e8, transparent: true, opacity: 0.55, fog: false, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  setActive(on: boolean, wind: number): void {
    this.active = on;
    this.wind = wind;
    this.mesh.visible = on;
  }
  update(dt: number, cam: THREE.Vector3): void {
    if (!this.active) return;
    const fall = 17 + this.wind * 4, slant = this.wind * 0.35;
    for (let i = 0; i < this.drops.length; i += 3) {
      this.drops[i + 1] -= fall * dt;
      this.drops[i] += slant * fall * 0.35 * dt;
      if (this.drops[i + 1] < 0) {
        this.drops[i + 1] = 24 + Math.random() * 3;
        this.drops[i] = (Math.random() - 0.5) * 60;
        this.drops[i + 2] = (Math.random() - 0.5) * 60;
      }
      this.dummy.position.set(cam.x + this.drops[i], this.drops[i + 1], cam.z + this.drops[i + 2]);
      this.dummy.rotation.set(0, 0, -slant * 0.5);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i / 3, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Ufqdagi tog' tizmasi (birlik radius); rangi tuman rangiga ko'paytiriladi. */
function hillsGeometry(): THREE.BufferGeometry {
  const N = 160, pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const ridge = 0.035 + 0.03 * Math.abs(Math.sin(a * 5.3)) * Math.abs(Math.cos(a * 3.0)) + 0.014 * Math.abs(Math.sin(a * 17)) + 0.008 * Math.sin(a * 41);
    const h = ridge * (0.35 + 0.65 * (0.5 - 0.5 * Math.cos(a))) * (i % N ? 1 : 1);
    pos.push(Math.sin(a), -0.02, Math.cos(a), Math.sin(a), Math.max(0.006, h), Math.cos(a));
    col.push(1, 1, 1, 0.72, 0.78, 0.86);
    if (i < N) { const j = i * 2; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2, j, j + 2, j + 1, j + 1, j + 2, j + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
