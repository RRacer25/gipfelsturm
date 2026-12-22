// Stoff für die Kleidung: prozedurale Normal-Maps (Steppnähte, Falten, Gewebe) und ein Wind-Shader,
// der den Stoff bei Tempo flattern lässt. Ohne Browser (Tests) gibt es nur den Shader, keine Texturen.

import * as THREE from 'three';

const hasDom = typeof document !== 'undefined';
const cache = new Map();

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Höhenbild malen (hell = erhaben), dann in eine Normal-Map umrechnen
function heightMap(kind, S) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const r = rng(kind.length * 131 + 7);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);
  // weiche Falten: viele große, unscharfe Flecken
  const blobs = (n, min, max, alpha) => {
    for (let i = 0; i < n; i++) {
      const x = r() * S, y = r() * S, rad = min + r() * (max - min);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      const v = r() < 0.5 ? 255 : 0;
      gr.addColorStop(0, `rgba(${v},${v},${v},${alpha})`);
      gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  };
  if (kind === 'jacket') {
    // Daunen-Steppung: waagrechte Kammern, gewölbt, mit eingezogener Naht
    const rows = 7;
    for (let i = 0; i < rows; i++) {
      const y0 = (i / rows) * S, h = S / rows;
      const gr = g.createLinearGradient(0, y0, 0, y0 + h);
      gr.addColorStop(0, '#3a3a3a');
      gr.addColorStop(0.18, '#a8a8a8');
      gr.addColorStop(0.5, '#d8d8d8');
      gr.addColorStop(0.82, '#a8a8a8');
      gr.addColorStop(1, '#3a3a3a');
      g.fillStyle = gr;
      g.fillRect(0, y0, S, h);
    }
    blobs(40, S * 0.05, S * 0.14, 0.12);
  } else if (kind === 'pants') {
    // Falten quer zum Bein, Seitennaht, Köper-Gewebe
    for (let i = 0; i < 26; i++) {
      const y = r() * S, w = 2 + r() * 6;
      g.strokeStyle = `rgba(${r() < 0.5 ? 255 : 0},${0},${0},0)`;
      const gr = g.createLinearGradient(0, y - w, 0, y + w);
      gr.addColorStop(0, 'rgba(128,128,128,0)');
      gr.addColorStop(0.5, r() < 0.5 ? 'rgba(40,40,40,0.35)' : 'rgba(220,220,220,0.35)');
      gr.addColorStop(1, 'rgba(128,128,128,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(r() * S, y, S * (0.15 + r() * 0.25), w, (r() - 0.5) * 0.4, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(30,30,30,0.8)';
    g.fillRect(S * 0.49, 0, 2, S);
    g.fillRect(S * 0.99, 0, 2, S);
    g.globalAlpha = 0.18;
    for (let k = -S; k < S; k += 3) {
      g.strokeStyle = k % 6 ? '#fff' : '#000';
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + S, S); g.stroke();
    }
    g.globalAlpha = 1;
  } else if (kind === 'gloves') {
    // Nähte und gepolsterte Finger
    for (let i = 0; i < 5; i++) {
      const x = (i / 5) * S;
      const gr = g.createLinearGradient(x, 0, x + S / 5, 0);
      gr.addColorStop(0, '#404040'); gr.addColorStop(0.5, '#c8c8c8'); gr.addColorStop(1, '#404040');
      g.fillStyle = gr;
      g.fillRect(x, 0, S / 5, S);
    }
    g.setLineDash([4, 4]);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, S * 0.3); g.lineTo(S, S * 0.3); g.stroke();
    blobs(20, S * 0.05, S * 0.12, 0.1);
  }
  // feines Gewebe überall
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 14;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
  }
  return img;
}

