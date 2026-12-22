// Werbebanner des aktiven Sponsors neben dem Start: zwei Pfosten und eine beidseitig bedruckte Plane.
import * as THREE from 'three';
import { logoCanvas } from './sponsors.js';

const texCache = new Map();

export function updateSponsorBanner(game, sp) {
  const scene = game.scene, world = game.world;
  if (game.sponsorBanner) {
    game.sponsorBanner.parent?.remove(game.sponsorBanner);
    game.sponsorBanner.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    game.sponsorBanner = null;
  }
  if (!sp || !scene || !world?.start || typeof document === 'undefined') return;
  let tex = texCache.get(sp.id);
  if (!tex) {
    const cv = logoCanvas(sp, 640, 128, { banner: true });
    if (!cv) return;
    tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    texCache.set(sp.id, tex);
  }
  const s = world.start;
  const tl = Math.hypot(s.tx, s.tz) || 1;
  const tx = s.tx / tl, tz = s.tz / tl;
  const nx = tz, nz = -tx; // quer zur Fahrtrichtung
  const side = (s.w || 20) * 0.5 + 4;
  const ahead = 32;
  const cx = s.x + tx * ahead + nx * side, cz = s.z + tz * ahead + nz * side;
  const yAt = (x, z) => (world.surface ? world.surface(x, z) : s.y);
  const bw = 7.5, bh = 1.5, H = 3.2;
  const grp = new THREE.Group();
  grp.name = 'sponsorBanner';
  const postMat = new THREE.MeshLambertMaterial({ color: '#2a2f38' });
  const postGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 8);
  let top = -Infinity;
  const feet = [-1, 1].map((k) => {
    // Pfosten an beiden Enden der Plane; die Plane schaut zum Fahrer am Start
    const px = cx + nx * k * bw * 0.5, pz = cz + nz * k * bw * 0.5;
    const y = yAt(px, pz);
    top = Math.max(top, y + H);
    return { x: px, z: pz, y };
  });
  for (const f of feet) {
    const m = new THREE.Mesh(postGeo, postMat);
    const len = top - f.y + 0.3;
    m.scale.y = len;
    m.position.set(f.x, f.y - 0.3 + len / 2, f.z);
    m.castShadow = true;
    grp.add(m);
  }
  // Vorder- und Rückseite als eigene Flächen, damit die Schrift von beiden Seiten lesbar (nicht gespiegelt) ist
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  const geo = new THREE.PlaneGeometry(bw, bh);
  for (const back of [0, 1]) {
    const plane = new THREE.Mesh(geo, mat);
    plane.position.set(cx, top - bh / 2 - 0.1, cz);
    plane.rotation.y = Math.atan2(-tx, -tz) + back * Math.PI;
    plane.castShadow = !back;
    grp.add(plane);
  }
  scene.add(grp);
  game.sponsorBanner = grp;
}
