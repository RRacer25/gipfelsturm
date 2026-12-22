// Trick-Erkennung und Punktewertung. Unabhängig von Three.js, damit es sich leicht testen lässt.

const DEG = Math.PI / 180;
const SPIN_POINTS = { 180: 150, 360: 400, 540: 650, 720: 1000, 900: 1400, 1080: 1900, 1260: 2500, 1440: 3200 };

export function countFlips(pitch) {
  const a = Math.abs(pitch);
  // ab 310° zählt eine volle Rotation
  return Math.floor((a + 50 * DEG) / (360 * DEG));
}

export function spinDegrees(spin) {
  const a = Math.abs(spin) / DEG;
  const n = Math.round(a / 180);
  if (n === 0) return 0;
  return Math.abs(a - n * 180) <= 55 ? n * 180 : (n - 1) * 180;
}

export function trickName(pitch, spin) {
  const flips = countFlips(pitch);
  const deg = spinDegrees(spin);
  const parts = [];
  if (flips > 0) {
    const pre = flips === 1 ? '' : flips === 2 ? 'Doppel-' : flips === 3 ? 'Dreifach-' : `${flips}x `;
    parts.push(pre + (pitch < 0 ? 'Backflip' : 'Frontflip'));
  }
  if (deg >= 180) parts.push(String(deg));
  return { name: parts.join(' '), flips, deg };
}

export function trickPoints({ flips, deg }) {
  let p = 0;
  if (flips > 0) p += 600 * flips * (1 + 0.5 * (flips - 1));
  if (deg >= 180) p += SPIN_POINTS[deg] ?? 3200 + (deg - 1440) * 5;
  if (flips > 0 && deg >= 180) p *= 1.5;
  return Math.round(p);
}

export class TrickTracker {
  constructor() {
    this.score = 0;
    this.combo = 0; // Anzahl sauber gelandeter Sprünge in Folge
    this.lastLandTime = -99;
    this.reset();
  }

  reset() {
    this.inAir = false;
    this.airTime = 0;
    this.maxHeight = 0;
    this.takeoff = null;
    this.pitch = 0;
    this.spin = 0;
  }

  resetRun() {
    this.score = 0;
    this.grindTime = 0;
    this.combo = 0;
    this.lastLandTime = -99;
    this.reset();
  }

  takeoffAt(x, y, z) {
    this.reset();
    this.inAir = true;
    this.takeoff = { x, y, z };
  }

  update(dt, heightAboveGround, pitch, spin) {
    if (!this.inAir) return;
    this.airTime += dt;
    this.maxHeight = Math.max(this.maxHeight, heightAboveGround);
    this.pitch = pitch;
    this.spin = spin;
  }

  // aktueller Trick-Text während des Sprungs
  current() {
    if (!this.inAir) return null;
    const t = trickName(this.pitch, this.spin);
    const pts = trickPoints(t) + this.airPoints();
    const hasTrick = t.flips > 0 || t.deg >= 180;
    return { name: t.name, points: Math.round(pts * (hasTrick ? this.multiplier(this.combo + 1) : 1)) };
  }

  airPoints() {
    if (this.airTime < 0.5) return 0;
    return Math.round(this.airTime * 60 + this.maxHeight * 25 + this.distance * 3);
  }

  get distance() {
    return this.lastDistance || 0;
  }

  setDistance(d) {
    this.lastDistance = d;
  }

  multiplier(c = this.combo) {
    return [1, 1, 1.25, 1.5, 2, 2.5, 3][Math.min(6, c)];
  }

  // quality: 'perfect' | 'clean' | 'sketchy' | 'crash'; now: Spielzeit in Sekunden
  land(quality, now, opts = {}) {
    if (!this.inAir) return null;
    const t = trickName(this.pitch, this.spin);
    const airTime = this.airTime;
    this.inAir = false;
    const small = airTime < 0.45 && !t.name;
    if (quality === 'crash') {
      this.combo = 0;
      return small ? null : { failed: true, name: t.name, airTime };
    }
    if (small) return null;
    const hasTrick = t.flips > 0 || t.deg >= 180;
    const base = trickPoints(t) + this.airPoints();
    if (base <= 0) return null;
    if (hasTrick && now - this.lastLandTime < 6) this.combo++;
    else if (hasTrick) this.combo = 1;
    const mult = hasTrick ? this.multiplier() : 1;
    let qf = quality === 'perfect' ? 1.25 : quality === 'sketchy' ? 0.6 : 1;
    if (opts.switch) qf *= 1.1;
    const points = Math.round(base * qf * mult);
    this.score += points;
    if (hasTrick) this.lastLandTime = now;
    const labels = [];
    if (this.maxHeight > 5) labels.push('Big Air');
    if (opts.switch) labels.push('Switch');
    return {
      name: t.name || (this.maxHeight > 5 ? 'Big Air' : 'Air'),
      points,
      quality,
      mult,
      airTime,
      height: this.maxHeight,
      labels,
    };
  }

  // Rail-Grind: Punkte nach Zeit und Länge, zählt für die Kombo
  grind(time, length, now, style = '') {
    if (time < 0.25) return null;
    if (now - this.lastLandTime < 6) this.combo++;
    else this.combo = 1;
    const mult = this.multiplier();
    const points = Math.round((time * 450 + length * 12) * mult);
    this.score += points;
    this.lastLandTime = now;
    this.grindTime = (this.grindTime || 0) + time;
    return { name: style ? `${style}${length > 14 ? ' (lang)' : ''}` : length > 14 ? 'Langer Rail-Grind' : 'Rail-Grind', points, mult, time, labels: [] };
  }

  // Kombo verfällt nach einiger Zeit ohne Trick
  tick(now) {
    if (this.combo > 0 && now - this.lastLandTime > 6) this.combo = 0;
  }
}
