// Die Spielwelt: Gelände als Höhenraster, Pisten, Rampen, Hindernisse und Kollisionsabfragen.
// Physik und Darstellung lesen beide aus diesem Raster, damit Fahrer und Grafik übereinstimmen.

import { Noise2D, mulberry32, clamp, lerp, smoothstep } from './noise.js';
import { Path } from './path.js';

const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

export class World {
  constructor(track) {
    this.track = track;
    const b = track.bounds;
    this.minX = b.minX; this.maxX = b.maxX; this.minZ = b.minZ; this.maxZ = b.maxZ;
    this.cell = track.cell || 2;
    this.nx = Math.round((this.maxX - this.minX) / this.cell) + 1;
    this.nz = Math.round((this.maxZ - this.minZ) / this.cell) + 1;
    this.noise = new Noise2D(track.seed);
    this.noise2 = new Noise2D(track.seed * 7 + 3);
    this.paths = [];
    this.pathById = {};
    this.ramps = [];
    this.colliders = new ColliderGrid(10);
    this.checkpoints = [];
    this.rails = [];
    this.coins = [];
    this.bonusGates = [];
    this.dynamic = []; // bewegliche Hindernisse (Pistenraupe, Tiere), werden vom Spiel bewegt
    this.obstacles = [];
  }

  async build(onProgress = () => {}) {
    const t = this.track;
    // 1) Hauptpfad und Talverlauf
    const main = new Path(t.paths[0], t.paths[0].points);
    this.addPath(main);
    this.buildValley(main);
    onProgress(0.05, 'Berg wird geformt');
    await yieldFrame();

    // 2) natürliches Gelände
    await this.bakeNatural((p) => onProgress(0.05 + p * 0.45, 'Berg wird geformt'));

    // 3) Pisten-Profile
    this.computeProfile(main);
    for (const def of t.paths.slice(1)) {
      const parent = this.pathById[def.parent || 'main'];
      const from = parent.nearest(def.from[0], def.from[1], 200);
      const to = parent.nearest(def.to[0], def.to[1], 200);
      const pts = [[from.x, from.z, def.points[0][2]], ...def.points, [to.x, to.z, def.points[def.points.length - 1][2]]];
      const p = new Path(def, pts);
      p.parent = parent;
      p.fromS = from.s;
      p.toS = to.s;
      p.fromY = from.y;
      p.toY = to.y;
      this.addPath(p);
      this.computeProfile(p);
    }
    main.fromS = 0; main.toS = main.length;
    onProgress(0.55, 'Pisten werden präpariert');
    await yieldFrame();

    // 4) Pisten ins Gelände schneiden
    await this.carvePaths((p) => onProgress(0.55 + p * 0.3, 'Pisten werden präpariert'));

    // 5) Rampen, Hindernisse, Tore
    this.setupRamps();
    this.setupGates();
    this.setupRails();
    this.setupTunnels();
    this.setupBonusGates();
    this.setupHazards();
    this.setupCoins();
    onProgress(0.88, 'Schanzen werden gebaut');
    await yieldFrame();
  }

  addPath(p) {
    this.paths.push(p);
    this.pathById[p.id] = p;
  }

  // Mittellinie des Tals: geglättete x-Lage der Hauptpiste je z
  buildValley(main) {
    const step = 4;
    const n = Math.ceil((this.maxZ - this.minZ) / step) + 1;
    const cx = new Float32Array(n);
    const filled = new Uint8Array(n);
    for (let i = 0; i < main.count; i++) {
      const k = Math.round((main.z[i] - this.minZ) / step);
      if (k >= 0 && k < n) { cx[k] = main.x[i]; filled[k] = 1; }
    }
    let last = -1;
    for (let k = 0; k < n; k++) {
      if (filled[k]) {
        if (last < 0) for (let j = 0; j < k; j++) cx[j] = cx[k];
        else for (let j = last + 1; j < k; j++) cx[j] = lerp(cx[last], cx[k], (j - last) / (k - last));
        last = k;
      }
    }
    for (let j = last + 1; j < n; j++) cx[j] = cx[last];
    // glätten (Fenster ~ 160 m)
    const sm = new Float32Array(n);
    const win = 20;
    for (let k = 0; k < n; k++) {
      let s = 0, c = 0;
      for (let j = Math.max(0, k - win); j <= Math.min(n - 1, k + win); j++) { s += cx[j]; c++; }
      sm[k] = s / c;
    }
    this.valleyStep = step;
    this.valleyX = sm;
    // Grundprofil: integriertes Gefälle
    const base = new Float32Array(n);
    const ter = this.track.terrain;
    base[0] = 0;
    for (let k = 1; k < n; k++) base[k] = base[k - 1] - ter.grade(this.minZ + k * step) * step;
    const k0 = Math.round((0 - this.minZ) / step);
    const off = ter.top - base[k0];
    for (let k = 0; k < n; k++) base[k] += off;
    this.baseY = base;
  }

  valleyAt(arr, z) {
    const f = clamp((z - this.minZ) / this.valleyStep, 0, arr.length - 1.001);
    const i = Math.floor(f);
    return lerp(arr[i], arr[i + 1], f - i);
  }

