// Tastatur- und Touch-Eingaben, zusammengeführt zu einem neutralen Steuer-Objekt.

export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { steer: 0, throttle: 0, brake: 0, jump: false, flip: 0, spin: 0, grab: false };
    this.prevJump = false;
    this.touchSteer = 0; // geglättete Touch-Lenkung
    this.lastPoll = 0;
    this.listeners = {};
    this.controls = { steer: 0, throttle: 0, brake: 0, flip: 0, spin: 0, boost: false, jumpHeld: false, jumpPressed: false, jumpReleased: false };
    addEventListener('keydown', (e) => this.onKey(e, true));
    addEventListener('keyup', (e) => this.onKey(e, false));
    addEventListener('blur', () => this.keys.clear());
  }

  on(name, fn) {
    (this.listeners[name] ||= []).push(fn);
  }

  emit(name) {
    for (const fn of this.listeners[name] || []) fn();
  }

  onKey(e, down) {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const k = e.code;
    const game = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyE'];
    if (game.includes(k)) e.preventDefault();
    if (down) {
      if (!this.keys.has(k)) {
        if (k === 'KeyR') this.emit('respawn');
        if (k === 'Escape' || k === 'KeyP') this.emit('pause');
        if (k === 'Enter') this.emit('confirm');
        if (k === 'KeyC') this.emit('camera');
        // nach Beschriftung, nicht Lage: auf deutschen Tastaturen liegt Y dort, wo englische Z haben
        if (e.key === 'y' || e.key === 'Y') this.emit('admin');
      }
      this.keys.add(k);
    } else this.keys.delete(k);
  }

  // einmal pro Frame aufrufen
  poll() {
    const k = this.keys;
    const t = this.touch;
    const c = this.controls;
    const kb = (a, b) => (k.has(a) ? 1 : 0) - (k.has(b) ? 1 : 0);
    // Touch-Lenkung weich nachführen (zurück zur Mitte etwas schneller)
    const now = performance.now();
    const dt = this.lastPoll ? Math.min(0.1, (now - this.lastPoll) / 1000) : 0.016;
    this.lastPoll = now;
    const goal = t.steer;
    const rate = Math.abs(goal) < Math.abs(this.touchSteer) ? 26 : 16;
    this.touchSteer += (goal - this.touchSteer) * (1 - Math.exp(-rate * dt));
    if (goal === 0 && Math.abs(this.touchSteer) < 0.01) this.touchSteer = 0;
    c.steer = clamp(kb('KeyD', 'KeyA') + this.touchSteer, -1, 1);
    c.throttle = Math.max(k.has('KeyW') ? 1 : 0, t.throttleStick || 0, t.tuckBtn || 0);
    c.brake = Math.max(k.has('KeyS') ? 1 : 0, t.brake);
    c.flip = clamp(kb('ArrowUp', 'ArrowDown') + t.flip, -1, 1);
    c.spin = clamp(kb('ArrowRight', 'ArrowLeft') + t.spin, -1, 1);
    c.boost = k.has('ShiftLeft') || k.has('ShiftRight') || !!t.boost;
    c.grab = k.has('KeyE') || !!t.grab;
    const jump = k.has('Space') || t.jump;
    c.jumpPressed = c.jumpPressed || (jump && !this.prevJump);
    c.jumpReleased = c.jumpReleased || (!jump && this.prevJump);
    c.jumpHeld = jump;
    this.prevJump = jump;
    return c;
  }
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Virtueller Joystick links (schwebend, mit Totzone), Knöpfe rechts (Multitouch, Finger darf zwischen Knöpfen gleiten)
export class TouchControls {
  constructor(root, input) {
    this.root = root;
    this.input = input;
    this.stick = root.querySelector('#stick');
    this.knob = root.querySelector('#knob');
    this.zone = root.querySelector('#stickZone');
    this.active = null;
    this.origin = { x: 0, y: 0 };
    this.radius = 62;
    this.dead = 0.1;
    this.fingers = new Map(); // Touch-ID -> Knopf
    this.held = new Map(); // Knopf -> Anzahl Finger
    this.actions = {};
    this.bindStick();
    this.bindButtons();
    this.guardGestures();
    // Steuerung ausgeblendet / App im Hintergrund: nichts darf hängen bleiben
    new MutationObserver(() => { if (!root.classList.contains('show')) this.reset(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
    addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
  }

  bindStick() {
    const z = this.zone;
    const start = (e) => {
      e.preventDefault();
      if (this.active !== null) return;
      const t = e.changedTouches[0];
      this.active = t.identifier;
      this.origin.x = t.clientX;
      this.origin.y = t.clientY;
      this.placeStick();
      this.stick.classList.add('on');
      this.move(t);
    };
    const move = (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === this.active) this.move(t);
    };
    const end = (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === this.active) this.releaseStick();
    };
    z.addEventListener('touchstart', start, { passive: false });
    z.addEventListener('touchmove', move, { passive: false });
    z.addEventListener('touchend', end, { passive: false });
    z.addEventListener('touchcancel', end, { passive: false });
  }

  placeStick() {
    this.stick.style.left = `${this.origin.x}px`;
    this.stick.style.top = `${this.origin.y}px`;
  }

  releaseStick() {
    this.active = null;
    this.stick.classList.remove('on');
    this.knob.style.transform = 'translate(-50%,-50%)';
    Object.assign(this.input.touch, { steer: 0, throttleStick: 0, brakeStick: 0 });
    this.syncBrake();
  }

  move(t) {
    const r = this.radius;
    let dx = t.clientX - this.origin.x, dy = t.clientY - this.origin.y;
    const d = Math.hypot(dx, dy);
    if (d > r) {
      // Mitte zieht dem Finger nach: Gegenlenken greift sofort
      const k = (d - r) / d;
      this.origin.x += dx * k;
      this.origin.y += dy * k;
      this.placeStick();
      dx *= r / d;
      dy *= r / d;
    }
    this.knob.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
    const nx = dx / r, ny = dy / r;
    const dead = this.dead;
    const a = Math.abs(nx);
    // Totzone, danach leicht progressiv: feine Korrekturen um die Mitte, voller Ausschlag am Rand
    const steer = a < dead ? 0 : Math.sign(nx) * ((a - dead) / (1 - dead)) ** 1.35;
    const tt = this.input.touch;
    tt.steer = steer;
    tt.throttleStick = ny < -0.45 ? 1 : 0;
    tt.brakeStick = ny > 0.5 ? Math.min(1, 0.5 + (ny - 0.5)) : 0;
    this.syncBrake();
  }

  syncBrake() {
    const t = this.input.touch;
    t.brake = Math.max(t.brakeStick || 0, t.brakeBtn || 0);
  }

  bindButtons() {
    const t = this.input.touch;
    const sb = () => this.syncBrake();
    const def = (id, down, up) => { this.actions[id] = [down, up]; };
    def('btnJump', () => (t.jump = true), () => (t.jump = false));
    def('btnBrake', () => { t.brakeBtn = 1; sb(); }, () => { t.brakeBtn = 0; sb(); });
    def('btnBack', () => (t.flip = -1), () => { if (t.flip < 0) t.flip = 0; });
    def('btnFront', () => (t.flip = 1), () => { if (t.flip > 0) t.flip = 0; });
    def('btnGrab', () => (t.grab = true), () => (t.grab = false));
    def('btnSpinL', () => (t.spin = -1), () => { if (t.spin < 0) t.spin = 0; });
    def('btnSpinR', () => (t.spin = 1), () => { if (t.spin > 0) t.spin = 0; });
    def('btnTuck', () => (t.tuckBtn = 1), () => (t.tuckBtn = 0));
    def('btnBoost', () => (t.boost = true), () => (t.boost = false));

    const pad = this.root.querySelector('.touch-right');
    if (!pad) return;
    const hit = (x, y) => {
      const el = document.elementFromPoint(x, y);
      const b = el && el.closest ? el.closest('button') : null;
      return b && this.actions[b.id] && pad.contains(b) ? b : null;
    };
    pad.addEventListener('touchstart', (e) => {
      e.preventDefault();
      for (const f of e.changedTouches) {
        const b = (f.target.closest && f.target.closest('button')) || hit(f.clientX, f.clientY);
        if (!b || !this.actions[b.id]) continue;
        this.fingers.set(f.identifier, b);
        this.press(b);
      }
    }, { passive: false });
    pad.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const f of e.changedTouches) {
        const cur = this.fingers.get(f.identifier);
        if (!cur) continue;
        // nur auf einen anderen Knopf wechseln, Leerraum hält den alten
        const b = hit(f.clientX, f.clientY);
        if (b && b !== cur) {
          this.release(cur);
          this.fingers.set(f.identifier, b);
          this.press(b);
        }
      }
    }, { passive: false });
    const end = (e) => {
      e.preventDefault();
      for (const f of e.changedTouches) {
        const b = this.fingers.get(f.identifier);
        if (!b) continue;
        this.fingers.delete(f.identifier);
        this.release(b);
      }
    };
    pad.addEventListener('touchend', end, { passive: false });
    pad.addEventListener('touchcancel', end, { passive: false });
  }

  press(b) {
    const n = this.held.get(b) || 0;
    this.held.set(b, n + 1);
    if (n === 0) { b.classList.add('down'); this.actions[b.id][0](); }
  }

  release(b) {
    const n = (this.held.get(b) || 0) - 1;
    if (n > 0) { this.held.set(b, n); return; }
    this.held.delete(b);
    b.classList.remove('down');
    this.actions[b.id][1]();
  }

  reset() {
    if (this.active !== null) this.releaseStick();
    if (this.fingers.size === 0 && this.held.size === 0) return;
    for (const b of this.held.keys()) { b.classList.remove('down'); this.actions[b.id][1](); }
    this.held.clear();
    this.fingers.clear();
  }

  // iPad-Safari: kein Pinch-Zoom, kein Doppeltipp-Zoom, kein Lupen-/Kontextmenü während der Fahrt
  guardGestures() {
    const stop = (e) => e.preventDefault();
    for (const n of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(n, stop, { passive: false });
    document.addEventListener('dblclick', stop, { passive: false });
    document.addEventListener('touchmove', (e) => { if (e.scale !== undefined && e.scale !== 1) e.preventDefault(); }, { passive: false });
    this.root.addEventListener('contextmenu', stop);
    let lastEnd = 0;
    this.root.addEventListener('touchend', (e) => {
      const now = e.timeStamp;
      if (now - lastEnd < 320 && e.cancelable) e.preventDefault();
      lastEnd = now;
    }, { passive: false });
  }
}