function toNormal(img, S, strength) {
  const h = (x, y) => img.data[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  const out = new ImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      out.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
      out.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      out.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  return out;
}

// Normal-Map für eine Stoffart: 'jacket' | 'pants' | 'gloves'
export function clothNormal(kind) {
  if (!hasDom) return null;
  if (cache.has(kind)) return cache.get(kind);
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  c.getContext('2d').putImageData(toNormal(heightMap(kind, S), S, kind === 'jacket' ? 9 : 5), 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  cache.set(kind, t);
  return t;
}

// Wind-Shader: Stoff wellt sich entlang der Oberfläche, stärker bei Tempo und an losen Stellen.
// uniforms: { uWind: {value 0..1}, uTime: {value s} } werden vom Modell jedes Bild gesetzt.
export function addWind(material, uniforms, looseness = 1) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = uniforms.uWind;
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        float ph = uTime * (11.0 + 9.0 * uWind) + wp.x * 9.0 + wp.y * 14.0 + wp.z * 10.0;
        float rip = sin(ph) * 0.6 + sin(ph * 2.3 + 1.7) * 0.3 + sin(ph * 4.1 + 0.4) * 0.1;
        transformed += objectNormal * rip * (0.002 + 0.013 * uWind) * uWind * ${looseness.toFixed(2)};
      }`);
  };
  material.customProgramCacheKey = () => `wind${looseness}`;
  return material;
}

// Farbmuster der Jacke als Textur für die Drehkörper-Jacke (u = rundherum ab vorne, v = unten → oben).
// pattern: 'solid' | 'split' (diagonal zweifarbig) | 'block' (Brustband) | 'stripe' (Streifen + Seitenteile)
// style: Nähte und Reißverschlüsse der Jackenart ('shell' | 'anorak' | 'puffer')
const patCache = new Map();
// Abstand eines Punkts (u, v) zu einer Strecke, u gestreckt (Umfang ist länger als die Höhe)
function segD(u, v, u0, v0, u1, v1) {
  const k = 1.6;
  const px = (u - u0) * k, py = v - v0, dx = (u1 - u0) * k, dy = v1 - v0;
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * t, py - dy * t);
}
export function seams(style, u, v, xs) {
  const du = Math.min(u, 1 - u), um = u > 0.5 ? 1 - u : u; // um: gespiegelt auf die linke Seite
  if (Math.abs(Math.abs(xs) - 1) < 0.0009) return 0.82; // Seitennähte
  if (style === 'puffer') {
    if (du < 0.006) return 0.12;
    const f = (v * 7.5) % 1;
    if (f < 0.05 && v < 0.93) return 0.62; // Steppnähte der Kammern
    return 1;
  }
  if (style === 'anorak') {
    if (v > 0.72 && Math.abs(u - 0.035) < 0.005) return 0.12; // halber Seitenreißverschluss
    if (v > 0.72 && Math.abs(u - 0.06) < 0.003) return 0.75;
    if (Math.abs(v - 0.86 + 0.04 * Math.abs(xs)) < 0.004) return 0.78;
    return 1;
  }
  // Shell: durchgehender Reißverschluss mit Abdeckleiste, Brust- und Seitentaschen, Schulterpasse
  if (du < 0.006) return 0.12;
  if (Math.abs(du - 0.022) < 0.0025) return 0.8;
  if (u < 0.5 && segD(u, v, 0.055, 0.8, 0.12, 0.66) < 0.006) return 0.15;
  if (segD(um, v, 0.135, 0.44, 0.165, 0.24) < 0.006) return 0.15;
  if (Math.abs(v - 0.84 + 0.05 * Math.abs(xs)) < 0.004) return 0.85;
  return 1;
}
export function jacketPattern(pattern, main, accent, trim, style = 'shell') {
  if (!hasDom) return null;
  const key = `${pattern}|${main}|${accent}|${trim}|${style}`;
  if (patCache.has(key)) return patCache.get(key);
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const col = (hex) => {
    const v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  };
  const M = col(main), A = col(accent), T = col(trim);
  for (let py = 0; py < S; py++) {
    const v = 1 - (py + 0.5) / S;
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S;
      const xs = Math.sin(u * Math.PI * 2); // + = linke Körperseite
      let p = M;
      if (pattern === 'split') {
        const line = 0.5 + 0.3 * xs;
        const d = v - line;
        p = Math.abs(d) < 0.012 ? T : d > 0 ? M : A;
      } else if (pattern === 'block') {
        if (v > 0.5 && v < 0.72) p = A;
        if (Math.abs(v - 0.5) < 0.008 || Math.abs(v - 0.72) < 0.008) p = T;
      } else if (pattern === 'stripe') {
        if (Math.abs(xs) > 0.9) p = A;
        if ((v > 0.6 && v < 0.635) || (v > 0.67 && v < 0.705)) p = T;
      }
      const i = (py * S + px) * 4;
      const k = seams(style, u, v, xs);
      const lo = k < 0.3 ? 22 : 0; // Reißverschluss: fast schwarz
      img.data[i] = lo + p[0] * k; img.data[i + 1] = lo + p[1] * k; img.data[i + 2] = lo + p[2] * k; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  patCache.set(key, t);
  return t;
}
