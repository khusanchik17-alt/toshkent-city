// Umumiy yordamchilar: tasodifiy sonlar, burchak, to'siqlar to'ri

/** O'qlarga parallel to'siq. top — tepasi (m), wall — kamera ham o'tmaydigan bino devori. */
export interface Collider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
  wall: boolean;
}

export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
/** Kadr tezligiga bog'liq bo'lmagan silliqlash koeffitsiyenti. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
export const angleDiff = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const lerpAngle = (a: number, b: number, t: number): number => a + angleDiff(a, b) * t;

/** Takrorlanadigan (deterministik) tasodifiy sonlar generatori. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** To'siqlarni kataklarga bo'lib saqlaydi: katta shaharda ham faqat yaqin atrof tekshiriladi. */
export class ColliderGrid {
  private readonly cells = new Map<number, Collider[]>();
  private static readonly SIZE = 16;

  constructor(all: Collider[]) {
    for (const c of all) {
      this.each(c.minX, c.maxX, c.minZ, c.maxZ, (k) => {
        const l = this.cells.get(k);
        if (l) l.push(c);
        else this.cells.set(k, [c]);
      });
    }
  }

  private each(x0: number, x1: number, z0: number, z1: number, f: (key: number) => void): void {
    const S = ColliderGrid.SIZE;
    for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++)
      for (let j = Math.floor(z0 / S); j <= Math.floor(z1 / S); j++) f(i * 4096 + j);
  }

  near(x: number, z: number, r: number): Collider[] {
    const out = new Set<Collider>();
    this.each(x - r, x + r, z - r, z + r, (k) => {
      for (const c of this.cells.get(k) ?? []) if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) out.add(c);
    });
    return [...out];
  }

  /** (x,y,z) nuqta bino ichidami — kamera uchun. */
  inWall(x: number, y: number, z: number, pad: number): boolean {
    const S = ColliderGrid.SIZE;
    const l = this.cells.get(Math.floor(x / S) * 4096 + Math.floor(z / S));
    return !!l && l.some((c) => c.wall && y < c.top && x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad);
  }
}

export interface Push { x: number; z: number; hit: boolean; nx: number; nz: number }

/** r radiusli doirani to'siqlardan itarib chiqaradi; nx, nz — itarish yo'nalishi. */
export function resolveCircle(x: number, z: number, r: number, list: Collider[]): Push {
  const sx = x, sz = z;
  let hit = false;
  for (const c of list) {
    const dx = x - clamp(x, c.minX, c.maxX);
    const dz = z - clamp(z, c.minZ, c.maxZ);
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    hit = true;
    if (d2 > 1e-9) {
      const k = (r - Math.sqrt(d2)) / Math.sqrt(d2);
      x += dx * k;
      z += dz * k;
      continue;
    }
    // markaz quti ichida — eng yaqin tomondan chiqariladi
    const sides = [x - c.minX, c.maxX - x, z - c.minZ, c.maxZ - z];
    const m = Math.min(...sides);
    if (m === sides[0]) x = c.minX - r;
    else if (m === sides[1]) x = c.maxX + r;
    else if (m === sides[2]) z = c.minZ - r;
    else z = c.maxZ + r;
  }
  const l = Math.hypot(x - sx, z - sz);
  return { x, z, hit, nx: l ? (x - sx) / l : 0, nz: l ? (z - sz) / l : 0 };
}
