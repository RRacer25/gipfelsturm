// Tastatur- und Touch-Eingaben, zusammengeführt zu einem neutralen Steuer-Objekt.

export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { steer: 0, throttle: 0, brake: 0, jump: false, flip: 0, spin: 0, grab: false };
    this.prevJump = false;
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
    c.steer = clamp(kb('KeyD', 'KeyA') + t.steer, -1, 1);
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

// Virtueller Joystick links, Knöpfe rechts
export class TouchControls {
  constructor(root, input) {
    this.root = root;
    this.input = input;
    this.stick = root.querySelector('#stick');
    this.knob = root.querySelector('#knob');
    this.zone = root.querySelector('#stickZone');
    this.active = null;
    this.radius = 62;
    this.bindStick();
    this.bindButtons();
  }

  bindStick() {
    const z = this.zone;
    const start = (e) => {
      for (const t of e.changedTouches) {
        if (this.active !== null) break;
        this.active = t.identifier;
        this.origin = { x: t.clientX, y: t.clientY };
        this.stick.style.left = `${t.clientX}px`;
        this.stick.style.top = `${t.clientY}px`;
        this.stick.classList.add('on');
        this.move(t);
      }
      e.preventDefault();
    };
    const move = (e) => {
      for (const t of e.changedTouches) if (t.identifier === this.active) this.move(t);
      e.preventDefault();
    };
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.active) {
          this.active = null;
          this.stick.classList.remove('on');
          this.knob.style.transform = 'translate(-50%,-50%)';
          Object.assign(this.input.touch, { steer: 0, throttleStick: 0, brakeStick: 0 });
          this.syncBrake();
        }
      }
      e.preventDefault();
    };
    z.addEventListener('touchstart', start, { passive: false });
    z.addEventListener('touchmove', move, { passive: false });
    z.addEventListener('touchend', end, { passive: false });
    z.addEventListener('touchcancel', end, { passive: false });
  }

  move(t) {
    let dx = t.clientX - this.origin.x, dy = t.clientY - this.origin.y;
    const d = Math.hypot(dx, dy);
    const r = this.radius;
    if (d > r) { dx *= r / d; dy *= r / d; }
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const nx = dx / r, ny = dy / r;
    const dead = 0.12;
    const curve = (v) => (Math.abs(v) < dead ? 0 : Math.sign(v) * ((Math.abs(v) - dead) / (1 - dead)) ** 1.25);
    this.input.touch.steer = curve(nx);
    this.input.touch.throttleStick = ny < -0.45 ? 1 : 0;
    this.input.touch.brakeStick = ny > 0.55 ? 1 : 0;
    this.syncBrake();
  }

  syncBrake() {
    const t = this.input.touch;
    t.brake = Math.max(t.brakeStick || 0, t.brakeBtn || 0);
  }

  bindButtons() {
    const hold = (id, onDown, onUp) => {
      const el = this.root.querySelector(id);
      if (!el) return;
      const ids = new Set();
      el.addEventListener('touchstart', (e) => {
        for (const t of e.changedTouches) ids.add(t.identifier);
        el.classList.add('down');
        onDown();
        e.preventDefault();
      }, { passive: false });
      const up = (e) => {
        for (const t of e.changedTouches) ids.delete(t.identifier);
        if (ids.size === 0) { el.classList.remove('down'); onUp(); }
        e.preventDefault();
      };
      el.addEventListener('touchend', up, { passive: false });
      el.addEventListener('touchcancel', up, { passive: false });
    };
    const t = this.input.touch;
    hold('#btnJump', () => (t.jump = true), () => (t.jump = false));
    hold('#btnBrake', () => { t.brakeBtn = 1; this.syncBrake(); }, () => { t.brakeBtn = 0; this.syncBrake(); });
    hold('#btnBack', () => (t.flip = -1), () => (t.flip = 0));
    hold('#btnFront', () => (t.flip = 1), () => (t.flip = 0));
    hold('#btnGrab', () => (t.grab = true), () => (t.grab = false));
    hold('#btnSpinL', () => (t.spin = -1), () => (t.spin = 0));
    hold('#btnSpinR', () => (t.spin = 1), () => (t.spin = 0));
    hold('#btnTuck', () => (t.tuckBtn = 1), () => (t.tuckBtn = 0));
    hold('#btnBoost', () => (t.boost = true), () => (t.boost = false));
  }
}
