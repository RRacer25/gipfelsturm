// Prozeduraler Sound mit der Web Audio API: keine Dateien, keine Ladezeit.
// Ski auf Schnee, Kantengeräusch, Wind nach Tempo, Sprung, Landung, Sturz, Checkpoint, Menümusik.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volumes = { master: 0.8, music: 0.5, sfx: 0.9 };
    this.musicOn = false;
  }

  // Muss aus einer Nutzeraktion heraus aufgerufen werden
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.connect(c.destination);
    this.sfx = c.createGain();
    this.sfx.connect(this.master);
    this.musicBus = c.createGain();
    this.musicBus.connect(this.master);
    this.noise = this.makeNoise(2.5);
    this.brown = this.makeNoise(3, true);
    this.applyVolumes();
    this.buildLoops();
    this.buildMusic();
  }

  setVolumes(v) {
    Object.assign(this.volumes, v);
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? this.volumes.music * 0.55 : 0, t, 0.6);
  }

  makeNoise(sec, brown = false) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * sec);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  loopSource(buf) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.start(0, Math.random() * buf.duration);
    return s;
  }

  buildLoops() {
    const c = this.ctx;
    // Gleiten: gefiltertes Rauschen
    const glide = this.loopSource(this.noise);
    this.glideFilter = c.createBiquadFilter();
    this.glideFilter.type = 'bandpass';
    this.glideFilter.frequency.value = 900;
    this.glideFilter.Q.value = 0.7;
    this.glideGain = c.createGain();
    this.glideGain.gain.value = 0;
    glide.connect(this.glideFilter).connect(this.glideGain).connect(this.sfx);
    // Kante/Kratzen
    const scrape = this.loopSource(this.noise);
    this.scrapeFilter = c.createBiquadFilter();
    this.scrapeFilter.type = 'highpass';
    this.scrapeFilter.frequency.value = 2200;
    this.scrapeGain = c.createGain();
    this.scrapeGain.gain.value = 0;
    scrape.connect(this.scrapeFilter).connect(this.scrapeGain).connect(this.sfx);
    // Knirschen (tief)
    const crunch = this.loopSource(this.brown);
    this.crunchGain = c.createGain();
    this.crunchGain.gain.value = 0;
    const cf = c.createBiquadFilter();
    cf.type = 'lowpass';
    cf.frequency.value = 500;
    crunch.connect(cf).connect(this.crunchGain).connect(this.sfx);
    // Wind
    const wind = this.loopSource(this.noise);
    this.windFilter = c.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.9;
    this.windFilter.frequency.value = 400;
    this.windGain = c.createGain();
    this.windGain.gain.value = 0;
    const windLfo = c.createOscillator();
    windLfo.frequency.value = 0.23;
    const lfoGain = c.createGain();
    lfoGain.gain.value = 140;
    windLfo.connect(lfoGain).connect(this.windFilter.frequency);
    windLfo.start();
    wind.connect(this.windFilter).connect(this.windGain).connect(this.sfx);
    // Carven: helles Zischen der Kante auf hartem Schnee
    const carve = this.loopSource(this.noise);
    this.carveFilter = c.createBiquadFilter();
    this.carveFilter.type = 'bandpass';
    this.carveFilter.frequency.value = 1600;
    this.carveFilter.Q.value = 2.2;
    this.carveGain = c.createGain();
    this.carveGain.gain.value = 0;
    carve.connect(this.carveFilter).connect(this.carveGain).connect(this.sfx);
    // Tiefschnee: weiches, dumpfes Rauschen
    const powder = this.loopSource(this.brown);
    this.powderFilter = c.createBiquadFilter();
    this.powderFilter.type = 'lowpass';
    this.powderFilter.frequency.value = 700;
    this.powderGain = c.createGain();
    this.powderGain.gain.value = 0;
    powder.connect(this.powderFilter).connect(this.powderGain).connect(this.sfx);
    // Windböen: zweite, langsamere Schicht (in der Luft und bei Tempo hörbar)
    const gust = this.loopSource(this.brown);
    this.gustFilter = c.createBiquadFilter();
    this.gustFilter.type = 'bandpass';
    this.gustFilter.frequency.value = 220;
    this.gustFilter.Q.value = 0.6;
    const gLfo = c.createOscillator();
    gLfo.frequency.value = 0.11;
    const gLg = c.createGain();
    gLg.gain.value = 90;
    gLfo.connect(gLg).connect(this.gustFilter.frequency);
    gLfo.start();
    this.gustGain = c.createGain();
    this.gustGain.gain.value = 0;
    gust.connect(this.gustFilter).connect(this.gustGain).connect(this.sfx);
    // Rail-Grind: metallisches Schleifen
    const grind = this.loopSource(this.noise);
    this.grindFilter = c.createBiquadFilter();
    this.grindFilter.type = 'bandpass';
    this.grindFilter.frequency.value = 3200;
    this.grindFilter.Q.value = 6;
    this.grindGain = c.createGain();
    this.grindGain.gain.value = 0;
    grind.connect(this.grindFilter).connect(this.grindGain).connect(this.sfx);
    // Lawine: tiefes Grollen
    const rumble = this.loopSource(this.brown);
    const rf = c.createBiquadFilter();
    rf.type = 'lowpass';
    rf.frequency.value = 180;
    this.rumbleGain = c.createGain();
    this.rumbleGain.gain.value = 0;
    rumble.connect(rf).connect(this.rumbleGain).connect(this.sfx);
    // Lawine nah: rauschender Pulverschnee und Brechen (Bandpass, langsam schwankend)
    const hiss = this.loopSource(this.noise);
    this.hissFilter = c.createBiquadFilter();
    this.hissFilter.type = 'bandpass';
    this.hissFilter.frequency.value = 700;
    this.hissFilter.Q.value = 0.7;
    const hLfo = c.createOscillator();
    hLfo.frequency.value = 0.7;
    const hLg = c.createGain();
    hLg.gain.value = 260;
    hLfo.connect(hLg).connect(this.hissFilter.frequency);
    hLfo.start();
    this.hissGain = c.createGain();
    this.hissGain.gain.value = 0;
    hiss.connect(this.hissFilter).connect(this.hissGain).connect(this.sfx);
    // Boost: Rauschen mit hellem Filter
    const boost = this.loopSource(this.noise);
    this.boostFilter = c.createBiquadFilter();
    this.boostFilter.type = 'bandpass';
    this.boostFilter.frequency.value = 1500;
    this.boostFilter.Q.value = 1.5;
    this.boostGain = c.createGain();
    this.boostGain.gain.value = 0;
    boost.connect(this.boostFilter).connect(this.boostGain).connect(this.sfx);
  }

  // Zusatzgeräusche je Frame: grind 0/1, rumble 0..1, boost 0/1
  extras({ grind = 0, rumble = 0, boost = 0, speed = 0, box = false }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Box (Kunststoff) klingt tiefer und dumpfer als ein Metall-Rail
    this.grindGain.gain.setTargetAtTime(grind * (box ? 0.3 : 0.22), t, 0.03);
    this.grindFilter.frequency.setTargetAtTime((box ? 900 : 2600) + speed * (box ? 15 : 40), t, 0.1);
    this.grindFilter.Q.setTargetAtTime(box ? 2 : 6, t, 0.05);
    this.rumbleGain.gain.setTargetAtTime(rumble * 0.9, t, 0.2);
    this.hissGain.gain.setTargetAtTime(rumble * rumble * rumble * 0.35, t, 0.15);
    this.boostGain.gain.setTargetAtTime(boost * 0.16, t, 0.08);
    this.boostFilter.frequency.setTargetAtTime(1200 + speed * 45, t, 0.1);
  }

  coin(big) {
    if (big) this.chime([1046.5, 1318.5, 1568, 2093], 0.1);
    else { this.tone(1567.98, 0.09, 0.08, 'square'); this.tone(2093, 0.16, 0.07, 'square', 0.06); }
  }

  gate() {
    this.chime([880, 1108.7, 1318.5, 1760], 0.14);
  }

  boostStart() {
    this.burst({ dur: 0.6, freq: 600, type: 'bandpass', gain: 0.35, sweep: 3, q: 1.2 });
  }

  nearMiss() {
    this.burst({ dur: 0.25, freq: 2400, type: 'bandpass', gain: 0.25, sweep: 0.4, q: 2 });
  }

  medal() {
    this.chime([523.25, 659.25, 783.99, 1046.5, 1318.5, 1568], 0.15);
  }

  caught() {
    this.thump(45, 1, 0.9);
    this.burst({ dur: 1.6, freq: 500, type: 'lowpass', gain: 0.7, sweep: 0.3 });
  }

  // jede Frame: Fahrzustand
  ride({ speed = 0, contact = 0, skid = 0, active = true, powder = 0, ice = 0, edge = 0, air = false }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = Math.min(1, speed / 32);
    const on = active ? 1 : 0;
    const hard = 1 - powder;
    this.glideGain.gain.setTargetAtTime(on * contact * hard * (0.05 + s * 0.32), t, 0.05);
    // Carven: Kante auf hartem Schnee, ohne Rutschen; auf Eis heller und lauter
    const carving = Math.min(1, Math.abs(edge) * 1.3) * Math.max(0, 1 - skid / 6) * Math.min(1, speed / 10);
    this.carveGain.gain.setTargetAtTime(on * contact * hard * carving * (0.1 + ice * 0.15), t, 0.06);
    this.carveFilter.frequency.setTargetAtTime(1300 + s * 900 + ice * 1200, t, 0.1);
    this.powderGain.gain.setTargetAtTime(on * contact * powder * (0.12 + s * 0.4), t, 0.08);
    this.powderFilter.frequency.setTargetAtTime(400 + s * 700, t, 0.1);
    this.gustGain.gain.setTargetAtTime(on * (s * s * 0.35 + (air ? 0.15 + s * 0.25 : 0)), t, air ? 0.25 : 0.4);
    this.glideFilter.frequency.setTargetAtTime(500 + s * 1400, t, 0.1);
    const sk = Math.min(1, skid / 10);
    this.scrapeGain.gain.setTargetAtTime(on * contact * sk * 0.35, t, 0.04);
    this.scrapeFilter.frequency.setTargetAtTime(1800 + sk * 1800, t, 0.1);
    this.crunchGain.gain.setTargetAtTime(on * contact * (sk * 0.6 + s * 0.15), t, 0.05);
    this.windGain.gain.setTargetAtTime(on * (0.02 + s * s * 0.58), t, 0.15);
    this.windFilter.frequency.setTargetAtTime(250 + s * 900, t, 0.2);
  }

  silenceRide() {
    this.ride({ active: false });
    this.extras({});
  }

  burst({ dur = 0.3, freq = 800, type = 'lowpass', gain = 0.5, sweep = 0, q = 0.8 }) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  thump(freq = 90, gain = 0.6, dur = 0.25) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.45, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  tone(freq, dur, gain = 0.2, type = 'sine', when = 0, bus = this.sfx) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  jump(strong) {
    this.burst({ dur: 0.35, freq: 600, type: 'bandpass', gain: strong ? 0.35 : 0.2, sweep: 3, q: 0.6 });
  }

  land(impact, quality, powder = 0) {
    const k = Math.min(1, impact / 16);
    // Tiefschnee schluckt den Aufprall: weniger Wumms, mehr „Puff“
    this.thump(70 + k * 30, (0.25 + k * 0.5) * (1 - powder * 0.6), 0.22 + k * 0.1);
    this.burst({ dur: 0.25 + k * 0.25 + powder * 0.3, freq: 900 - powder * 400, type: 'lowpass', gain: 0.25 + k * 0.4, sweep: 0.3 });
    if (quality === 'sketchy') this.burst({ dur: 0.4, freq: 2600, type: 'highpass', gain: 0.18, sweep: 0.5 });
    if (quality === 'perfect') this.chime([880, 1318.5], 0.12);
  }

  crash() {
    this.thump(60, 0.9, 0.4);
    this.burst({ dur: 0.9, freq: 1200, type: 'lowpass', gain: 0.6, sweep: 0.2 });
    for (let i = 0; i < 4; i++) this.tone(1800 + Math.random() * 1500, 0.05, 0.06, 'square', 0.08 + i * 0.09 + Math.random() * 0.05);
  }

  hit() {
    this.thump(120, 0.4, 0.15);
  }

  chime(notes, gain = 0.15) {
    notes.forEach((f, i) => {
      this.tone(f, 0.6, gain, 'sine', i * 0.08);
      this.tone(f * 2, 0.4, gain * 0.25, 'sine', i * 0.08);
    });
  }

  checkpoint() {
    this.chime([783.99, 1046.5, 1318.5], 0.13);
  }

  trick(points) {
    const n = points > 2000 ? 4 : points > 800 ? 3 : 2;
    const scale = [659.25, 783.99, 987.77, 1318.5];
    this.chime(scale.slice(0, n), 0.12);
  }

  countdown(final) {
    this.tone(final ? 1046.5 : 523.25, final ? 0.5 : 0.25, 0.22, 'triangle');
  }

  finish() {
    this.chime([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.14);
  }

  click() {
    this.tone(1400, 0.05, 0.06, 'triangle');
  }

  // ---------- Menümusik: ruhige Flächen, Arpeggio, weicher Beat ----------
  buildMusic() {
    const c = this.ctx;
    this.musicFilter = c.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 2400;
    const delay = c.createDelay(1);
    delay.delayTime.value = 0.375;
    const fb = c.createGain();
    fb.gain.value = 0.32;
    delay.connect(fb).connect(delay);
    this.musicDelay = delay;
    this.musicFilter.connect(this.musicBus);
    delay.connect(this.musicFilter);
    this.beat = 0;
    this.nextTime = 0;
    this.bpm = 96;
  }

  setMusic(on) {
    this.musicOn = on;
    this.applyVolumes();
    if (on && this.ctx && !this.musicTimer) {
      this.nextTime = this.ctx.currentTime + 0.1;
      this.musicTimer = setInterval(() => this.schedule(), 50);
    }
    if (!on && this.musicTimer) {
      const id = this.musicTimer;
      this.musicTimer = null;
      setTimeout(() => { if (!this.musicOn) clearInterval(id); else this.musicTimer = id; }, 2500);
    }
  }

  schedule() {
    if (!this.ctx) return;
    const c = this.ctx;
    const spb = 60 / this.bpm / 2; // Achtel
    // Am - F - C - G
    const chords = [
      [57, 60, 64, 69], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67],
    ];
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    while (this.nextTime < c.currentTime + 0.2) {
      const t = this.nextTime;
      const step = this.beat % 64;
      const chord = chords[Math.floor(step / 16)];
      if (step % 16 === 0) {
        for (const m of chord) this.pad(mtof(m), t, spb * 16);
        this.pad(mtof(chord[0] - 12), t, spb * 16, 0.06);
      }
      // Arpeggio
      const arpIdx = [0, 2, 1, 3, 2, 1, 3, 2][step % 8];
      if (step % 2 === 0 || step % 8 === 7) this.pluck(mtof(chord[arpIdx] + 12), t, step % 8 === 0 ? 0.07 : 0.045);
      // Beat
      if (this.beat >= 32) {
        if (step % 8 === 0 || step % 16 === 11) this.kick(t);
        if (step % 8 === 4) this.snareSoft(t);
        if (step % 2 === 1) this.hat(t, step % 4 === 3 ? 0.035 : 0.02);
      }
      this.beat++;
      this.nextTime += spb;
    }
  }

  pad(freq, t, dur, gain = 0.035) {
    const c = this.ctx;
    for (const det of [-6, 6]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = det;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(400, t);
      f.frequency.linearRampToValueAtTime(1300, t + dur * 0.5);
      f.frequency.linearRampToValueAtTime(500, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 1.2);
      g.gain.setValueAtTime(gain, t + dur - 1.0);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
      o.connect(f).connect(g).connect(this.musicFilter);
      o.start(t);
      o.stop(t + dur + 0.5);
    }
  }

  pluck(freq, t, gain) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g);
    g.connect(this.musicFilter);
    g.connect(this.musicDelay);
    o.start(t);
    o.stop(t + 0.5);
  }

  kick(t) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const g = c.createGain();
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.32);
  }

  snareSoft(t) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    const g = c.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    s.connect(f).connect(g).connect(this.musicBus);
    s.start(t, Math.random());
    s.stop(t + 0.2);
  }

  hat(t, gain) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    s.connect(f).connect(g).connect(this.musicBus);
    s.start(t, Math.random());
    s.stop(t + 0.06);
  }
}
