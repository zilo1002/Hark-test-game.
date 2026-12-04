// 商店 preview: a small Three.js turntable (its own canvas + renderer, created the first time
// the shop opens) showing the farmer in the chosen outfit, or a decoration model. It also renders
// the item thumbnails once (cached data URLs) with the same 3D models the game uses.
// 6.4.7: thumbnails render on a dedicated offscreen canvas — they no longer resize/clear the
// big preview's canvas; blank captures are rejected instead of cached and the fill retries
// failed items, so shop thumbnails can't stay empty.
import * as THREE from '../vendor/three.module.min.js';
import * as M from './models.js';
import * as A from './animals3d.js';
import { heroStyle, WORKER_BASE, petById, isBoyCharacter } from './shop.js';

const GOLD = new THREE.MeshLambertMaterial({ color: 0xFFD23F, emissive: 0x7A5200 });
const ANIM_GEO = { hen: () => M.henGeo(), cow: () => M.cowGeo(), sheep: () => M.sheepGeo(), hive: () => M.hiveGeo() };

// Shared offscreen thumbnail renderer: one extra WebGL context for the whole session,
// kept apart from the big shop previews so captures never fight the turntable.
let _thumbCtx = null;
function thumbCtx() {
  if (_thumbCtx) return _thumbCtx;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 144;
  const gl = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1); gl.setSize(144, 144, false);
  gl.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xFFFFFF, 0x8AB860, 2.0));
  const sun = new THREE.DirectionalLight(0xFFF4DD, 2.2); sun.position.set(30, 60, 50); scene.add(sun);
  const cam = new THREE.PerspectiveCamera(30, 1, 1, 1000);
  const stage = new THREE.Group(); scene.add(stage);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(20, 21, 3, 28), new THREE.MeshLambertMaterial({ color: 0x8ED65A }));
  disc.position.y = -1.5; scene.add(disc);
  _thumbCtx = { cv, gl, scene, cam, stage, disc };
  return _thumbCtx;
}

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
  _fitObjectView(object, fallbackLook, margin = 0.78, aspect = (this.w || 1) / (this.h || 1)) {
    // Frame the actual three-dimensional bounds, not the former flat sprite dimensions.
    object.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(object, true);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const a = Math.max(0.35, aspect);
    const required = Math.max(size.y, size.x / a, size.z);
    const dist = Math.max(42, required) / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) * margin);
    return { y: center.y || fallbackLook, dist, look: center.y || fallbackLook };
  }
  // Build the object + framing for a view spec, without touching the display stage.
  // what: { kind: 'person', eq } | { kind: 'deco', id } | { kind: 'pet'|'item'|'animal', id }
  _build(what, aspect) {
    const out = { obj: null, pp: null, pet: null, sails: null, showDisc: true, petId: null, view: null };
    if (what.kind === 'person') {
      const personStyle = what.uni !== undefined ? { ...WORKER_BASE, ...(what.style || {}), character: what.character || 'girl', dollRole: isBoyCharacter(what.character) ? what.character : 'farmer' } : heroStyle(what.eq, what.character);
      if (what.owlCompanion) personStyle.owlCompanion = true;
      const pp = M.makePerson(personStyle); pp.blob.visible = false; out.pp = pp; out.obj = pp.root;
      out.view = this._fitObjectView(pp.root, 31, 0.58, aspect); out.showDisc = true;   // 6.5.0: tighter margin — the whole figure (head to feet) stays in frame with a margin on every side
    } else if (what.kind === 'pet' || (what.kind === 'animal' && (what.id === 'dog' || what.id === 'cat'))) {
      const p = what.kind === 'pet' ? petById(what.id) : null; out.petId = what.id;
      const kind = p ? p.pet : what.id, col = p ? p.col : (kind === 'dog' ? petById('dogShiba').col : petById('catOrange').col);
      const pp = M.makePet(kind, col); pp.blob.visible = false; out.pet = pp; out.obj = pp.root; pp.root.scale.setScalar(1.35);
      out.view = this._fitObjectView(pp.root, 26, 0.78, aspect); out.showDisc = false;
    } else if (what.kind === 'item' || what.kind === 'animal') {
      const g = new THREE.Group();
      const ani = what.kind === 'animal' && A.makeAnimal(what.id);   // v4.4 Quaternius cow / sheep, standing in Idle
      if (ani) { ani.mixer.update(0.4); g.add(ani.root); g.updateMatrixWorld(true); }
      else { const geo = what.kind === 'item' ? M.itemGeo(what.id) : what.id === 'fish' ? M.itemGeo('fish') : ANIM_GEO[what.id](); g.add(new THREE.Mesh(geo, what.gold ? GOLD : M.vcMat())); }
      const box = new THREE.Box3().setFromObject(g, true), sz = box.getSize(new THREE.Vector3()), hgt = Math.max(sz.y, sz.x * 0.8, sz.z * 0.8);
      out.obj = g; out.view = { y: hgt * 0.5, dist: hgt * 2.5 + 4, look: box.min.y + sz.y * 0.5 };
    } else {
      const g = new THREE.Group(); g.add(new THREE.Mesh(M.decoGeo(what.id), M.vcMat()));
      if (what.id === 'windmill') { const s = new THREE.Mesh(M.windmillSails(), M.vcMat()); s.position.set(0, 30, 9.6); g.add(s); out.sails = s; }
      const box = new THREE.Box3().setFromObject(g), sz = box.getSize(new THREE.Vector3()), hgt = Math.max(sz.y, sz.x * 0.75);
      out.obj = g; out.view = { y: hgt * 0.5, dist: hgt * 2.6 + 30, look: box.min.y + sz.y * 0.5 };
    }
    return out;
  }
  // what: { kind: 'person', eq } | { kind: 'deco', id }
  show(what) {
    const key = JSON.stringify(what);
    if (key === this.key) return; this.key = key; this._clear(); this.petId = null;
    const v = this._build(what);
    this.obj = v.obj; this.pp = v.pp; this.pet = v.pet; this.sails = v.sails;
    this.view = v.view; this.showDisc = v.showDisc; this.petId = v.petId;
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
  // reject blank captures (nothing rendered / context hiccup): the body band (middle of
  // the frame) must hold content — a lone ground disc sits at the bottom only.
  _captureOK(renderer) {
    const gl = renderer.getContext ? renderer.getContext() : renderer;
    const w = gl.canvas.width, h = gl.canvas.height;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let all = 0, mid = 0, midN = 0;
    const y0 = Math.floor(h * 0.30), y1 = Math.ceil(h * 0.72);
    for (let y = 0; y < h; y++) {
      const inMid = y >= y0 && y <= y1, row = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (px[row + x * 4 + 3] > 24) { all++; if (inMid) mid++; }
        if (inMid) midN++;
      }
    }
    return all > w * h * 0.01 && mid > midN * 0.03;   // 阈值放宽：星星灯这类稀疏装饰中带只有 ~5% 像素，地面盘子则是 0%
  }
  // thumbnails: hats/scarves framed on the head and shoulders, tops/feet on the whole figure.
  // Renders on the dedicated offscreen canvas so the big preview is never disturbed;
  // a blank capture returns '' and is never cached (the fill retries it).
  thumb(item, character = this.character, eq = {}) {
    const cacheKey = (item.slot || item.uni) ? `${character || 'girl'}:${item.id}:${JSON.stringify(eq || {})}` : item.id;
    if (this.thumbs[cacheKey]) return this.thumbs[cacheKey];
    let what, discOn, camY, camZ, rotY;
    if (item.pet || item.book3d) {
      what = item.book3d || { kind: 'pet', id: item.id }; discOn = false; camY = 0.28; camZ = 1; rotY = 0.10;
    } else if (item.uni) {
      what = { kind: 'person', uni: item.id, character: character || 'girl', style: { ...WORKER_BASE, ...(item.style || {}), character: character || 'girl', dollRole: isBoyCharacter(character) ? character : 'farmer' } }; discOn = true; camY = 0.22; camZ = 1; rotY = 0.10;
    } else if (item.slot) {
      what = { kind: 'person', character: character || 'girl', eq: { ...(eq || {}), [item.slot]: item.id } }; discOn = true; camY = 0.22; camZ = 1; rotY = 0.10;
    } else {
      what = { kind: 'deco', id: item.thumb || item.id }; discOn = false; camY = 0.30; camZ = 0.85; rotY = 0.5;   // v5.0.9: a map previews its representative deco (a map has no 3D model)
    }
    const T = thumbCtx();
    const v = this._build(what, 1);
    T.stage.add(v.obj);
    if (v.pet) M.posePet(v.pet, { t: 0.4, walk: 0, moving: false, sit: v.pet.kind === 'dog' });
    if (v.pp) M.posePerson(v.pp, { t: 0, walk: 0, moving: false, carry: false, seed: 1 });
    const vw = v.view;
    T.stage.rotation.y = rotY; T.disc.visible = discOn;
    T.cam.position.set(0, vw.look + vw.dist * camY, vw.dist * camZ); T.cam.lookAt(0, vw.look, 0);
    T.gl.render(T.scene, T.cam);
    let url = '';
    if (this._captureOK(T.gl)) url = T.cv.toDataURL('image/png');
    T.stage.remove(v.obj);
    if (url) this.thumbs[cacheKey] = url;
    return url;
  }
}

// 图鉴 thumbnails: { kind: 'item' | 'gold' | 'animal', id }
Preview.prototype.bookThumb = function (kind, id) {
  const what = kind === 'gold' ? { kind: 'item', id, gold: true } : kind === 'item' ? { kind: 'item', id } : { kind: 'animal', id };
  return this.thumb({ id: `book:${kind}:${id}`, book3d: what });
};
