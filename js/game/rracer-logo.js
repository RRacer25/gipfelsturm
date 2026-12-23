// RRacer Studios: Logo als Vektor-Zeichnung auf dem Canvas (scharf in jeder Größe, transparenter Hintergrund).
// Nachgebaut nach dem Original: weißes und rotes kursives „R“ (überlappend, das weiße vorne mit schwarzer Kontur),
// dünner roter Ring, rote Ellipsen-Sichel, die um die Buchstaben kreist, darunter der Schriftzug
// „RRacer“ (weiß) „Studios“ (rot) mit zwei roten Linien.
// Alle Maße der Bildmarke sind in Pixeln des Original-Logos (Ausschnitt), Mittelpunkt des Rings (418, 325), Radius 318.

export const RR_RED = '#d10a0a';
export const RR_RED_HI = '#ff2a1f';
export const RR_RED_LO = '#7a0000';
export const RR_BLACK = '#0a0a0c';
export const RR_WHITE = '#f4f4f4';
export const RR_FONT = '"Avenir Next", "Segoe UI", Inter, "Helvetica Neue", Arial, sans-serif';

const TAU = Math.PI * 2;
const CX = 418, CY = 325, RING = 318;
// halbe Ausdehnung der ganzen Bildmarke (mit Sichel) in Ring-Radien: so passt sie in einen Kreis vom Radius s
const EXTENT = 1.34;

// Umriss eines „R“ (offene Punze wie im Original: der obere Balken ist links vom Schaft abgesetzt)
function rPath(g) {
  g.beginPath();
  g.moveTo(165, 172); // oben links (schräg angeschnitten)
  g.lineTo(418, 172);
  g.bezierCurveTo(458, 172, 472, 204, 467, 240); // Bauch
  g.bezierCurveTo(462, 276, 442, 300, 404, 310);
  g.lineTo(446, 470); // Bein außen
  g.lineTo(358, 470);
  g.lineTo(304, 342); // Bein innen
  g.lineTo(262, 342);
  g.lineTo(203, 470); // Schaft rechts
  g.lineTo(105, 470); // Fuß
  g.lineTo(177, 285); // Schaft links
  g.lineTo(378, 285); // Mittelbalken
  g.bezierCurveTo(398, 285, 404, 268, 400, 258); // runde Punze
  g.bezierCurveTo(396, 246, 388, 240, 378, 240);
  g.lineTo(222, 240);
  g.closePath();
}

// Sichel entlang einer gedrehten Ellipse (Winkel in Grad), dick in der Mitte (Anteil m), spitz an beiden Enden
function swoosh(g, t0, t1, wmax, m, fill) {
  const a = 448, b = 170, rot = -23.6 * Math.PI / 180, ex = 430, ey = 325;
  const N = 48;
  const pt = (t, off) => {
    const x = (a + off) * Math.cos(t), y = (b + off * 0.9) * Math.sin(t);
    return [ex + x * Math.cos(rot) - y * Math.sin(rot), ey + x * Math.sin(rot) + y * Math.cos(rot)];
  };
  const prof = (f) => {
    const q = f < m ? 0.5 * f / m : 0.5 + 0.5 * (f - m) / (1 - m);
    return wmax * Math.pow(Math.sin(Math.PI * q), 0.75);
  };
  const r0 = t0 * Math.PI / 180, r1 = t1 * Math.PI / 180;
  g.beginPath();
  for (let i = 0; i <= N; i++) { const f = i / N; const [x, y] = pt(r0 + (r1 - r0) * f, -prof(f) * 0.25); i ? g.lineTo(x, y) : g.moveTo(x, y); }
  for (let i = N; i >= 0; i--) { const f = i / N; const [x, y] = pt(r0 + (r1 - r0) * f, prof(f) * 0.75); g.lineTo(x, y); }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

function redGrad(g, x0, y0, x1, y1, hi = RR_RED_HI, lo = RR_RED_LO) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, lo); gr.addColorStop(0.45, RR_RED); gr.addColorStop(1, hi);
  return gr;
}

