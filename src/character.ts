// Odam: skelet animatsiyalari (yurish, yugurish, sakrash, yiqilish) tezlik va holatga qarab aralashtiriladi
import * as THREE from 'three';
import { BONES, Clip, CLIPS, HairStyle, Legs, makeSkeleton, Part, personGeometry } from './person';
import { clamp, damp } from './util';

export interface HumanoidLook {
  woman?: boolean;
  height?: number;
  build?: number; // gavda kengligi koeffitsiyenti
  skin: number;
  hair: number;
  top: number; // ko'ylak
  bottom: number; // shim yoki yubka
  boots: number;
  hairStyle?: HairStyle;
  sleeves?: 'long' | 'short';
  legs?: Legs;
  backpack?: number; // sumka rangi
}
export type Pose = 'none' | 'jump' | 'scared' | 'down';

const MODEL_HEIGHT = 1.79;
const NAMES = Object.keys(CLIPS) as Clip[];

/** Bir qadam siklida bosib o'tiladigan masofa: oyoq yerda sirpanmasligi uchun animatsiyadan o'lchanadi. */
function strideOf(name: Clip): number {
  const o = new THREE.Group(), sk = makeSkeleton(), foot = sk.bones[BONES.findIndex((b) => b.name === 'FootL')], v = new THREE.Vector3();
  o.add(sk.bones[0]);
  const mixer = new THREE.AnimationMixer(o);
  mixer.clipAction(CLIPS[name]).play();
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 24; i++) {
    mixer.setTime((i / 24) * CLIPS[name].duration);
    o.updateMatrixWorld(true);
    v.setFromMatrixPosition(foot.matrixWorld);
    lo = Math.min(lo, v.z);
    hi = Math.max(hi, v.z);
  }
  return (hi - lo) * 2;
}
const STRIDE = { walk: strideOf('Walking'), run: strideOf('Running') * 1.9 }; // yugurishda uchish bosqichi bor

const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide, envMapIntensity: 0.8 });

