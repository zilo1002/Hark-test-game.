// 商店 preview: a small Three.js turntable (its own canvas + renderer, created the first time
// the shop opens) showing the farmer in the chosen outfit, or a decoration model. It also renders
// the item thumbnails once (cached data URLs) with the same 3D models the game uses.
import * as THREE from '../vendor/three.module.min.js';
import * as M from './models.js';
import * as A from './animals3d.js';
import { heroStyle, WORKER_BASE, petById, isBoyCharacter } from './shop.js';

const GOLD = new THREE.MeshLambertMaterial({ color: 0xFFD23F, emissive: 0x7A5200 });
const ANIM_GEO = { hen: () => M.henGeo(), cow: () => M.cowGeo(), sheep: () => M.sheepGeo(), hive: () => M.hiveGeo() };

export class Preview {
  constructor(canvas) {
    this.cv = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, preserveDrawingBuffer: true });
    this.gl.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xFFFFFF, 0x8AB860, 2.0));
    const sun = new THREE.DirectionalLight(0xFFF4DD, 2.2); sun.position.set(30, 60, 50); this.scene.add(sun);
    this.cam = new THREE.PerspectiveCamera(30, 1, 1, 1000);
    this.stage = new THREE.Group(); this.scene.add(this.stage);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(20, 21, 3, 28), new THREE.MeshLambertMaterial({ color: 0x8ED65A }));
    disc.position.y = -1.5; this.scene.add(disc); this.disc = disc;
    this.key = ''; this.obj = null; this.thumbs = {}; this.character = 'girl'; this.showDisc = true; this.petId = null;
  }
  size(w, h) {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.gl.setPixelRatio(dpr); this.gl.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.w = w; this.h = h;
  }
  _clear() { if (this.obj) { this.stage.remove(this.obj); this.obj = null; } }
  _fitObjectView(object, fallbackLook, margin = 0.78) {
    // Frame the actual three-dimensional bounds, not the former flat sprite dimensions.
    object.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(object, true);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const aspect = Math.max(0.35, (this.w || 1) / (this.h || 1));
    const required = Math.max(size.y, size.x / aspect, size.z);
    const dist = Math.max(42, required) / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) * margin);
    return { y: center.y || fallbackLook, dist, look: center.y || fallbackLook };
  }
  // what: { kind: 'person', eq } | { kind: 'deco', id }
  show(what) {
    const key = JSON.stringify(what);
    if (key === this.key) return; this.key = key; this._clear(); this.petId = null;
    if (what.kind === 'person') {
      const personStyle = what.uni !== undefined ? { ...WORKER_BASE, ...(what.style || {}), character: what.character || 'girl', dollRole: isBoyCharacter(what.character) ? what.character : 'farmer' } : heroStyle(what.eq, what.character);
      if (what.owlCompanion) personStyle.owlCompanion = true;
      const pp = M.makePerson(personStyle); pp.blob.visible = false; this.pp = pp; this.pet = null; this.obj = pp.root;
      this.view = this._fitObjectView(pp.root, 31); this.showDisc = true;
    } else if (what.kind === 'pet' || (what.kind === 'animal' && (what.id === 'dog' || what.id === 'cat'))) {
      const p = what.kind === 'pet' ? petById(what.id) : null; this.petId = what.id;
      const kind = p ? p.pet : what.id, col = p ? p.col : (kind === 'dog' ? petById('dogShiba').col : petById('catOrange').col);
      const pp = M.makePet(kind, col); pp.blob.visible = false; this.pet = pp; this.sails = null; this.pp = null; this.obj = pp.root; pp.root.scale.setScalar(1.35);
      this.view = this._fitObjectView(pp.root, 26); this.showDisc = false;
    } else if (what.kind === 'item' || what.kind === 'animal') {
      const g = new THREE.Group();
      const ani = what.kind === 'animal' && A.makeAnimal(what.id);   // v4.4 Quaternius cow / sheep, standing in Idle
      if (ani) { ani.mixer.update(0.4); g.add(ani.root); g.updateMatrixWorld(true); }
      else { const geo = what.kind === 'item' ? M.itemGeo(what.id) : what.id === 'fish' ? M.itemGeo('fish') : ANIM_GEO[what.id](); g.add(new THREE.Mesh(geo, what.gold ? GOLD : M.vcMat())); }
      const box = new THREE.Box3().setFromObject(g, true), sz = box.getSize(new THREE.Vector3()), hgt = Math.max(sz.y, sz.x * 0.8, sz.z * 0.8);
      this.obj = g; this.pp = null; this.pet = null; this.sails = null; this.view = { y: hgt * 0.5, dist: hgt * 2.5 + 4, look: box.min.y + sz.y * 0.5 };
    } else {
      this.pet = null;
      const g = new THREE.Group(); g.add(new THREE.Mesh(M.decoGeo(what.id), M.vcMat()));
      if (what.id === 'windmill') { const s = new THREE.Mesh(M.windmillSails(), M.vcMat()); s.position.set(0, 30, 9.6); g.add(s); this.sails = s; } else this.sails = null;
      const box = new THREE.Box3().setFromObject(g), sz = box.getSize(new THREE.Vector3()), hgt = Math.max(sz.y, sz.x * 0.75);
      this.obj = g; this.pp = null; this.view = { y: hgt * 0.5, dist: hgt * 2.6 + 30, look: box.min.y + sz.y * 0.5 };
    }
    this.stage.add(this.obj);
  }
  render(t) {
    if (!this.obj) return;
    // Keep ordinary pets front-readable; the tortie model itself now carries a side-on pose.
    this.stage.rotation.y = 0.10 + Math.sin(t * 0.32) * 0.16;
    if (this.pp) M.posePerson(this.pp, { t, walk: 0, moving: false, carry: false, seed: 1 });
    if (this.pet) M.posePet(this.pet, { t, walk: 0, moving: false, sit: this.pet.kind === 'dog' });
    if (this.sails) this.sails.rotation.z = t * 1.4;
    const v = this.view;
    this.cam.position.set(0, v.look + v.dist * 0.28, v.dist); this.cam.lookAt(0, v.look, 0);
    this.disc.visible = this.showDisc;
    this.gl.render(this.scene, this.cam);
  }
  // thumbnails: hats/scarves framed on the head and shoulders, tops/feet on the whole figure
  thumb(item, character = this.character, eq = {}) {
    const cacheKey = (item.slot || item.uni) ? `${character || 'girl'}:${item.id}:${JSON.stringify(eq || {})}` : item.id;
    if (this.thumbs[cacheKey]) return this.thumbs[cacheKey];
    const ow = this.w, oh = this.h; this.size(96, 96);
    const keep = this.key; this.key = '';
    if (item.pet || item.book3d) {
      this.show(item.book3d || { kind: 'pet', id: item.id });
      if (this.pet) M.posePet(this.pet, { t: 0.4, walk: 0, moving: false, sit: this.pet.kind === 'dog' });
      const v = this.view; this.stage.rotation.y = 0.10; this.disc.visible = false;
      this.cam.position.set(0, v.look + v.dist * 0.28, v.dist); this.cam.lookAt(0, v.look, 0);
    } else if (item.uni) {
      this.show({ kind: 'person', uni: item.id, character: character || 'girl', style: { ...WORKER_BASE, ...(item.style || {}), character: character || 'girl', dollRole: isBoyCharacter(character) ? character : 'farmer' } });
      M.posePerson(this.pp, { t: 0, walk: 0, moving: false, carry: false, seed: 1 });
      this.stage.rotation.y = 0.10; this.disc.visible = true;
      const v = this.view; this.cam.position.set(0, v.look + v.dist * 0.22, v.dist); this.cam.lookAt(0, v.look, 0);
    } else if (item.slot) {
      this.show({ kind: 'person', character: character || 'girl', eq: { ...(eq || {}), [item.slot]: item.id } });
      M.posePerson(this.pp, { t: 0, walk: 0, moving: false, carry: false, seed: 1 });
      const v = this.view;
      this.stage.rotation.y = 0.10; this.disc.visible = true;
      this.cam.position.set(0, v.look + v.dist * 0.22, v.dist); this.cam.lookAt(0, v.look, 0);
    } else {
      this.show({ kind: 'deco', id: item.thumb || item.id });   // v5.0.9: a map previews its representative deco (a map has no 3D model)
      const v = this.view; this.stage.rotation.y = 0.5; this.disc.visible = false;
      this.cam.position.set(0, v.look + v.dist * 0.3, v.dist * 0.85); this.cam.lookAt(0, v.look, 0);
    }
    this.gl.render(this.scene, this.cam);
    const url = this.cv.toDataURL('image/png');
    this.thumbs[cacheKey] = url;
    this.key = ''; this._clear(); if (ow) this.size(ow, oh); this.keyRestore = keep;
    return url;
  }
}

// 图鉴 thumbnails: { kind: 'item' | 'gold' | 'animal', id }
Preview.prototype.bookThumb = function (kind, id) {
  const what = kind === 'gold' ? { kind: 'item', id, gold: true } : kind === 'item' ? { kind: 'item', id } : { kind: 'animal', id };
  return this.thumb({ id: `book:${kind}:${id}`, book3d: what });
};
