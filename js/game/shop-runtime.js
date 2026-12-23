// Shop im laufenden Spiel: Vorschau-Kamera im Shop, Spuren-Effekte beim Fahren und in der Vorschau.
// main.js ruft nur ein paar Haken auf (build, screen, rider, ride, update, resize).

import * as THREE from 'three';
import { TrailFx, trailById } from './trail-fx.js';
import { ShopCamera, endShopPreview } from '../ui/shop-ui.js';
import { SkierModel } from '../player/skier-model.js';

export class ShopRuntime {
  constructor(game) {
    this.game = game;
    this.cam = new ShopCamera();
    this.fx = null;
    this.quality = null;
    this._f = new THREE.Vector3();
    this._p = new THREE.Vector3();
  }

  // nach jedem (Neu-)Aufbau der Szene
  build(scene, q) {
    this.fx?.dispose();
    this.quality = q;
    this.fx = new TrailFx(scene, Math.round(420 * Math.max(0.5, q.particles)));
    if (this.h) this.fx.setViewport(this.h);
  }

  resize(h) {
    this.h = h;
    this.fx?.setViewport(h);
  }

  screen(id) {
    this.gearVis = undefined;
    if (id !== 'shop') endShopPreview(this.game);
  }

  // Vorschau-Modus (Charakter/Inventar/Shop). true = Kamera wurde hier gesetzt
  rider(dt) {
    const g = this.game;
    if (g.ui.current !== 'shop') return false;
    const look = g.previewLook || g.look;
    const item = g.previewItem;
    const gear = item && (item.cat === 'ski' || item.cat === 'board');
    if (this.gearVis !== !!gear) { this.gearVis = !!gear; g.gearShow.setVisible(!!gear); }
    if (gear) g.gearShow.update(dt, g.camera, g.model.root, look, SkierModel.envMap);
    else this.cam.update(dt, g.camera, g.model.root, item);
    // Spur in der Vorschau: Teilchen um die Füße, als würde er langsam fahren
    if (trailById(look.trail) && this.fx) {
      const sk = g.skier;
      sk.forward(this._f);
      this.fx.emit(dt, look.trail, sk.pos, this._f, 7, 0.8);
    }
    return true;
  }

  // während der Fahrt (nicht auf „Niedrig“)
  ride(dt, sk) {
    const id = this.game.look.trail;
    if (!this.fx || !trailById(id) || (this.quality && this.quality.particles <= 0.5)) return;
    const speed = sk.vel.length();
    if (speed < 2 || sk.state === 'crash') return;
    sk.forward(this._f);
    this._p.copy(sk.pos);
    this.fx.emit(dt, id, this._p, this._f, speed, 1);
  }

  update(dt) {
    this.fx?.update(dt);
  }
}
