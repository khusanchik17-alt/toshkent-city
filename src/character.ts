// Odam: tezlik va holatga qarab pozalar silliq aralashadi (yurish, yugurish, sakrash, musht, o'tirish, engashish, yiqilish)
import * as THREE from 'three';
import { applyPose, blend, C, COWER, crouch, DROP, Gait, gaitPose, idlePose, LAND, LIE, Pose, pose, punchPose, RISE, SIT, STRIDE } from './motion';
import { HairStyle, Legs, makeSkeleton, Part, personGeometry } from './person';
import { angleDiff, clamp, damp } from './util';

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
  gait?: Partial<Gait>;
  phone?: boolean; // telefonga qarab yuradi
}
export type State = 'none' | 'jump' | 'scared' | 'down' | 'sit' | 'crouch';

const MODEL_HEIGHT = 1.79;
const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide, envMapIntensity: 0.8 });
const smooth = (x: number): number => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const gait = pose(), extra = pose(), out = pose(); // umumiy ish buferlari

export const PUNCH_TIME = 0.52; // bitta zarba davomiyligi
export const PUNCH_HIT = 0.2; // zarba nishonga tegadigan lahza

export class Humanoid {
  readonly root = new THREE.Group();
  readonly head: THREE.Object3D;
  private readonly mesh: THREE.SkinnedMesh;
  private readonly tall: number;
  private readonly gait: Gait;
  private readonly phone: boolean;
  private readonly step: number; // yubkada qadam qisqaroq
  private phase = Math.random();
  private clock = Math.random() * 60;
  private speed = 0;
  private lean = 0; // tezlanishda oldinga, to'xtashda orqaga og'ish
  private bank = 0; // burilishda ichkariga og'ish
  private facing = NaN;
  private turning = 0;
  private readonly w = { jump: 0, land: 0, down: 0, sit: 0, scared: 0, crouch: 0, wave: 0, phone: 0, punch: 0 };
  private air = 0;
  private punchT = 9;
  private punchSide = 1;
  private waving = 0;
  private look = 0;
  private lag = 0;