  async bakeNatural(onProgress) {
    const { nx, nz, cell, minX, minZ } = this;
    const ter = this.track.terrain;
    const N = this.noise, N2 = this.noise2;
    // grobes Raster (8 m) für großräumige Formen
    const cs = 8;
    const cnx = Math.ceil((this.maxX - minX) / cs) + 2;
    const cnz = Math.ceil((this.maxZ - minZ) / cs) + 2;
    const coarse = new Float32Array(cnx * cnz);
    for (let j = 0; j < cnz; j++) {
      const z = minZ + j * cs;
      const vx = this.valleyAt(this.valleyX, z);
      for (let i = 0; i < cnx; i++) {
        const x = minX + i * cs;
        const dx = x - vx;
        const adx = Math.abs(dx);
        const vw = ter.valleyWidth;
        let h = ter.valleyRise * (1 - Math.exp(-((dx / vw) ** 2))) + 0.00025 * dx * dx;
        const rug = smoothstep(60, 320, adx);
        h += N.ridged(x / 520, z / 520, 4) * ter.ridgeAmp * (0.35 + rug);
        h += N2.fbm(x / 230, z / 230, 3) * 16 * (0.5 + rug);
        // seitliche Neigung des Talbodens, damit Hänge nicht symmetrisch wirken
        h += N2.get(z / 700, 3.3) * dx * 0.08;
        coarse[j * cnx + i] = h;
      }
      if ((j & 31) === 0) { onProgress(0.4 * j / cnz); await yieldFrame(); }
    }
    const H = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) {
      const z = minZ + j * cell;
      const base = this.valleyAt(this.baseY, z);
      const fz = (z - minZ) / cs;
      const cj = Math.floor(fz), tz = fz - cj;
      for (let i = 0; i < nx; i++) {
        const x = minX + i * cell;
        const fx = (x - minX) / cs;
        const ci = Math.floor(fx), tx = fx - ci;
        const a = coarse[cj * cnx + ci], b = coarse[cj * cnx + ci + 1];
        const c = coarse[(cj + 1) * cnx + ci], d = coarse[(cj + 1) * cnx + ci + 1];
        let h = lerp(lerp(a, b, tx), lerp(c, d, tx), tz) + base;
        h += N.fbm(x / 48, z / 48, 2) * 2.2;
        h += N2.get(x / 13, z / 13) * 0.35;
        H[j * nx + i] = h;
      }
      if ((j & 63) === 0) { onProgress(0.4 + 0.5 * j / nz); await yieldFrame(); }
    }
    // Geländemodifikationen (Abgründe)
    for (const m of ter.mods || []) {
      if (m.type !== 'drop') continue;
      const i0 = Math.max(0, Math.floor((m.x - m.rx * 1.3 - minX) / cell));
      const i1 = Math.min(nx - 1, Math.ceil((m.x + m.rx * 1.3 - minX) / cell));
      const j0 = Math.max(0, Math.floor((m.z - m.rz * 1.3 - minZ) / cell));
      const j1 = Math.min(nz - 1, Math.ceil((m.z + m.rz * 1.3 - minZ) / cell));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const x = minX + i * cell, z = minZ + j * cell;
          const r = Math.hypot((x - m.x) / m.rx, (z - m.z) / m.rz);
          const jag = N.get(x / 25, z / 25) * 0.12;
          const w = 1 - smoothstep(0.55 + jag, 1.0 + jag, r);
          H[j * nx + i] -= m.depth * w;
        }
      }
    }
    this.height = H;
    onProgress(1);
  }

  // bilinear im Raster
  gridHeight(x, z, arr = this.height) {
    const fx = clamp((x - this.minX) / this.cell, 0, this.nx - 1.0001);
    const fz = clamp((z - this.minZ) / this.cell, 0, this.nz - 1.0001);
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = fx - i, tz = fz - j;
    const nx = this.nx;
    const k = j * nx + i;
    const a = arr[k], b = arr[k + 1], c = arr[k + nx], d = arr[k + nx + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }

  findS(path, near) {
    return path.nearest(near[0], near[1], 400).s;
  }

  computeProfile(p) {
    const n = p.count;
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) raw[i] = this.gridHeight(p.x[i], p.z[i]);
    // zweifacher gleitender Mittelwert (~50 m)
    let y = boxBlur(boxBlur(raw, 25), 25);
    if (p.parent) {
      // Abzweig: gleichmäßiges Gefälle zwischen den Anschlusspunkten, Gelände nur abgeschwächt
      const y0 = y[0], y1 = y[n - 1];
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1);
        const dev = y[i] - lerp(y0, y1, f);
        y[i] = lerp(p.fromY, p.toY, f) + dev * Math.pow(Math.sin(Math.PI * f), 0.35);
      }
    }
    // immer bergab, Mindestgefälle
    const minGrade = p.parent ? 0.05 : 0.065;
    for (let i = 1; i < n; i++) y[i] = Math.min(y[i], y[i - 1] - minGrade);
    if (p.parent) {
      // Endpunkt wieder exakt auf den Elternpfad bringen
      const err = p.toY - y[n - 1];
      for (let i = 0; i < n; i++) y[i] += err * (i / (n - 1));
    }
    // Profilelemente
    for (const m of p.def.profile || []) {
      const s0 = this.findS(p, m.near) + (m.offset || 0);
      if (m.type === 'step') {
        const recover = m.drop / 0.075;
        for (let i = 0; i < n; i++) {
          const s = i;
          if (s < s0) continue;
          const down = smoothstep(0, 1, (s - s0) / m.length);
          const back = 1 - smoothstep(0, 1, (s - s0 - m.length) / recover);
          y[i] -= m.drop * down * back;
        }
      } else if (m.type === 'bank') {
        // Steilkurve: Außenseite deutlich höher (Richtung aus der Kurvenkrümmung)
        let sum = 0;
        for (let i = Math.max(0, Math.floor(s0)); i < Math.min(n, s0 + m.length); i++) sum += p.bank[i];
        const sg = m.dir || Math.sign(sum) || 1;
        for (let i = 0; i < n; i++) {
          const s = i - s0;
          if (s < 0 || s > m.length) continue;
          const fade = smoothstep(0, 15, s) * smoothstep(0, 15, m.length - s);
          p.bank[i] = lerp(p.bank[i], sg * m.bank, fade);
        }
      } else if (m.type === 'pipe') {
        // Halfpipe: Wände werden beim Einschneiden der Piste gebaut
        (p.pipes ||= []).push({ s0, s1: s0 + m.length, r: m.radius || 5, h: m.height || 3.4 });
      } else if (m.type === 'rollers') {
        for (let i = 0; i < n; i++) {
          const s = i - s0;
          if (s < 0 || s > m.length) continue;
          const fade = smoothstep(0, m.wave, s) * smoothstep(0, m.wave, m.length - s);
          const v = Math.sin((Math.PI * s) / m.wave);
          y[i] += m.amp * v * v * fade;
        }
      }
    }
    // Abzweige: an beiden Enden weich an die Höhe der Elternpiste angleichen (keine Stufen an den Anschlüssen)
    if (p.parent) {
      const blend = 90;
      for (let i = 0; i < n; i++) {
        const d = Math.min(i, n - 1 - i);
        const r = p.parent.nearest(p.x[i], p.z[i], 200);
        if (!r) continue;
        // nah an den Enden oder dicht neben der Elternpiste: deren Höhe übernehmen
        const kEnd = d > blend ? 0 : 1 - smoothstep(0, blend, d);
        const kNear = 1 - smoothstep(r.w / 2 + 8, r.w / 2 + 45, r.dist);
        const k = Math.max(kEnd, kNear);
        if (k > 0) y[i] = lerp(y[i], r.y, k);
      }
    }
    p.y.set(y);
  }

  async carvePaths(onProgress) {
    const { nx, nz, cell, minX, minZ } = this;
    const total = nx * nz;
    const edge = new Float32Array(total).fill(1e9); // Abstand zum Pistenrand (negativ = auf der Piste)
    const trackY = new Float32Array(total);
    const lat = new Float32Array(total);
    const marg = new Float32Array(total);
    const offp = new Uint8Array(total); // 1 = unpräparierter Weg
    let done = 0;
    const totalSamples = this.paths.reduce((a, p) => a + p.count, 0);
    for (const p of this.paths) {
      // tiefe Einschnitte bekommen flachere, breitere Böschungen
      const depth = new Float32Array(p.count);
      for (let k = 0; k < p.count; k++) depth[k] = Math.abs(this.gridHeight(p.x[k], p.z[k]) - p.y[k]);
      const depthS = boxBlur(depth, 20);
      const pipeAt = (k) => {
        for (const q of p.pipes || []) {
          if (k < q.s0 - 12 || k > q.s1 + 12) continue;
          return { q, wgt: smoothstep(q.s0 - 12, q.s0, k) * (1 - smoothstep(q.s1, q.s1 + 12, k)) };
        }
        return null;
      };
      for (let k = 0; k < p.count; k++) {
        const pipe = pipeAt(k);
        const margin = Math.min(70, Math.max(p.margin, depthS[k] * 1.5));
        const px = p.x[k], pz = p.z[k], py = p.y[k];
        const half = p.w[k] / 2;
        const R = half + margin + 1;
        const tx = p.tx[k], tz = p.tz[k];
        const bank = p.bank[k];
        // Gefälle entlang des Pfads: Zellen zwischen zwei Abtastpunkten bekommen die passende Zwischenhöhe (sonst Treppen)
        const dyds = (p.y[Math.min(p.count - 1, k + 1)] - p.y[Math.max(0, k - 1)]) / (k > 0 && k < p.count - 1 ? 2 : 1);
        const i0 = Math.max(0, Math.floor((px - R - minX) / cell));
        const i1 = Math.min(nx - 1, Math.ceil((px + R - minX) / cell));
        const j0 = Math.max(0, Math.floor((pz - R - minZ) / cell));
        const j1 = Math.min(nz - 1, Math.ceil((pz + R - minZ) / cell));
        for (let j = j0; j <= j1; j++) {
          const z = minZ + j * cell;
          for (let i = i0; i <= i1; i++) {
            const x = minX + i * cell;
            const dx = x - px, dz = z - pz;
            const along = dx * tx + dz * tz;
            if (along > 1.6 || along < -1.6) continue; // nur Querschnitt dieses Abtastpunkts
            const l = dx * tz - dz * tx;
            const e = Math.abs(l) - half;
            if (e > margin) continue;
            const idx = j * nx + i;
            if (e < edge[idx]) {
              edge[idx] = e;
              const lc = clamp(l, -half, half);
              trackY[idx] = py + dyds * along + bank * lc; // Querneigung nur auf der Fahrfläche
              if (pipe) {
                // Halfpipe-Wand: Viertelkreis bis zur Höhe h, oben flaches Deck
                const { r: pr, h: ph } = pipe.q;
                const d = Math.sqrt(pr * pr - (pr - ph) * (pr - ph));
                const xw = Math.abs(l) - (half - d);
                const wall = xw <= 0 ? 0 : xw < d ? pr - Math.sqrt(pr * pr - xw * xw) : ph;
                trackY[idx] += wall * pipe.wgt;
              }
              lat[idx] = l;
              marg[idx] = margin;
              offp[idx] = p.def.offpiste ? 1 : 0;
            }
          }
        }
      }
      done += p.count;
      onProgress(0.7 * done / totalSamples);
      await yieldFrame();
    }
    // Lücken auffüllen (Zellen, die kein Querschnitt traf, aber nah sind) über Nachbarn
    const H = this.height;
    const piste = new Uint8Array(total);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        const e = edge[idx];
        if (e >= 1e8) continue;
        const m = marg[idx];
        const w = 1 - smoothstep(0, m, e);
        H[idx] = lerp(H[idx], trackY[idx], w);
        piste[idx] = Math.round(255 * (1 - smoothstep(-1.5, 1.5, e)) * (offp[idx] ? 0.15 : 1));
      }
      if ((j & 127) === 0) { onProgress(0.7 + 0.3 * j / nz); await yieldFrame(); }
    }
    this.edge = edge;
    this.lat = lat;
    this.piste = piste;
  }

  // Liefert Infos zur nächsten Piste: Pfad, s, Querabstand, Fortschritt auf der Hauptpiste
  locate(x, z, prefer = null) {
    let best = null, bestE = Infinity;
    for (const p of this.paths) {
      const r = p.nearest(x, z, 120, {});
      if (!r) continue;
      let e = r.dist - r.w / 2;
      if (p === prefer) e -= 3; // Hysterese
      if (e < bestE) { bestE = e; best = { path: p, ...r, edge: r.dist - r.w / 2 }; }
    }
    if (best) best.progress = this.mainProgress(best.path, best.s);
    return best;
  }

  mainProgress(p, s) {
    if (!p.parent) return s;
    return lerp(p.fromS, p.toS, s / p.length);
  }

  setupRamps() {
    for (const r of this.track.ramps || []) {
      const p = this.pathById[r.path];
      const s = this.findS(p, r.near);
      const a = p.at(s, {});
      const nxv = a.tz, nzv = -a.tx;
      const lip = (r.lip * Math.PI) / 180;
      const R = r.length / Math.sin(lip);
      // facing: Seitenrampe (Quarterpipe/Wallride) steigt quer zur Piste an, 'out' = nach außen
      let tx = a.tx, tz = a.tz, sx = nxv, sz = nzv;
      if (r.facing) {
        const sg = r.facing === 'left' ? -1 : r.facing === 'right' ? 1 : Math.sign(r.lateral || 1);
        tx = nxv * sg; tz = nzv * sg; sx = a.tx; sz = a.tz;
      }
      const height = R - Math.sqrt(R * R - r.length * r.length);
      const deck = r.deck || 0; // Tisch/Plattform: flaches Deck nach dem Absprung
      const down = deck ? height / 0.42 : 0; // danach Landehang
      const ramp = {
        ...r,
        s,
        ox: a.x + nxv * (r.lateral || 0),
        oz: a.z + nzv * (r.lateral || 0),
        tx, tz, nx: sx, nz: sz,
        R,
        height,
        deck, down,
        total: r.length + deck + down,
        taper: r.taper || (r.facing ? 3 : 0),
        lipRad: lip,
      };
      ramp.cx = ramp.ox + ramp.tx * ramp.total / 2;
      ramp.cz = ramp.oz + ramp.tz * ramp.total / 2;
      ramp.bound = Math.hypot(ramp.total / 2, r.width / 2) + 0.5;
      this.ramps.push(ramp);
    }
    // Hindernisse im Streckenbereich (von Hand gesetzt)
    this.obstacles = [];
    for (const o of this.track.obstacles || []) {
      const p = this.pathById[o.path];
      const a = p.at(this.findS(p, o.near), {});
      const x = a.x + a.tz * o.lateral, z = a.z - a.tx * o.lateral;
      this.obstacles.push({ x, z, kind: 'rock', scale: o.r, path: p, s: this.findS(p, o.near), lateral: o.lateral });
    }
  }

  // Verstreute Hindernisse (Felsen, einzelne Bäume) auf den Pisten.
  // Sprungbereiche, Tore, Start und Ziel bleiben frei; es bleibt immer eine Lücke zum Durchfahren.
  setupHazards() {
    const cfg = this.track.hazards;
    if (cfg) {
      const rnd = mulberry32(this.track.seed + 909);
      for (const p of this.paths) {
        const pc = cfg.paths?.[p.id];
        if (!pc) continue;
        const free = [];
        const block = (a, b) => free.push([a, b]);
        if (!p.parent) {
          block(-1e9, this.start.s + 70);
          block(this.finish.s - 45, 1e9);
        } else {
          block(-1e9, 25);
          block(p.length - 25, 1e9);
        }
        for (const r of this.ramps) if (r.path === p.id) block(r.s - 45, r.s + r.length + 40);
        for (const m of p.def.profile || []) {
          if (m.type !== 'step') continue;
          const s0 = this.findS(p, m.near) + (m.offset || 0);
          block(s0 - 5, s0 + m.length + 25);
        }
        for (const c of this.checkpoints) if (c.path === p) block(c.s - 16, c.s + 12);
        for (const r of this.rails) if (r.path === p) block(r.s0 - 25, r.s1 + 15);
        for (const g of this.bonusGates) if (g.path === p) block(g.s - 14, g.s + 20);
        for (const l of this.track.live || []) {
          if (l.path !== p.id) continue;
          const s0 = this.findS(p, l.near);
          block(s0 - (l.length || 20) / 2 - 10, s0 + (l.length || 20) / 2 + 10);
        }
        for (const z of pc.clear || []) {
          const s0 = this.findS(p, z.near);
          block(s0 - (z.before ?? 30), s0 + (z.after ?? 30));
        }
        // Anschlussstellen der Abzweige auf der Hauptpiste
        for (const b of this.paths) {
          if (b.parent !== p) continue;
          block(b.fromS - 20, b.fromS + 25);
          block(b.toS - 25, b.toS + 40);
        }
        const isFree = (s) => !free.some(([a, b]) => s > a && s < b);
        const [gMin, gMax] = pc.gap || [16, 30];
        // Fahrbarkeits-Prüfung: Menge erreichbarer Querpositionen talwärts mitführen.
        // Pro Meter kann man höchstens ~0,22 m seitlich versetzen; jedes Hindernis braucht Abstand.
        const DL = 0.5, HW = 40, M = (2 * HW) / DL + 1;
        const own = this.obstacles.filter((o) => o.path === p);
        let reach = new Uint8Array(M);
        let sp = 0;
        {
          const a = p.at(0, {});
          for (let j = 0; j < M; j++) reach[j] = Math.abs(-HW + j * DL) < a.w / 2 - 1 ? 1 : 0;
        }
        const sweep = (st, from, to, list) => {
          let r = st;
          for (let x = from + 1; x <= to; x++) {
            const a = p.at(Math.min(x, p.length), {});
            const lim = a.w / 2 - 1;
            const shift = Math.max(1, Math.round(0.22 / DL));
            const nr = new Uint8Array(M);
            for (let j = 0; j < M; j++) {
              if (!r[j]) continue;
              for (let k = Math.max(0, j - shift); k <= Math.min(M - 1, j + shift); k++) nr[k] = 1;
            }
            for (let j = 0; j < M; j++) {
              if (!nr[j]) continue;
              const l = -HW + j * DL;
              if (Math.abs(l) > lim) { nr[j] = 0; continue; }
              for (const o of list) {
                if (Math.abs(o.s - x) > 2.5) continue;
                const need = (o.kind === 'tree' ? 0.6 : o.scale * 0.85) + 1.35;
                if (Math.abs(o.lateral - l) < need) { nr[j] = 0; break; }
              }
            }
            // zu schmale Lücken (unter 2 m) zählen nicht als Durchfahrt
            for (let j = 0; j < M; ) {
              if (!nr[j]) { j++; continue; }
              let k = j;
              while (k < M && nr[k]) k++;
              if (k - j < 4) for (let q = j; q < k; q++) nr[q] = 0;
              j = k;
            }
            r = nr;
          }
          return r;
        };
        const passable = (r) => {
          let run = 0, best = 0;
          for (let j = 0; j < M; j++) { run = r[j] ? run + 1 : 0; best = Math.max(best, run); }
          return best >= 3;
        };
        for (let s = 0; s < p.length; s += lerp(gMin, gMax, rnd())) {
          if (!isFree(s)) continue;
          const a = p.at(s, {});
          const half = a.w / 2 - 1.2;
          if (half < 3) continue;
          // enge Kurven freihalten: Krümmung über ±8 m
          const ta = p.at(Math.max(0, s - 8), {}), tb = p.at(Math.min(p.length, s + 8), {});
          const curv = Math.abs(Math.atan2(ta.tx * tb.tz - ta.tz * tb.tx, ta.tx * tb.tx + ta.tz * tb.tz)) / 16;
          if (curv > (pc.maxCurv ?? 0.011)) continue;
          const minGap = pc.minGap ?? 6;
          // 1–3 Hindernisse pro Reihe, mit mindestens einer freien Gasse; auf schmalen Stücken nur eins
          let n = rnd() < (pc.pair ?? 0.3) ? (rnd() < (pc.triple ?? 0.25) ? 3 : 2) : 1;
          if (a.w < 18 && !p.parent) n = 1;
          const lats = [];
          for (let t = 0; t < 12 && lats.length < n; t++) {
            const l = (rnd() * 2 - 1) * half;
            if (lats.every((o) => Math.abs(o - l) > 3.2)) lats.push(l);
          }
          lats.sort((x, y) => x - y);
          const edges = [-a.w / 2, ...lats, a.w / 2];
          let widest = 0;
          for (let i = 1; i < edges.length; i++) widest = Math.max(widest, edges[i] - edges[i - 1] - 2.4);
          if (widest < minGap) lats.pop();
          const row = [];
          for (const lat of lats) {
            const ds = (rnd() - 0.5) * 4;
            const b = p.at(s + ds, {});
            rnd(); const tree = false; // keine Bäume mitten auf präparierten Pisten
            row.push({
              x: b.x + b.tz * lat, z: b.z - b.tx * lat,
              kind: tree ? 'tree' : 'rock',
              scale: tree ? 0.75 + rnd() * 0.55 : 0.8 + rnd() * 0.8,
              path: p, s: s + ds, lateral: lat,
            });
          }
          // Reihe nur übernehmen, wenn danach noch eine erreichbare Gasse bleibt (sonst Hindernisse einzeln weglassen)
          const to = Math.floor(s + 5);
          while (row.length) {
            const test = sweep(reach, sp, to, [...own, ...row]);
            if (passable(test)) { reach = test; sp = to; break; }
            row.pop();
          }
          if (!row.length) { reach = sweep(reach, sp, to, own); sp = to; }
          for (const o of row) { this.obstacles.push(o); own.push(o); }
        }
      }
    }
    this.addObstacleColliders();
  }

  // Rails zum Grinden: gerade Stangen entlang der Piste
  setupRails() {
    for (const r of this.track.rails || []) {
      if (r.curve || r.arc || r.drop) { this.addRailChain(r); continue; }
      const p = this.pathById[r.path];
      const s0 = this.findS(p, r.near);
      const a = p.at(s0, {}), b = p.at(s0 + r.length, {});
      const lat = r.lateral || 0;
      const x0 = a.x + a.tz * lat, z0 = a.z - a.tx * lat;
      const x1 = b.x + b.tz * lat, z1 = b.z - b.tx * lat;
      const h = r.height ?? 0.55;
      const y0 = this.surface(x0, z0) + h, y1 = this.surface(x1, z1) + h;
      const len = Math.hypot(x1 - x0, z1 - z0);
      this.rails.push({
        ...r, path: p, s0, s1: s0 + r.length, x0, z0, x1, z1, y0, y1, h, len,
        dx: (x1 - x0) / len, dz: (z1 - z0) / len,
        cx: (x0 + x1) / 2, cz: (z0 + z1) / 2,
        style: r.style || 'rail',
      });
    }
  }

  // Punkt auf dem Rail (t von 0 bis 1)
  // Gebogenes Rail (curve: seitlicher Versatz am Ende), Regenbogen (arc: Höhe in der Mitte), Down-Rail (drop: Start höher).
  // Wird aus kurzen, verketteten geraden Stücken gebaut; der Grind läuft nahtlos weiter.
  addRailChain(r) {
    const p = this.pathById[r.path];
    const s0 = this.findS(p, r.near);
    const n = r.segments || 8;
    const h = r.height ?? 0.55;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const a = p.at(s0 + r.length * f, {});
      const lat = (r.lateral || 0) + (r.curve || 0) * (1 - Math.cos((f * Math.PI) / 2));
      const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
      const y = this.surface(x, z) + h + (r.arc || 0) * Math.sin(Math.PI * f) + (r.drop || 0) * (1 - f);
      pts.push([x, y, z]);
    }
    let prev = null;
    for (let i = 0; i < n; i++) {
      const [x0, y0, z0] = pts[i], [x1, y1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const seg = {
        ...r, path: p, s0: s0 + (r.length * i) / n, s1: s0 + (r.length * (i + 1)) / n, x0, z0, x1, z1, y0, y1, h, len,
        dx: (x1 - x0) / len, dz: (z1 - z0) / len,
        cx: (x0 + x1) / 2, cz: (z0 + z1) / 2,
        style: r.style || 'rail',
        chained: i > 0,
        prev,
        next: null,
      };
      if (prev) prev.next = seg;
      prev = seg;
      this.rails.push(seg);
    }
  }

  // Schneetunnel: gewölbte Röhre über der Piste; Wände halten den Fahrer drinnen (weich, ohne Sturz)
  setupTunnels() {
    this.tunnels = [];
    for (const t of this.track.tunnels || []) {
      const p = this.pathById[t.path];
      const s0 = this.findS(p, t.near);
      const R = t.radius || 4;
      const pts = [];
      for (let s = s0; s <= s0 + t.length; s += 1.5) {
        const a = p.at(s, {});
        const x = a.x + a.tz * (t.lateral || 0), z = a.z - a.tx * (t.lateral || 0);
        pts.push({ x, z, y: this.surface(x, z), tx: a.tx, tz: a.tz });
        for (const sg of [-1, 1]) {
          this.colliders.add({ x: x + a.tz * sg * (R + 0.4), z: z - a.tx * sg * (R + 0.4), r: 0.5, h: R, type: 'tunnel', soft: true });
        }
      }
      this.tunnels.push({ ...t, s0, R, pts });
    }
  }

  railPoint(r, t, out) {
    out.x = r.x0 + (r.x1 - r.x0) * t;
    out.y = r.y0 + (r.y1 - r.y0) * t;
    out.z = r.z0 + (r.z1 - r.z0) * t;
    return out;
  }

  // Goldene Bonus-Tore an riskanten Stellen
  setupBonusGates() {
    for (const g of this.track.bonusGates || []) {
      const p = this.pathById[g.path];
      const s = this.findS(p, g.near);
      const a = p.at(s, {});
      const lat = g.lateral || 0;
      this.bonusGates.push({
        path: p, s, lateral: lat, width: g.width || 3.6,
        x: a.x + a.tz * lat, z: a.z - a.tx * lat, tx: a.tx, tz: a.tz,
        y: this.surface(a.x + a.tz * lat, a.z - a.tx * lat),
      });
    }
  }

  // Münzen: Reihen auf der Piste (um Hindernisse herum), Bögen über den Schanzen, große Münzen an versteckten Stellen
  setupCoins() {
    const cfg = this.track.coins || {};
    const rnd = mulberry32(this.track.seed + 1717);
    const add = (x, z, y, value = 1, kind = 'coin') => this.coins.push({ x, z, y, value, kind });
    const blocked = (p, s, lat, rad = 2.4) =>
      this.obstacles.some((o) => o.path === p && Math.abs(o.s - s) < rad + 1 && Math.abs(o.lateral - lat) < rad) ||
      this.rails.some((r) => r.path === p && s > r.s0 - 3 && s < r.s1 + 3 && Math.abs((r.lateral || 0) - lat) < 2);
    for (const p of this.paths) {
      const pc = cfg.paths?.[p.id];
      if (!pc) continue;
      const rampZones = this.ramps.filter((r) => r.path === p.id).map((r) => [r.s - 12, r.s + r.length + 30]);
      for (let s = pc.start ?? 40; s < p.length - (pc.end ?? 40); s += lerp(pc.gap[0], pc.gap[1], rnd())) {
        if (rampZones.some(([a, b]) => s > a && s < b)) continue;
        if (!p.parent && (s < this.start.s + 20 || s > this.finish.s - 5)) continue;
        const a0 = p.at(s, {});
        const hw = a0.w / 2 - 1.5;
        const n = pc.count || 6;
        const base = (rnd() * 2 - 1) * hw * 0.6;
        const wave = (rnd() < 0.5 ? -1 : 1) * hw * 0.35;
        for (let i = 0; i < n; i++) {
          const si = s + i * 4;
          const a = p.at(si, {});
          const lat = clamp(base + Math.sin((i / Math.max(1, n - 1)) * Math.PI) * wave, -(a.w / 2 - 1.5), a.w / 2 - 1.5);
          if (blocked(p, si, lat)) continue;
          const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
          add(x, z, this.surface(x, z) + 1.0);
        }
      }
    }
    // Bögen über den Schanzen: typische Flugbahn
    if (cfg.air !== false) {
      for (const r of this.ramps) {
        const v = r.coinSpeed || 17;
        const lipX = r.ox + r.tx * r.length, lipZ = r.oz + r.tz * r.length;
        const lipY = this.surface(lipX - r.tx * 0.05, lipZ - r.tz * 0.05);
        const vh = v * Math.cos(r.lipRad), vy = v * Math.sin(r.lipRad);
        for (let t = 0.3; t <= 1.3; t += 0.2) {
          const x = lipX + r.tx * vh * t, z = lipZ + r.tz * vh * t;
          const y = lipY + vy * t - 4.905 * t * t + 1.0;
          if (y < this.surface(x, z) + 1.4) break;
          add(x, z, y, t > 0.6 && t < 0.8 ? 5 : 1, t > 0.6 && t < 0.8 ? 'big' : 'coin');
        }
      }
    }
    // Münzen auf den Rails
    for (const r of this.rails) {
      for (let t = 0.15; t < 0.95; t += 0.2) {
        const x = r.x0 + (r.x1 - r.x0) * t, z = r.z0 + (r.z1 - r.z0) * t;
        add(x, z, r.y0 + (r.y1 - r.y0) * t + 1.1);
      }
    }
    // große Münzen (10) an versteckten oder riskanten Stellen
    for (const b of cfg.big || []) {
      const p = this.pathById[b.path];
      const a = p.at(this.findS(p, b.near), {});
      const lat = b.lateral || 0;
      const x = a.x + a.tz * lat, z = a.z - a.tx * lat;
      add(x, z, this.surface(x, z) + (b.height ?? 1.3), 10, 'big');
    }
  }

  addObstacleColliders() {
    for (const r of this.rails) {
      for (let d = 0.5; d < r.len; d += 0.8) {
        this.colliders.add({ x: r.x0 + r.dx * d, z: r.z0 + r.dz * d, r: 0.12, h: r.h + 0.05, type: 'rail', rail: r });
      }
    }
    for (const o of this.obstacles) {
      if (o.kind === 'tree') {
        this.colliders.add({ x: o.x, z: o.z, r: 0.35 + 0.25 * o.scale, h: 8 * o.scale, type: 'tree', pisteTree: true, scale: o.scale });
      } else {
        this.colliders.add({ x: o.x, z: o.z, r: o.scale * 0.85, h: o.scale * 0.45, type: 'rock', big: true, scale: o.scale, dome: { s: o.scale, sink: o.scale * 0.3 } });
      }
    }
  }

  rampAdd(ramp, x, z) {
    const dx = x - ramp.ox, dz = z - ramp.oz;
    const u = dx * ramp.tx + dz * ramp.tz;
    if (u < 0 || u > ramp.total) return -1;
    const w = dx * ramp.nx + dz * ramp.nz;
    if (Math.abs(w) > ramp.width / 2) return -1;
    return rampProfile(ramp, u) * rampTaper(ramp, w);
  }

  // Oberflächenhöhe inkl. Rampen
  surface(x, z, info = null) {
    const g = this.gridHeight(x, z);
    let add = 0, ramp = null;
    for (const r of this.ramps) {
      if (Math.abs(x - r.cx) > r.bound || Math.abs(z - r.cz) > r.bound) continue;
      const a = this.rampAdd(r, x, z);
      if (a > add) { add = a; ramp = r; }
    }
    if (info) { info.ramp = ramp; info.ground = g; }
    return g + add;
  }

  // Hangnormale: Gelände aus dem Raster, Rampen analytisch (keine Sprünge an Rampenkanten)
  normal(x, z, out) {
    const e = 0.75;
    let gx = (this.gridHeight(x + e, z) - this.gridHeight(x - e, z)) / (2 * e);
    let gz = (this.gridHeight(x, z + e) - this.gridHeight(x, z - e)) / (2 * e);
    let best = 0, ramp = null, u = 0, wv = 0;
    for (const r of this.ramps) {
      if (Math.abs(x - r.cx) > r.bound || Math.abs(z - r.cz) > r.bound) continue;
      const a = this.rampAdd(r, x, z);
      if (a > best) { best = a; ramp = r; u = (x - r.ox) * r.tx + (z - r.oz) * r.tz; wv = (x - r.ox) * r.nx + (z - r.oz) * r.nz; }
    }
    if (ramp) {
      const tp = rampTaper(ramp, wv);
      const slope = rampSlope(ramp, u) * tp;
      gx += slope * ramp.tx;
      gz += slope * ramp.tz;
      if (ramp.taper) {
        // seitlich ein- und auslaufende Höhe (Wallride, Quarterpipe)
        const e = 0.05, d = (rampTaper(ramp, wv + e) - rampTaper(ramp, wv - e)) / (2 * e) * rampProfile(ramp, u);
        gx += d * ramp.nx;
        gz += d * ramp.nz;
      }
    }
    const l = Math.sqrt(gx * gx + 1 + gz * gz);
    out.x = -gx / l; out.y = 1 / l; out.z = -gz / l;
    return out;
  }

  pisteAt(x, z) {
    const fx = Math.round((x - this.minX) / this.cell);
    const fz = Math.round((z - this.minZ) / this.cell);
    if (fx < 0 || fz < 0 || fx >= this.nx || fz >= this.nz) return 0;
    return this.piste[fz * this.nx + fx] / 255;
  }

  // Untergrund: präparierte Piste, vereiste Stellen auf der Piste, unebener Schnee abseits, sonst Tiefschnee
  surfaceAt(x, z, out = {}) {
    const p = this.pisteAt(x, z);
    out.piste = p;
    out.ice = iceAt(this, x, z) * p;
    out.rough = (1 - p) * smoothstep(0.15, 0.45, this.noise2.get(x * 0.035, z * 0.035));
    return out;
  }

  inBounds(x, z, pad = 0) {
    return x > this.minX + pad && x < this.maxX - pad && z > this.minZ + pad && z < this.maxZ - pad;
  }

  setupGates() {
    const t = this.track;
    const mk = (pathId, near) => {
      const p = this.pathById[pathId];
      const s = this.findS(p, near);
      const a = p.at(s, {});
      return { path: p, s, x: a.x, z: a.z, y: a.y, tx: a.tx, tz: a.tz, w: a.w, progress: this.mainProgress(p, s) };
    };
    this.checkpoints = (t.checkpoints || []).map((c, i) => ({ ...mk(c.path, c.near), index: i }));
    this.checkpoints.sort((a, b) => a.progress - b.progress);
    this.checkpoints.forEach((c, i) => (c.index = i));
    this.start = mk('main', t.start.near);
    this.finish = mk('main', t.finish.near);
  }
}

