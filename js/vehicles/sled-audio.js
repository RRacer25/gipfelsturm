// Prozeduraler Sound des Bergrettungs-Schlittens (Web Audio, keine Dateien):
// Motor (Zweitakt-Charakter, Tonhöhe folgt der Drehzahl), Raupen-Rattern, Wind, eigenes Zwei-Ton-Signal (Taste H).

const SIREN = [466, 622]; // eigenes Zwei-Ton-Signal (B4 / Es5), 0,75 s je Ton

export class SledAudio {
  constructor(engine) {
    this.engine = engine; // AudioEngine des Spiels (ctx, sfx-Bus, noise)
    this.nodes = null;
    this.siren = false;
    this.sirenT = 0;
    this.sirenStep = 0;
  }

  get ctx() { return this.engine.ctx; }

  build() {
    const c = this.ctx;
    if (!c || this.nodes) return !!this.nodes;
    const out = c.createGain();
    out.gain.value = 0;
    out.connect(this.engine.sfx);
    // Motor: Sägezahn + Rechteck eine Oktave tiefer, verzerrt, Tiefpass
    const o1 = c.createOscillator(); o1.type = 'sawtooth';
    const o2 = c.createOscillator(); o2.type = 'square';
    const o3 = c.createOscillator(); o3.type = 'triangle';
    const g1 = c.createGain(); g1.gain.value = 0.32;
    const g2 = c.createGain(); g2.gain.value = 0.22;
    const g3 = c.createGain(); g3.gain.value = 0.35;
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) { const x = (i / 255.5) - 1; curve[i] = Math.tanh(x * 2.4); }
    shaper.curve = curve;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.2; lp.frequency.value = 600;
    // Zündungs-Puls: Lautstärke schwankt mit halber Grundfrequenz (Tuckern)
    const am = c.createGain(); am.gain.value = 0.7;
    const lfo = c.createOscillator(); lfo.type = 'sine';
    const lfoG = c.createGain(); lfoG.gain.value = 0.3;
    lfo.connect(lfoG); lfoG.connect(am.gain);
    o1.connect(g1); o2.connect(g2); o3.connect(g3);
    g1.connect(shaper); g2.connect(shaper); g3.connect(shaper);
    shaper.connect(lp); lp.connect(am);
    const engGain = c.createGain(); engGain.gain.value = 0.0;
    am.connect(engGain); engGain.connect(out);
    // Raupe: gefiltertes Rauschen
    const tr = c.createBufferSource(); tr.buffer = this.engine.noise; tr.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 1.4;
    const trG = c.createGain(); trG.gain.value = 0;
    const trAm = c.createGain(); trAm.gain.value = 0.6;
    const trLfo = c.createOscillator(); trLfo.type = 'square'; trLfo.frequency.value = 12;
    const trLfoG = c.createGain(); trLfoG.gain.value = 0.35;
    trLfo.connect(trLfoG); trLfoG.connect(trAm.gain);
    tr.connect(bp); bp.connect(trAm); trAm.connect(trG); trG.connect(out);
    // Signal: zwei Oszillatoren (Rechteck + Dreieck), weich gefiltert
    const s1 = c.createOscillator(); s1.type = 'square';
    const s2 = c.createOscillator(); s2.type = 'triangle';
    const sv = c.createOscillator(); sv.frequency.value = 5.5; // leichtes Vibrato
    const svG = c.createGain(); svG.gain.value = 4;
    sv.connect(svG); svG.connect(s1.frequency); svG.connect(s2.frequency);
    const sg1 = c.createGain(); sg1.gain.value = 0.12;
    const sg2 = c.createGain(); sg2.gain.value = 0.3;
    const slp = c.createBiquadFilter(); slp.type = 'lowpass'; slp.frequency.value = 2600;
    const sirG = c.createGain(); sirG.gain.value = 0;
    s1.connect(sg1); s2.connect(sg2); sg1.connect(slp); sg2.connect(slp); slp.connect(sirG); sirG.connect(out);
    s1.frequency.value = s2.frequency.value = SIREN[0];
    for (const o of [o1, o2, o3, lfo, tr, trLfo, s1, s2, sv]) o.start();
    this.nodes = { out, o1, o2, o3, lp, lfo, engGain, bp, trG, trLfo, s1, s2, sirG };
    return true;
  }

  // st: { rpm 0..1, throttle, trackSpeed, grounded, active }
  update(dt, st) {
    if (!this.build()) return;
    const n = this.nodes, c = this.ctx, t = c.currentTime;
    const on = st.active ? 1 : 0;
    n.out.gain.setTargetAtTime(on * 0.9, t, on ? 0.15 : 0.08);
    const rpm = st.rpm || 0;
    const f = 34 + rpm * 132; // Grundfrequenz (Zündungen)
    n.o1.frequency.setTargetAtTime(f, t, 0.05);
    n.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    n.o3.frequency.setTargetAtTime(f * 2.01, t, 0.05);
    n.lfo.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    n.lp.frequency.setTargetAtTime(380 + rpm * 2300 + (st.throttle || 0) * 500, t, 0.06);
    n.engGain.gain.setTargetAtTime(0.1 + rpm * 0.12 + (st.throttle || 0) * 0.06, t, 0.08);
    const ts = Math.min(1, Math.abs(st.trackSpeed || 0) / 25);
    n.trG.gain.setTargetAtTime(st.grounded ? ts * 0.22 : ts * 0.05, t, 0.08);
    n.bp.frequency.setTargetAtTime(500 + ts * 900, t, 0.1);
    n.trLfo.frequency.setTargetAtTime(6 + ts * 40, t, 0.1);
    // Signal: Ton wechselt alle 0,75 s
    if (this.siren && on) {
      this.sirenT -= dt;
      if (this.sirenT <= 0) {
        this.sirenT = 0.75;
        this.sirenStep ^= 1;
        const fr = SIREN[this.sirenStep];
        n.s1.frequency.setTargetAtTime(fr, t, 0.03);
        n.s2.frequency.setTargetAtTime(fr, t, 0.03);
      }
      n.sirG.gain.setTargetAtTime(0.32, t, 0.08);
    } else n.sirG.gain.setTargetAtTime(0, t, 0.12);
  }

  setSiren(on) {
    this.siren = !!on;
    this.sirenT = 0;
  }

  // Landung / Aufprall
  thump(impact) {
    const e = this.engine;
    if (!e.ctx) return;
    e.thump(70 + Math.random() * 20, Math.min(0.8, 0.2 + impact * 0.06), 0.3);
  }

  silence() {
    if (!this.nodes) return;
    const t = this.ctx.currentTime;
    this.nodes.out.gain.setTargetAtTime(0, t, 0.08);
  }
}