  constructor(look: HumanoidLook) {
    const src = personGeometry({ woman: !!look.woman, hair: look.hairStyle ?? 'short', sleeves: look.sleeves ?? 'short', legs: look.legs ?? 'pants', backpack: look.backpack !== undefined, phone: !!look.phone });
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
    this.head = skeleton.bones.find((b) => b.name === 'Head')!;
    this.mesh = new THREE.SkinnedMesh(g, MAT);
    this.mesh.add(skeleton.bones[0]);
    this.mesh.bind(skeleton);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6); // har kadrda qayta hisoblanmaydi
    this.tall = (look.height ?? 1.8) / MODEL_HEIGHT;
    this.gait = { arms: 1, sway: look.woman ? 1.5 : 1, lean: 0, toes: 6, ...look.gait };
    this.phone = !!look.phone;
    this.step = look.legs === 'skirt' ? 0.86 : 1;
    const b = look.build ?? 1;
    this.mesh.scale.set(this.tall * b, this.tall, this.tall * b);
    this.root.add(this.mesh);
  }

  setShadow(on: boolean): void {
    this.mesh.castShadow = on;
  }
  wave(): void {
    this.waving = 2.2;
  }
  /** O'tirgan yoki yotgan: turib olmaguncha yurolmaydi. */
  get seated(): boolean {
    return this.w.sit > 0.3 || this.w.down > 0.2;
  }
  /** Musht: har safar qo'l almashadi. Oldingi zarba tugamagan bo'lsa false. */
  punch(): boolean {
    if (this.punchT < PUNCH_TIME * 0.72) return false;
    this.punchT = 0;
    this.punchSide = 1 - this.punchSide;
    return true;
  }

  /**
   * speed (m/s) bo'yicha turish, yurish va yugurish aralashadi. lookAt — boshning burilishi (radian).
   * step > 0 bo'lsa poza shu oraliqda bir yangilanadi (uzoqdagi piyodalar protsessorni band qilmaydi).
   */
  update(dt: number, speed: number, state: State = 'none', lookAt = 0, step = 0): void {
    this.lag += dt;
    if (this.lag < step || dt <= 0) return;
    const d = this.lag, { w, root } = this;
    this.lag = 0;
    const before = this.speed;
    this.speed += (speed - this.speed) * damp(14, d);
    const v = this.speed / this.tall, acc = clamp((this.speed - before) / d, -14, 14);
    const spin = Number.isNaN(this.facing) ? 0 : clamp(angleDiff(this.facing, root.rotation.y) / d, -8, 8);
    this.facing = root.rotation.y;
    this.turning += (Math.abs(spin) - this.turning) * damp(9, d);
    this.lean += (acc * (acc > 0 ? 0.9 : 0.7) - this.lean) * damp(7, d);
    this.bank += (clamp(spin * this.speed * 0.55, -13, 13) - this.bank) * damp(7, d);

    const ease = (k: keyof typeof w, on: boolean, rate: number) => { w[k] += ((on ? 1 : 0) - w[k]) * damp(rate, d); if (w[k] < 0.004) w[k] = 0; };
    const linear = (k: keyof typeof w, on: boolean, secs: number) => { w[k] = clamp(w[k] + (on ? d : -d) / secs, 0, 1); };
    const jump = state === 'jump';
    if (jump) { this.air += d; w.land = this.air > 0.25 ? 1 : 0; } else { this.air = 0; w.land = Math.max(0, w.land - d * (v > 2 ? 5.5 : 3)); }
    this.waving -= d;
    this.punchT += d;
    this.clock += d;
    ease('jump', jump, 15);
    linear('down', state === 'down', state === 'down' ? 0.5 : 0.75);
    linear('sit', state === 'sit' || (state !== 'down' && w.down > 0.25), state === 'sit' ? 0.85 : 0.6); // yotgan odam avval o'tiradi, keyin turadi
    ease('scared', state === 'scared', 9);
    ease('crouch', state === 'crouch', 9);
    ease('wave', this.waving > 0, 8);
    ease('phone', this.phone && state === 'none' && v < 2.2 && w.down + w.sit === 0, 4);
    ease('punch', this.punchT < PUNCH_TIME, 20);

    // joyida burilganda ham oyoqlar mayda qadam tashlaydi
    const shuffle = clamp(this.turning * 0.35 - 0.25, 0, 0.5) * (1 - clamp(v, 0, 1));
    const run = smooth((v - 2) / 2.4) * (1 - w.crouch), move = smooth(Math.max(v / 0.6, shuffle * 1.6));
    const amp = clamp(run > 0.5 ? 0.62 + v * 0.06 : 0.55 + v * 0.3, 0.45, 1.06) * (shuffle > 0 && v < 0.5 ? 0.6 : 1) * this.step;
    const stride = (STRIDE.walk + (STRIDE.run - STRIDE.walk) * run) * amp * (1 - 0.25 * w.crouch);
    this.phase = (this.phase + clamp(Math.max(v, shuffle * 1.3) / stride, 0, 2.4) * d) % 1;

    idlePose(out, this.clock, this.gait);
    if (move > 0) { gaitPose(gait, this.phase, run, amp, this.gait); blend(out, gait, move); }
    crouch(out, w.crouch);
    if (w.phone) { // telefon o'ng qo'lda
      const k = w.phone;
      out[C.ArmR] += (24 - out[C.ArmR]) * k; out[C.ElbR] += (92 - out[C.ElbR]) * k; out[C.TwR] += (34 - out[C.TwR]) * k; out[C.HdP] += 20 * k;
    }
    if (w.scared) { // yugurayotganda faqat qo'llar biroz ko'tariladi, turganda to'liq himoyalanadi
      blend(out, COWER, w.scared * (1 - move), 0, C.ArmL);
      blend(out, COWER, w.scared * (1 - 0.75 * move), C.ArmL, C.X);
    }
    if (w.punch) {
      const t = this.punchT / PUNCH_TIME; // tortish -> zarba -> qaytish
      punchPose(extra, this.punchSide, t < 0.18 ? -0.3 * smooth(t / 0.18) : t < 0.4 ? -0.3 + 1.3 * smooth((t - 0.18) / 0.2) : 1 - smooth((t - 0.46) / 0.5));
      blend(out, extra, w.punch * (1 - move), 0, C.ArmL);
      blend(out, extra, w.punch, C.ArmL);
    }
    if (w.wave) {
      const k = w.wave;
      out[C.OutR] += (92 - out[C.OutR]) * k; out[C.ArmR] += (6 - out[C.ArmR]) * k; out[C.TwR] += (-90 - out[C.TwR]) * k;
      out[C.ElbR] += (88 + Math.sin(this.waving * 11) * 24 - out[C.ElbR]) * k;
    }
    if (w.land && !jump) blend(out, LAND, smooth(w.land) * (1 - 0.72 * move) * 0.8);
    if (w.jump) { extra.set(RISE); blend(extra, DROP, smooth((this.air - 0.22) / 0.3)); blend(out, extra, w.jump); }
    if (w.sit) {
      const k = smooth(w.sit), mid = Math.sin(k * Math.PI);
      blend(out, SIT, k);
      // o'rtada qo'l bilan yerga tayanadi, gavda oldinga egiladi
      out[C.ArmR] -= 62 * mid; out[C.OutR] += 14 * mid; out[C.ChP] += 20 * mid; out[C.PelP] += 16 * mid;
    }
    if (w.down) blend(out, LIE, smooth(w.down));
    out[C.HdY] += (this.look * 180) / Math.PI;
    this.look += (lookAt * 0.8 * (1 - w.down) - this.look) * damp(6, d);

    applyPose(this.mesh.skeleton.bones, out, this.phase, run * move * (1 - Math.max(w.jump, w.sit, w.down, w.land * 0.7)), Math.max(w.punch, run * move * 0.75));
    const up = 1 - Math.max(w.sit, w.down);
    this.mesh.rotation.set((this.lean * up * Math.PI) / 180, 0, (-this.bank * up * Math.PI) / 180);
  }
}
export type { Pose };