// Höhenprofil einer Rampe entlang u: Kreisbogen bis zur Kante, optional Deck und Landehang
export function rampProfile(r, u) {
  if (u <= r.length) return r.R - Math.sqrt(Math.max(0, r.R * r.R - u * u));
  if (u <= r.length + r.deck) return r.height;
  return Math.max(0, r.height - (u - r.length - r.deck) * 0.42);
}
export function rampSlope(r, u) {
  if (u <= r.length) return u / Math.sqrt(Math.max(1e-4, r.R * r.R - u * u));
  if (u <= r.length + r.deck) return 0;
  return -0.42;
}
export function rampTaper(r, w) {
  if (!r.taper) return 1;
  const d = r.width / 2 - Math.abs(w);
  return smoothstep(0, r.taper, d);
}

// Eisflächen: einzelne, klar begrenzte Flecken auf der Piste (Strecken können sie über track.ice abschalten)
export function iceAt(w, x, z) {
  const k = w.track.ice ?? 1;
  if (!k) return 0;
  return k * smoothstep(0.52, 0.6, w.noise2.get(x * 0.011 + 40, z * 0.011 - 17));
}

function boxBlur(src, r) {
  const n = src.length;
  const out = new Float32Array(n);
  let sum = 0, count = 0;
  for (let i = -r; i < n + r; i++) {
    const add = i + r;
    if (add >= 0 && add < n) { sum += src[add]; count++; }
    const rem = i - r - 1;
    if (rem >= 0 && rem < n) { sum -= src[rem]; count--; }
    if (i >= 0 && i < n) out[i] = sum / count;
  }
  return out;
}

// Einfaches räumliches Raster für runde Hindernisse (Bäume, Felsen, Masten)
export class ColliderGrid {
  constructor(size) {
    this.size = size;
    this.map = new Map();
    this.list = [];
  }
  key(i, j) { return i * 92837111 + j * 689287499; }
  add(c) {
    this.list.push(c);
    const k = this.key(Math.floor(c.x / this.size), Math.floor(c.z / this.size));
    let a = this.map.get(k);
    if (!a) this.map.set(k, (a = []));
    a.push(c);
    return c;
  }
  query(x, z, radius, out = []) {
    out.length = 0;
    const s = this.size;
    const r = Math.ceil((radius + 2) / s);
    const ci = Math.floor(x / s), cj = Math.floor(z / s);
    for (let i = ci - r; i <= ci + r; i++) {
      for (let j = cj - r; j <= cj + r; j++) {
        const a = this.map.get(this.key(i, j));
        if (a) for (const c of a) out.push(c);
      }
    }
    return out;
  }
}

export { mulberry32 };
