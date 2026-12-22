// Ein Pfad (Piste) als dicht abgetastete Catmull-Rom-Kurve in der xz-Ebene.
// Seitliche Richtung n = (tz, -tx). Positive Querabweichung "lateral" liegt auf n.

const STEP = 1; // Meter zwischen den Abtastpunkten

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export class Path {
  constructor(def, controlPoints) {
    this.id = def.id;
    this.name = def.name;
    this.def = def;
    this.margin = def.margin ?? 12;
    this.build(controlPoints);
  }

  build(pts) {
    // grob abtasten, danach gleichmäßig in STEP-Abständen neu verteilen
    const raw = [];
    const ext = [pts[0], ...pts, pts[pts.length - 1]];
    for (let i = 1; i < ext.length - 2; i++) {
      const [a, b, c, d] = [ext[i - 1], ext[i], ext[i + 1], ext[i + 2]];
      const segLen = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const n = Math.max(4, Math.ceil(segLen / 0.5));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        raw.push([
          catmull(a[0], b[0], c[0], d[0], t),
          catmull(a[1], b[1], c[1], d[1], t),
          catmull(a[2], b[2], c[2], d[2], t),
        ]);
      }
    }
    raw.push(pts[pts.length - 1].slice());

    const cum = [0];
    for (let i = 1; i < raw.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    }
    const total = cum[cum.length - 1];
    const count = Math.floor(total / STEP) + 1;
    this.length = (count - 1) * STEP;
    this.count = count;
    this.x = new Float32Array(count);
    this.z = new Float32Array(count);
    this.w = new Float32Array(count);
    this.y = new Float32Array(count); // Höhe der Mittellinie (später gesetzt)
    this.tx = new Float32Array(count);
    this.tz = new Float32Array(count);
    this.bank = new Float32Array(count); // Quergefälle (dy pro Meter lateral)
    let j = 0;
    for (let i = 0; i < count; i++) {
      const s = i * STEP;
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const f = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
      this.x[i] = raw[j][0] + (raw[j + 1][0] - raw[j][0]) * f;
      this.z[i] = raw[j][1] + (raw[j + 1][1] - raw[j][1]) * f;
      this.w[i] = raw[j][2] + (raw[j + 1][2] - raw[j][2]) * f;
    }
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - 2), b = Math.min(count - 1, i + 2);
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }
    // Kurvenüberhöhung aus der Krümmung
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - 8), b = Math.min(count - 1, i + 8);
      const cross = this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b];
      const curv = cross / Math.max(1, (b - a) * STEP);
      // Innenseite tiefer: n zeigt nach (tz,-tx)
      this.bank[i] = Math.max(-0.1, Math.min(0.1, curv * 6));
    }
    // Spatial grid für nearest()
    this.cellSize = 24;
    this.grid = new Map();
    for (let i = 0; i < count; i++) {
      const key = this.key(Math.floor(this.x[i] / this.cellSize), Math.floor(this.z[i] / this.cellSize));
      let arr = this.grid.get(key);
      if (!arr) this.grid.set(key, (arr = []));
      arr.push(i);
    }
  }

  key(cx, cz) {
    return cx * 73856093 + cz * 19349663;
  }

  index(s) {
    return Math.max(0, Math.min(this.count - 1, s / STEP));
  }

  // Interpolierter Punkt bei Bogenlänge s
  at(s, out = {}) {
    const f = this.index(s);
    const i = Math.min(this.count - 2, Math.floor(f));
    const t = f - i;
    const L = (arr) => arr[i] + (arr[i + 1] - arr[i]) * t;
    out.x = L(this.x);
    out.z = L(this.z);
    out.y = L(this.y);
    out.w = L(this.w);
    out.bank = L(this.bank);
    const tx = L(this.tx), tz = L(this.tz);
    const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l;
    out.tz = tz / l;
    out.s = s;
    return out;
  }

  // Nächster Punkt auf dem Pfad. Gibt null zurück, wenn weiter als maxDist entfernt.
  nearest(px, pz, maxDist = 80, out = {}) {
    const cs = this.cellSize;
    const r = Math.ceil(maxDist / cs);
    const cx = Math.floor(px / cs), cz = Math.floor(pz / cs);
    let best = -1, bestD = maxDist * maxDist;
    for (let gx = cx - r; gx <= cx + r; gx++) {
      for (let gz = cz - r; gz <= cz + r; gz++) {
        const arr = this.grid.get(this.key(gx, gz));
        if (!arr) continue;
        for (const i of arr) {
          const dx = this.x[i] - px, dz = this.z[i] - pz;
          const d = dx * dx + dz * dz;
          if (d < bestD) { bestD = d; best = i; }
        }
      }
    }
    if (best < 0) return null;
    // auf das angrenzende Segment projizieren
    let s = best * STEP;
    const tx = this.tx[best], tz = this.tz[best];
    const along = (px - this.x[best]) * tx + (pz - this.z[best]) * tz;
    s = Math.max(0, Math.min(this.length, s + along));
    this.at(s, out);
    const lat = (px - out.x) * out.tz - (pz - out.z) * out.tx;
    out.lateral = lat;
    out.dist = Math.abs(lat);
    return out;
  }
}