// Bildmarke zentriert bei (cx, cy); passt (mit Sichel) in einen Kreis vom Radius s.
// opts.mono: einfarbig (z. B. für Leuchtschicht), opts.outline: Farbe der Trennkontur (Standard schwarz)
export function drawRREmblem(g, cx, cy, s, opts = {}) {
  const k = s / (RING * EXTENT);
  const mono = opts.mono || null;
  const outline = opts.outline || RR_BLACK;
  g.save();
  g.translate(cx, cy);
  g.scale(k, k);
  g.translate(-CX, -CY);
  g.lineJoin = 'round'; g.lineCap = 'round';
  // Ring
  g.lineWidth = 9;
  g.strokeStyle = mono || (() => { const gr = g.createLinearGradient(CX - RING, CY - RING, CX + RING, CY + RING); gr.addColorStop(0, RR_RED); gr.addColorStop(0.5, '#a00000'); gr.addColorStop(1, '#5c0000'); return gr; })();
  g.beginPath(); g.arc(CX, CY - 3, RING + 3, 0, TAU); g.stroke();
  // hintere Sichel (oben rechts, hinter den Buchstaben)
  swoosh(g, -74, 63, 40, 0.55, mono || redGrad(g, 480, 300, 820, 140));
  // rotes R (etwas größer, nach rechts versetzt)
  g.save();
  g.translate(448, 170); g.scale(1.0, 1.1); g.translate(-165, -172);
  rPath(g);
  g.fillStyle = mono || redGrad(g, 470, 172, 720, 480, '#f2140f', '#b80404');
  g.fill();
  g.restore();
  // weißes R mit Trennkontur
  rPath(g);
  if (!mono) { g.lineWidth = 18; g.strokeStyle = outline; g.stroke(); }
  if (mono) g.fillStyle = mono;
  else { const gr = g.createLinearGradient(165, 172, 446, 470); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#d4d4d4'); g.fillStyle = gr; }
  g.fill();
  // vordere Sichel (unten links, vor den Buchstaben)
  swoosh(g, 212, 84, 44, 0.36, mono || redGrad(g, 40, 500, 540, 450, '#ff1a12', '#8a0000'));
  g.restore();
}

// Schriftzug „RRacer“ + „Studios“ (zweifarbig), in maxW eingepasst. align: 'left' | 'center' | 'right'
export function drawRRWordmark(g, x, y, maxW, size, c1 = RR_WHITE, c2 = RR_RED, align = 'center', stroke = null) {
  g.save();
  g.font = `italic 800 ${size}px ${RR_FONT}`;
  g.textBaseline = 'middle'; g.textAlign = 'left';
  const a = 'RRacer', b = 'Studios';
  const wa = g.measureText(a).width, wb = g.measureText(b).width;
  const tw = wa + wb;
  // zu breit: stauchen; zu schmal: bis 1,3× in die Breite ziehen (das Original ist eine breite Schrift)
  const sc = Math.min(1.3, maxW / tw);
  g.translate(x, y);
  g.scale(sc, 1);
  const x0 = align === 'center' ? -tw / 2 : align === 'right' ? -tw : 0;
  if (stroke) {
    g.lineJoin = 'round'; g.strokeStyle = stroke; g.lineWidth = Math.max(2, size * 0.14);
    g.strokeText(a, x0, 0); g.strokeText(b, x0 + wa, 0);
  }
  g.fillStyle = c1; g.fillText(a, x0, 0);
  g.fillStyle = c2; g.fillText(b, x0 + wa, 0);
  g.restore();
  return tw * sc;
}

// die beiden roten Linien unter dem Schriftzug (Lücke in der Mitte, Enden spitz)
export function drawRRLines(g, x0, x1, y, th, col = RR_RED) {
  const L = x1 - x0;
  g.save();
  g.fillStyle = col;
  const seg = (a, b, sharpLeft) => {
    g.beginPath();
    if (sharpLeft) { g.moveTo(a, y); g.lineTo(b - th, y - th / 2); g.lineTo(b, y - th / 2); g.lineTo(b - th * 1.2, y + th / 2); g.lineTo(a + th * 6, y + th / 2); }
    else { g.moveTo(a + th * 1.2, y - th / 2); g.lineTo(b - th * 6, y - th / 2); g.lineTo(b, y); g.lineTo(a, y + th / 2); g.lineTo(a + th, y - th / 2); }
    g.closePath(); g.fill();
  };
  seg(x0, x0 + L * 0.37, true);
  seg(x0 + L * 0.63, x1, false);
  g.restore();
}

// Ganzes Logo gestapelt (Bildmarke über Schriftzug und Linien), Breite w, zentriert bei (cx, cy). Höhe ≈ 0.76 w.
export function drawRRLogo(g, cx, cy, w, opts = {}) {
  const top = cy - w * 0.38;
  drawRREmblem(g, cx, top + w * 0.3, w * 0.42, opts);
  drawRRWordmark(g, cx, top + w * 0.66, w, w * 0.15, opts.c1 || RR_WHITE, opts.c2 || RR_RED, 'center', opts.stroke || null);
  if (!opts.noLines) drawRRLines(g, cx - w * 0.5, cx + w * 0.5, top + w * 0.735, Math.max(1.5, w * 0.012), opts.c2 || RR_RED);
}

// Geschwindigkeits-Sichel als Grafik für Ausrüstung/Kleidung: von (x0,y0) nach (x1,y1), Wölbung bulge, Dicke th
export function drawSpeedSwoosh(g, x0, y0, x1, y1, bulge, th, fill) {
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L, ny = dx / L;
  const c1x = mx + nx * bulge, c1y = my + ny * bulge;
  const c2x = mx + nx * (bulge + th), c2y = my + ny * (bulge + th);
  g.beginPath();
  g.moveTo(x0, y0);
  g.quadraticCurveTo(c2x, c2y, x1, y1);
  g.quadraticCurveTo(c1x, c1y, x0, y0);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

// Karbon-Gewebe (feines Schachbrett aus schrägen Verläufen)
export function carbon(g, x, y, w, h, cell = 8, a = '#141418', b = '#26262c') {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = a; g.fillRect(x, y, w, h);
  for (let j = 0; j * cell < h + cell; j++) {
    for (let i = 0; i * cell < w + cell; i++) {
      if ((i + j) % 2) continue;
      const px = x + i * cell, py = y + j * cell;
      const gr = g.createLinearGradient(px, py, px + cell, py + cell);
      gr.addColorStop(0, b); gr.addColorStop(0.5, '#34343c'); gr.addColorStop(1, b);
      g.fillStyle = gr;
      g.fillRect(px, py, cell, cell);
    }
  }
  g.restore();
}
