// Kun va tun sikli: osmon gumbazi, quyosh, atrof-muhit aksi, tuman va ufqdagi tog'lar
import * as THREE from 'three';
import { night } from './materials';
import { clamp } from './util';

const DAY_SECONDS = 480; // to'liq kun necha soniya davom etadi

type Pal = Record<'top' | 'mid' | 'hor' | 'hemi' | 'sun', THREE.Color>;
const palette = (top: number, mid: number, hor: number, hemi: number, sun: number): Pal => ({
  top: new THREE.Color(top), mid: new THREE.Color(mid), hor: new THREE.Color(hor), hemi: new THREE.Color(hemi), sun: new THREE.Color(sun),
});
const NIGHT = palette(0x0a1024, 0x18264a, 0x33466c, 0x7f93c8, 0x9db4e6);
const SUNSET = palette(0x2b3a6e, 0x9a6a86, 0xffb27a, 0xffc49a, 0xff9a55);
const DAY = palette(0x2f74c8, 0x7fb6e6, 0xcfe4f3, 0xf2f1ee, 0xfff0d8);

const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }';
const SKY_FRAG = `
varying vec3 vDir; uniform vec3 top, mid, hor, sunCol, sunDir; uniform float uNight, uTime;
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
    cl = smoothstep(0.52, 0.82, cl) * smoothstep(0.02, 0.2, y);
    c = mix(c, mix(hor * 1.08 + sunCol * 0.12, mid * 0.5, uNight), cl * 0.75);
    vec2 g = floor(d.xz / (y + 0.4) * 130.0);
    c += step(0.9965, h(g)) * uNight * (1.0 - cl) * 0.8 * h(g + 3.0);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Environment {
  time = 0.4; // 0..1, boshlanish: ertalab soat to'qqiz yarim
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x4a4a48, 1);
  private readonly fog = new THREE.Fog(0xffffff, 200, 1000);
  private readonly dir = new THREE.Vector3();
  private readonly uniforms = {
    top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() },
    sunCol: { value: new THREE.Color() }, sunDir: { value: this.dir }, uNight: night, uTime: { value: 0 },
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
    this.fog.near = far * 0.4;
    this.fog.far = far;
    this.sky.scale.setScalar(far * 0.9);
    this.hills.scale.setScalar(far * 0.9);
  }

  /** Tun darajasi: 0 — kunduz, 1 — tun. */
  get night(): number {
    return night.value;
  }
  clock(): string {
    const m = Math.floor(this.time * 1440);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  update(dt: number, cam: THREE.Vector3, fx: number, fz: number): void {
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
    this.sun.intensity = moon ? 0.9 * clamp((-elev - 0.03) * 8, 0, 1) : 3.4 * clamp((elev + 0.03) * 4, 0, 1);
    this.hemi.intensity = 1.35 - 0.05 * wd - 0.1 * ws;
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