export class Humanoid {
  readonly root = new THREE.Group();
  private readonly body: THREE.Object3D;
  private readonly mesh: THREE.SkinnedMesh;
  private readonly bones: Record<string, THREE.Object3D> = {};
  private readonly mixer: THREE.AnimationMixer;
  private readonly act: Record<Clip, THREE.AnimationAction>;
  private readonly tall: number;
  private phase = Math.random();
  private speed = 0;
  private w: Record<'jump' | 'land' | 'down' | 'up' | 'scared' | 'wave', number> = { jump: 0, land: 0, down: 0, up: 0, scared: 0, wave: 0 };
  private air = 0;
  private landing = 0;
  private fall = 0;
  private rise = 0;
  private waving = 0;
  // qo'lda boshqariladigan harakatlar: o'tirish, telefon, musht, engashish
  private sitOn = false;
  private phoneOn = false;
  private sitW = 0;
  private phoneW = 0;
  private bendT = 0;
  private punchT = 0;
  private look = 0;
  private lag = 0;
  private readonly q = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];

  constructor(look: HumanoidLook) {
    const src = personGeometry({ woman: !!look.woman, hair: look.hairStyle ?? 'short', sleeves: look.sleeves ?? 'short', legs: look.legs ?? 'pants', backpack: look.backpack !== undefined });
    const g = new THREE.BufferGeometry();
    g.setIndex(src.index);
    for (const n of ['position', 'normal', 'skinIndex', 'skinWeight']) g.setAttribute(n, src.getAttribute(n));
    // ranglar har odamga alohida, qolgan buferlar umumiy
    const lips = new THREE.Color(look.skin).lerp(new THREE.Color(0x7a1f24), look.woman ? 0.55 : 0.22).getHex();
    const colors: Record<Part, number> = {
      [Part.Skin]: look.skin, [Part.Top]: look.top, [Part.Bottom]: look.bottom, [Part.Shoes]: look.boots, [Part.Hair]: look.hair, [Part.Dark]: 0x140e0b, [Part.White]: 0xe9e6e0,
      [Part.Cloth]: look.hairStyle === 'cap' ? look.bottom : look.boots, [Part.Pack]: look.backpack ?? 0, [Part.Lips]: lips, [Part.Sole]: 0xd8d8d4,
    };
    const pal = Object.fromEntries(Object.entries(colors).map(([k, c]) => [k, new THREE.Color(c).toArray().map((v) => Math.round(v * 255))]));
    const part = src.getAttribute('part'), col = new Uint8Array(part.count * 3);
    for (let i = 0; i < part.count; i++) col.set(pal[part.getX(i)], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    const skeleton = makeSkeleton();
    for (const b of skeleton.bones) this.bones[b.name] = b;
    this.mesh = new THREE.SkinnedMesh(g, MAT);
    this.mesh.add(skeleton.bones[0]);
    this.mesh.bind(skeleton);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6); // har kadrda qayta hisoblanmaydi
    this.body = this.mesh;
    this.tall = (look.height ?? 1.8) / MODEL_HEIGHT;
    const b = look.build ?? 1;
    this.body.scale.set(this.tall * b, this.tall, this.tall * b);
    this.root.add(this.body);
    this.mixer = new THREE.AnimationMixer(this.body);
    this.act = Object.fromEntries(NAMES.map((n) => {
      const a = this.mixer.clipAction(CLIPS[n]);
      a.play();
      a.paused = true; // vaqt qo'lda boshqariladi: yurish va yugurish fazasi mos tushadi
      a.setEffectiveWeight(n === 'Idle' ? 1 : 0);
      return [n, a];
    })) as Humanoid['act'];
  }

  setShadow(on: boolean): void {
    this.mesh.castShadow = on;
  }
  wave(): void {
    this.waving = 2.2;
  }
  /** O'tirish / turish holatini almashtiradi. */
  setSit(on: boolean): void {
    this.sitOn = on;
  }
  isSitting(): boolean {
    return this.sitOn;
  }
  /** Telefonda gaplashish holati (NPC va o'yinchi uchun). */
  setPhone(on: boolean): void {
    this.phoneOn = on;
  }
  /** Musht zarbasini bajaradi (0.45 soniya). */
  doPunch(): void {
    if (this.punchT <= 0) this.punchT = 0.45;
  }
  /** Engashishni bajaradi (0.7 soniya). */
  doBend(): void {
    if (this.bendT <= 0) this.bendT = 0.7;
  }

  /** Suyakni tanaga nisbatan o'q atrofida buradi (suyakning o'z o'qlaridan qat'i nazar). */
  private turn(name: string, axis: THREE.Vector3, angle: number): void {
    const b = this.bones[name];
    if (!b || Math.abs(angle) < 0.004) return;
    const [p, r, t] = this.q;
    p.identity();
    for (let o = b.parent; o && o !== this.body; o = o.parent) p.premultiply(o.quaternion);
    r.setFromAxisAngle(axis, angle).multiply(p);
    b.quaternion.premultiply(t.copy(p).invert().multiply(r));
  }

  /**
   * speed (m/s) bo'yicha turish, yurish va yugurish aralashadi. lookAt — boshning burilishi (radian).
   * step > 0 bo'lsa animatsiya shu oraliqda bir yangilanadi (uzoqdagi piyodalar protsessorni band qilmaydi).
   */
  update(dt: number, speed: number, pose: Pose = 'none', lookAt = 0, step = 0): void {
    this.lag += dt;
    if (this.lag < step) return;
    const d = this.lag, { act, w } = this, D = (n: Clip) => CLIPS[n].duration;
    this.lag = 0;
    this.speed += (speed - this.speed) * damp(12, d);
    const v = this.speed / this.tall;
    const run = clamp((v - 2.2) / 2.2, 0, 1), move = clamp(v / 0.7, 0, 1);
    const stride = STRIDE.walk + (STRIDE.run - STRIDE.walk) * run;
    this.phase = (this.phase + clamp(v / stride, 0, 2.3) * d) % 1;

    const ease = (k: keyof typeof w, on: boolean, rate: number) => { w[k] += ((on ? 1 : 0) - w[k]) * damp(rate, d); if (w[k] < 0.004) w[k] = 0; };
    if (pose === 'jump') { this.air += d; this.landing = 0.3; } else { this.air = 0; this.landing -= d; }
    if (pose === 'down') { this.fall += d; this.rise = D('GettingUp'); } else { if (w.down < 0.01) this.fall = 0; this.rise -= d * 2; }
    this.waving -= d;
    ease('jump', pose === 'jump', 16);
    ease('land', pose !== 'jump' && this.landing > 0 && v < 3, 18);
    ease('down', pose === 'down', 11);
    ease('up', pose !== 'down' && this.rise > 0, 14);
    ease('scared', pose === 'scared', 10);
    ease('wave', this.waving > 0, 9);
    this.sitW += ((this.sitOn ? 1 : 0) - this.sitW) * damp(8, d);
    this.phoneW += ((this.phoneOn ? 1 : 0) - this.phoneW) * damp(6, d);
    if (this.bendT > 0) this.bendT -= d;
    if (this.punchT > 0) this.punchT -= d;

    const special = Math.min(1, w.jump + w.land + w.down + w.up), k = special / Math.max(1e-6, w.jump + w.land + w.down + w.up), free = (1 - special) * (1 - this.sitW * 0.92);
    const set = (n: Clip, weight: number, time: number) => { act[n].enabled = weight > 0.003; act[n].setEffectiveWeight(weight); act[n].time = time; };
    act.Idle.time = (act.Idle.time + d) % D('Idle');
    set('Idle', free * (1 - move), act.Idle.time);
    set('Walking', free * move * (1 - run), this.phase * D('Walking'));
    set('Running', free * move * run, this.phase * D('Running'));
    set('Jumping', w.jump * k, Math.min(D('Jumping') - 0.01, 0.2 + this.air * 0.9));
    set('Landing', w.land * k, clamp(0.3 - this.landing, 0, 0.3) * 1.6);
    set('LyingDown', w.down * k, Math.min(D('LyingDown') - 0.01, this.fall * 2.4));
    set('GettingUp', w.up * k, clamp(D('GettingUp') - this.rise, 0, D('GettingUp') - 0.01));
    this.mixer.update(0);

    this.look += (lookAt - this.look) * damp(6, d);
    this.turn('Neck', UP, this.look * 0.35);
    this.turn('Head', UP, this.look * 0.6);
    if (w.scared) { // qo'llarini ko'taradi
      for (const s of ['L', 'R']) { this.turn(`UpperArm${s}`, RIGHT, -1.0 * w.scared); this.turn(`ForeArm${s}`, RIGHT, -1.35 * w.scared); }
      this.turn('Spine', RIGHT, -0.1 * w.scared);
    }
    if (w.wave) {
      this.turn('UpperArmR', FRONT, -2.1 * w.wave);
      this.turn('ForeArmR', FRONT, (-0.55 + Math.sin(this.waving * 11) * 0.42) * w.wave);
    }
    // ---- qo'lda boshqariladigan harakatlar (mixer ustiga qo'shimcha burilish) ----
    if (this.sitW > 0.01) {
      // dumba yer sari, oyoqlar oldinga va tovon pastga: o'tirgan holat
      this.bones.Hips.position.y -= 0.55 * this.sitW;
      for (const s of ['L', 'R'] as const) {
        this.turn(`UpperLeg${s}`, RIGHT, -1.5 * this.sitW);
        this.turn(`LowerLeg${s}`, RIGHT, 1.5 * this.sitW);
      }
      this.turn('Spine', RIGHT, 0.12 * this.sitW);
      this.turn('UpperArmL', RIGHT, -0.4 * this.sitW);
      this.turn('UpperArmR', RIGHT, -0.4 * this.sitW);
      this.turn('ForeArmL', RIGHT, -0.7 * this.sitW);
      this.turn('ForeArmR', RIGHT, -0.7 * this.sitW);
    }
    if (this.bendT > 0) {
      const wB = Math.sin((1 - this.bendT / 0.7) * Math.PI); // pastga va qaytish
      this.turn('Spine', RIGHT, 0.75 * wB);
      this.turn('Chest', RIGHT, 0.45 * wB);
      this.turn('Head', RIGHT, 0.35 * wB);
      this.turn('UpperArmL', RIGHT, -0.25 * wB);
      this.turn('UpperArmR', RIGHT, -0.25 * wB);
      this.bones.Hips.position.y -= 0.12 * wB;
    }
    if (this.punchT > 0) {
      const wP = Math.sin((1 - this.punchT / 0.45) * Math.PI); // tez cho'zilib qaytish
      this.turn('UpperArmR', RIGHT, -1.55 * wP);
      this.turn('ForeArmR', RIGHT, 0.15 * wP);
      this.turn('UpperArmL', RIGHT, 0.35 * wP);
      this.turn('Chest', UP, 0.25 * wP);
      this.bones.Hips.position.y += 0.03 * wP;
    }
    if (this.phoneW > 0.01) {
      // o'ng qo'l quloq yonida, bosh telefonga qaraydi
      this.turn('UpperArmR', RIGHT, -0.85 * this.phoneW);
      this.turn('ForeArmR', RIGHT, -1.25 * this.phoneW);
      this.turn('UpperArmR', FRONT, 0.25 * this.phoneW);
      this.turn('Head', RIGHT, 0.4 * this.phoneW);
      this.turn('UpperArmL', RIGHT, -0.15 * this.phoneW);
    }
  }
}
const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0), FRONT = new THREE.Vector3(0, 0, 1);
