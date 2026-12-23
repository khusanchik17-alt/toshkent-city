// Mini-xarita (kameraga qarab aylanadi) va spidometr
import type { City } from './glbcity';
import type { World } from './sim';

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas ishlamayapti');
  return g;
}

export class Minimap {
  private readonly g: CanvasRenderingContext2D;
  private readonly base = document.createElement('canvas');
  private readonly scale: number; // asos rasmda 1 metr necha piksel
  private readonly ox: number;
  private readonly oz: number;
  private zoom = 1;
  big = false; // katta xarita ochilgan

  constructor(private readonly canvas: HTMLCanvasElement, city: City) {
    this.g = ctx2d(canvas);
    const { edge, net, colliders, grass, water } = city.data;
    const w = edge[1] - edge[0], h = edge[3] - edge[2];
    this.scale = Math.min(3, 1200 / w);
    this.ox = edge[0];
    this.oz = edge[2];
    this.base.width = w * this.scale;
    this.base.height = h * this.scale;
    const b = ctx2d(this.base);
    const rect = (c: string, x0: number, x1: number, z0: number, z1: number) => {
      b.fillStyle = c;
      b.fillRect((x0 - this.ox) * this.scale, (z0 - this.oz) * this.scale, (x1 - x0) * this.scale, (z1 - z0) * this.scale);
    };
    rect('#565d66', edge[0], edge[1], edge[2], edge[3]);
    for (const g of grass) rect('#3d6b3f', g[0], g[1], g[2], g[3]);
    net.c.forEach((c, i) => {
      rect('#1d2025', c - net.hw[i], c + net.hw[i], edge[2], edge[3]);
      rect('#1d2025', edge[0], edge[1], c - net.hw[i], c + net.hw[i]);
    });
    for (const c of colliders) if (c[5]) rect('#838c98', c[0], c[1], c[2], c[3]);
    if (water) rect('#2b6a86', edge[0], edge[0] + 6, edge[2], edge[3]);
  }

  draw(x: number, z: number, heading: number, yaw: number, inCar: boolean, world: World): void {
    const { g } = this, S = this.canvas.width, R = S / 2;
    this.zoom += ((this.big ? 0.42 : inCar ? 0.62 : 1) - this.zoom) * (this.big ? 0.3 : 0.08);
    const k = (R / 75) * this.zoom; // piksel/metr
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#2c3a2c';
    g.fillRect(0, 0, S, S);
    g.save();
    g.translate(R, R);
    g.rotate(yaw); // kamera qaragan tomon tepada
    g.drawImage(this.base, (this.ox - x) * k, (this.oz - z) * k, (this.base.width / this.scale) * k, (this.base.height / this.scale) * k);
    const reach = (R * 1.45) / k;
    for (const p of world.walkers) {
      if (Math.abs(p.x - x) > reach || Math.abs(p.z - z) > reach) continue;
      g.fillStyle = '#e8edf2';
      g.fillRect((p.x - x) * k - 1.5, (p.z - z) * k - 1.5, 3, 3);
    }
    for (const c of world.cars) {
      if (c.ai === 'player' || Math.abs(c.x - x) > reach || Math.abs(c.z - z) > reach) continue;
      g.save();
      g.translate((c.x - x) * k, (c.z - z) * k);
      g.rotate(-c.h);
      g.fillStyle = c.ai === 'parked' ? '#6fb3ff' : '#ffb27a';
      g.fillRect(-2.5, -4.5, 5, 9);
      g.restore();
    }
    g.save();
    g.rotate(Math.PI - heading);
    g.fillStyle = inCar ? '#7cfc7c' : '#ffe066';
    g.strokeStyle = '#000';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -11);
    g.lineTo(7, 8);
    g.lineTo(0, 4);
    g.lineTo(-7, 8);
    g.closePath();
    g.stroke();
    g.fill();
    g.restore();
    g.restore();
    // shimol belgisi (-z)
    const a = yaw, nr = R - 13;
    g.fillStyle = '#000a';
    g.beginPath();
    g.arc(R + Math.sin(a) * nr, R - Math.cos(a) * nr, 10, 0, 7);
    g.fill();
    g.fillStyle = '#fff';
    g.font = 'bold 13px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', R + Math.sin(a) * nr, R - Math.cos(a) * nr + 1);
  }
}

export class Speedometer {
  private readonly g: CanvasRenderingContext2D;
  private last = -1;
  constructor(private readonly canvas: HTMLCanvasElement) {
    this.g = ctx2d(canvas);
  }
  draw(kmh: number, max: number, reverse: boolean): void {
    const v = Math.round(kmh) + (reverse ? 1000 : 0);
    if (v === this.last) return;
    this.last = v;
    const { g } = this, S = this.canvas.width, R = S / 2, A0 = Math.PI * 0.75, A = Math.PI * 1.5;
    g.clearRect(0, 0, S, S);
    g.lineCap = 'round';
    g.lineWidth = 11;
    const arc = (f: number, c: string) => { g.strokeStyle = c; g.beginPath(); g.arc(R, R, R - 12, A0, A0 + A * f); g.stroke(); };
    arc(1, '#0009');
    const f = Math.min(1, kmh / max);
    if (f > 0.01) arc(f, f > 0.8 ? '#ff5a3c' : '#ffb27a');
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.shadowColor = '#000';
    g.shadowBlur = 6;
    g.font = `bold ${S * 0.32}px "Trebuchet MS", sans-serif`;
    g.fillText(String(Math.round(kmh)), R, R + S * 0.08);
    g.font = `${S * 0.11}px "Trebuchet MS", sans-serif`;
    g.fillText(reverse ? 'R · km/h' : 'km/h', R, R + S * 0.25);
    g.shadowBlur = 0;
  }
}
