'use strict';
/* GORA Playground (VR only): Gorilla Tag style free-roam test.
   Rig: assets/GORA_Rig.glb. Needs HTTPS (GitHub Pages) for VR, mic and voice. */
(() => {
const ASSETS = {
  rig: 'assets/GORA_Rig.glb',
  sfx: { grass: 'assets/sfx/Grass.mp3', wood: 'assets/sfx/Wood_Hit.mp3', stone: 'assets/sfx/ConcreteStone_Hit.mp3', metal: 'assets/sfx/Metal_Hit.mp3',
    wound: 'assets/sfx/BloodWound.mp3', limb: 'assets/sfx/Limb_comes_off.mp3', major: 'assets/sfx/Major_Part_Comes_off.mp3' }
};
const THREE_URLS = ['https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', 'https://unpkg.com/three@0.128.0/build/three.min.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js'];
const PEER_URLS = ['https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js', 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
const BASE_SCALE = 0.62;   // real metres -> game metres at Height 100%
const MAX_PLAYERS = 10;
const ROOM_PREFIX = 'gora-playground-v1-';
const SPAWN = { x: 0, z: 1.5 };
const COLORS = ['#6b8a99', '#8a5a3c', '#3a3a3a', '#d8d0c4', '#7a4fa0', '#3f8f5a', '#b84a3a', '#d9a23a'];

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const msg = s => { $('msg').textContent = s; };

// ---------- settings (saved on this headset) ----------
const DEF = { height: 1, arm: 1, master: 0.9, voice: 1, sfx: 0.9, mic: false, sens: 1, turn: 'snap', color: COLORS[0], name: '' };
const S = Object.assign({}, DEF);
try { Object.assign(S, JSON.parse(localStorage.getItem('goraPlaySettings') || '{}')); } catch (e) {}
function randName() {
  const a = ['MONKE', 'GORA', 'BANANA', 'VINE', 'STOMP', 'JUNGLE', 'APE', 'BONK'];
  return a[Math.floor(Math.random() * a.length)] + Math.floor(Math.random() * 900 + 100);
}
if (!S.name) S.name = randName();
if (!COLORS.includes(S.color)) S.color = COLORS[0];
function saveSettings() { try { localStorage.setItem('goraPlaySettings', JSON.stringify(S)); } catch (e) {} }
const ROOM = (decodeURIComponent(location.hash.slice(1)) || 'public').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'public';

// ---------- loading progress ----------
const PROG = { three: 0, rig: 0, sfx: 0, net: 0 };
const progress = () => PROG.three * 0.1 + PROG.rig * 0.6 + PROG.sfx * 0.15 + PROG.net * 0.15;
let loadText = 'Loading…', pageLocked = false;
function setLoad(text) { loadText = text; if (!pageLocked) msg(text); $('fill').style.width = Math.round(progress() * 100) + '%'; }

function loadScript(urls) {
  return new Promise((res, rej) => {
    let i = 0;
    const next = () => {
      if (i >= urls.length) return rej(new Error('could not load ' + urls[0]));
      const s = document.createElement('script');
      s.src = urls[i++]; s.crossOrigin = 'anonymous';
      s.onload = () => res(); s.onerror = () => { s.remove(); next(); };
      document.head.appendChild(s);
    };
    next();
  });
}
async function fetchProgress(url, onp, guess) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const total = +r.headers.get('content-length') || guess;
  if (!r.body || !r.body.getReader) { const b = await r.arrayBuffer(); onp(1); return b; }
  const rd = r.body.getReader(), chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    chunks.push(value); got += value.length; onp(Math.min(0.99, got / total));
  }
  const out = new Uint8Array(got); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  onp(1);
  return out.buffer;
}

setLoad('Loading engine…');
loadScript(THREE_URLS).then(() => { PROG.three = 1; main(); }).catch(e => msg('Could not load the 3D engine. Check your internet and reload.'));

async function main() {
const T = THREE;
const V3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const tmpV = V3(), tmpV2 = V3(), tmpV3 = V3(), tmpQ = new T.Quaternion(), tmpQ2 = new T.Quaternion();
const Y = V3(0, 1, 0);
const Net = { peer: null, isHost: false, conns: new Map(), hostConn: null, id: null, calls: new Map(), state: 'Offline', timer: 0, gen: 0, ready: false };
const remotes = new Map();

// ---------- renderer ----------
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.outputEncoding = T.sRGBEncoding;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
if (renderer.xr.setFoveation) renderer.xr.setFoveation(1);
document.body.appendChild(renderer.domElement);

const scene = new T.Scene();
scene.background = new T.Color(0x9fd3e6);
scene.fog = new T.Fog(0xa9d6e2, 40, 260);
const camera = new T.PerspectiveCamera(75, innerWidth / innerHeight, 0.03, 600);
camera.layers.enable(5);
const rig = new T.Group();
rig.add(camera);
scene.add(rig);
scene.add(new T.HemisphereLight(0xdff3ff, 0x4a5a32, 0.85));
const sun = new T.DirectionalLight(0xfff1d6, 1.0);
sun.position.set(12, 20, 8);
scene.add(sun);

// ---------- world ----------
const colliders = [];
const TOWER = { x: 0, z: -22, h: 100 };
function terrainH(x, z) {
  const r = Math.hypot(x, z), f = smooth(6, 13, r) * smooth(8, 13, Math.hypot(x - TOWER.x, z - TOWER.z));
  let h = (Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.9 + Math.sin(x * 0.29 + 1.3) * Math.sin(z * 0.23 + 0.4) * 0.45 + 0.2) * f;
  return h + Math.max(0, r - 27) ** 2 * 0.12 * smooth(8, 13, Math.hypot(x - TOWER.x, z - TOWER.z));
}
{
  const g = new T.PlaneGeometry(90, 90, 120, 120);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, col = [];
  const c1 = new T.Color(0x4f8f3a), c2 = new T.Color(0x77a94a), c3 = new T.Color(0x8a7b55), c = new T.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, terrainH(x, z));
    c.copy(c1).lerp(c2, (Math.sin(x * 1.7) * Math.sin(z * 1.3) + Math.sin(x * 0.5 + z * 0.7)) * 0.25 + 0.5);
    if (Math.hypot(x, z) < 4.2) c.lerp(c3, 0.35);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  scene.add(new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true })));
}
const MAT = {
  wood: new T.MeshLambertMaterial({ color: 0x8a5a34 }),
  plank: new T.MeshLambertMaterial({ color: 0xa8743f }),
  stone: new T.MeshLambertMaterial({ color: 0x8d9290, flatShading: true }),
  metal: new T.MeshStandardMaterial({ color: 0xb8c2c8, metalness: 0.8, roughness: 0.35 }),
  leaf: new T.MeshLambertMaterial({ color: 0x3f7f35, flatShading: true }),
  leaf2: new T.MeshLambertMaterial({ color: 0x4f9440, flatShading: true })
};
function box(cx, cy, cz, sx, sy, sz, surf, mat) {
  colliders.push({ c: V3(cx, cy, cz), h: V3(sx / 2, sy / 2, sz / 2), surf });
  const m = new T.Mesh(new T.BoxGeometry(sx, sy, sz), mat || MAT[surf]);
  m.position.set(cx, cy, cz);
  scene.add(m);
  return m;
}
[[9, -7], [-10, -5], [13, 6], [-14, 9], [4, 14], [-5, -16], [18, -14], [-19, -12], [20, 15], [-3, 21], [24, 0], [-23, 2]].forEach(([x, z], i) => {
  const g = terrainH(x, z), H = 6 + (i % 3) * 1.5;
  box(x, g + H / 2 - 0.3, z, 0.7, H, 0.7, 'wood');
  box(x + (i % 2 ? 1.1 : -1.1), g + H * 0.55, z, 1.6, 0.25, 0.3, 'wood');
  const s = 3.2 + (i % 2);
  colliders.push({ c: V3(x, g + H + 0.6, z), h: V3(s * 0.55, s * 0.45, s * 0.55), surf: 'grass' });
  const leaf = new T.Mesh(new T.IcosahedronGeometry(s * 0.75, 1), i % 2 ? MAT.leaf : MAT.leaf2);
  leaf.position.set(x, g + H + 0.6, z); leaf.scale.y = 0.75;
  scene.add(leaf);
});
[[6, 3, 1.6, 1.1, 1.8], [-7, 4, 2.2, 1.6, 1.4], [-3, 9, 1.2, 0.8, 1.2], [11, -1, 2.6, 2.2, 2.0], [-12, -9, 3, 1.4, 2.2], [2, -11, 1.4, 1.0, 1.0]].forEach(([x, z, sx, sy, sz]) => {
  box(x, terrainH(x, z) + sy / 2 - 0.15, z, sx, sy, sz, 'stone');
});
{ // treehouse
  const px = -8, pz = 13, g = terrainH(px, pz), top = g + 3;
  [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]].forEach(([dx, dz]) => box(px + dx, (top + g) / 2, pz + dz, 0.4, top - g, 0.4, 'wood'));
  box(px, top, pz, 6, 0.25, 6, 'wood', MAT.plank);
  box(px - 2.95, top + 0.5, pz, 0.12, 1, 6, 'wood', MAT.plank);
  box(px, top + 0.5, pz + 2.95, 6, 1, 0.12, 'wood', MAT.plank);
  for (let k = 0; k < 6; k++) box(px + 3.5 + k * 0.7, g + 0.25 + (5 - k) * 0.48, pz - 2, 0.7, 0.25, 1.4, 'wood', MAT.plank);
}
{ // metal monkey bars + crate
  const mx = 9, mz = 9, g = terrainH(mx, mz), top = g + 2.3;
  [[-2, -0.6], [2, -0.6], [-2, 0.6], [2, 0.6]].forEach(([dx, dz]) => box(mx + dx, (top + g) / 2, mz + dz, 0.12, top - g, 0.12, 'metal'));
  box(mx, top, mz - 0.6, 4.1, 0.1, 0.1, 'metal'); box(mx, top, mz + 0.6, 4.1, 0.1, 0.1, 'metal');
  for (let k = 0; k < 8; k++) box(mx - 1.75 + k * 0.5, top + 0.02, mz, 0.08, 0.08, 1.2, 'metal');
  box(-14, terrainH(-14, 0) + 0.6, 0, 3, 1.2, 1.5, 'metal');
}
for (let k = 0; k < 28; k++) { // stone ring wall
  const a = k / 28 * Math.PI * 2, x = Math.cos(a) * 31, z = Math.sin(a) * 31;
  box(x, terrainH(x, z) + 2, z, 3.6, 6, 3.6, 'stone');
}
const MIRROR_Z = -4.5;
box(0, 1.5, MIRROR_Z - 0.3, 4.2, 3, 0.4, 'stone');
box(-2.6, 1.6, MIRROR_Z - 0.1, 0.8, 3.2, 0.8, 'stone');
box(2.6, 1.6, MIRROR_Z - 0.1, 0.8, 3.2, 0.8, 'stone');
{ // sky
  const g = new T.SphereGeometry(450, 24, 12), col = [], p = g.attributes.position;
  const top = new T.Color(0x5aa7d8), hor = new T.Color(0xcfe9ef), c = new T.Color();
  for (let i = 0; i < p.count; i++) { c.copy(hor).lerp(top, clamp(p.getY(i) / 250, 0, 1)); col.push(c.r, c.g, c.b); }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  scene.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false })));
}
function textPlane(w, h, cw, ch, draw) {
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding;
  const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: tex, transparent: true }));
  m.userData.redraw = (...a) => { draw(cv.getContext('2d'), cw, ch, ...a); tex.needsUpdate = true; };
  m.userData.redraw();
  return m;
}
// ---- drop tower: ledges at 20 / 30 / 50 / 80 m and the 100 m top, teleport pads at the base ----
const LEDGES = [
  { h: 20.5, d: [1, 0], label: '20 m', note: '30 dmg + ragdoll' },
  { h: 30.5, d: [0, 1], label: '30 m', note: '30 dmg · 10% lose a hand' },
  { h: 50.5, d: [-1, 0], label: '50 m', note: '70 dmg · 20% lose a hand' },
  { h: 80.5, d: [0, -1], label: '80 m', note: 'DEATH · 40% lose a hand' },
  { h: 100.3, d: null, label: '100 m', note: 'DEATH' }
];
{
  const TX = TOWER.x, TZ = TOWER.z, H = TOWER.h;
  box(TX, H / 2, TZ, 3, H, 3, 'stone');
  const band = new T.MeshLambertMaterial({ color: 0x6d7270 });
  for (let y = 10; y < H; y += 10) { const m = new T.Mesh(new T.BoxGeometry(3.08, 0.25, 3.08), band); m.position.set(TX, y, TZ); scene.add(m); }
  box(TX, H + 0.15, TZ, 5, 0.3, 5, 'wood', MAT.plank);
  LEDGES.forEach(L => {
    const sign = textPlane(1.6, 0.7, 512, 224, (x, w, h) => {
      x.fillStyle = '#20130b'; x.fillRect(0, 0, w, h);
      x.fillStyle = L.h > 75 ? '#ff6b5b' : '#ffd88a'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '900 96px system-ui,sans-serif'; x.fillText(L.label, w / 2, 80);
      x.fillStyle = '#f2e6d0'; x.font = 'bold 34px system-ui,sans-serif'; x.fillText(L.note, w / 2, 172);
    });
    if (!L.d) { sign.position.set(TX, H + 1.4, TZ + 2.4); scene.add(sign); return; }
    const [dx, dz] = L.d;
    box(TX + dx * 3, L.h - 0.15, TZ + dz * 3, dx ? 3 : 2.4, 0.3, dz ? 3 : 2.4, 'wood', MAT.plank);
    sign.position.set(TX + dx * 1.53, L.h + 1.5, TZ + dz * 1.53); sign.rotation.y = Math.atan2(dx, dz);
    scene.add(sign);
  });
  // teleport pads: touch one with a hand to go to that height
  LEDGES.forEach((L, i) => {
    const px = 4.5 + i * 1.15, pz = -15.5;
    const m = box(px, 0.06, pz, 0.9, 0.12, 0.9, 'metal', new T.MeshStandardMaterial({ color: 0x2b2f33, emissive: L.h > 75 ? 0x8a1010 : 0x1f6a2a, roughness: 0.5 }));
    colliders[colliders.length - 1].pad = L;
    const tag = textPlane(0.9, 0.45, 256, 128, (x, w, h) => {
      x.fillStyle = 'rgba(15,20,18,.9)'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 54px system-ui'; x.fillText(L.label, w / 2, 52);
      x.fillStyle = '#b9c9c1'; x.font = '24px system-ui'; x.fillText('touch pad', w / 2, 102);
    });
    tag.position.set(px, 0.75, pz - 0.5); scene.add(tag);
    box(px, 0.25, pz - 0.52, 0.06, 0.5, 0.06, 'wood');
  });
}
{ // how-to sign beside the mirror
  box(-3.9, 0.7, -3.2, 0.12, 1.4, 0.12, 'wood');
  const sign = textPlane(1.3, 0.75, 520, 300, (x, w, h) => {
    x.fillStyle = '#5a3a22'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#3b2615'; x.lineWidth = 14; x.strokeRect(7, 7, w - 14, h - 14);
    x.fillStyle = '#fff3dc'; x.textAlign = 'center'; x.font = 'bold 40px system-ui,sans-serif';
    x.fillText('CLICK LEFT STICK', w / 2, 80); x.fillText('= SETTINGS', w / 2, 128);
    x.font = '30px system-ui,sans-serif'; x.fillStyle = '#e8d6b8';
    x.fillText('Y = mic on / off', w / 2, 180); x.fillText('Right stick = turn', w / 2, 220);
    x.fillText('Faces: Settings > Expressions', w / 2, 260);
  });
  sign.position.set(-3.9, 1.65, -3.12); sign.rotation.y = 0.45;
  scene.add(sign);
}

// ---------- physics distance field ----------
const SD = { d: 0, n: V3(), surf: 'grass', col: null };
function sdScene(p, r) {
  const e = 0.05, h = terrainH(p.x, p.z);
  SD.n.set(-(terrainH(p.x + e, p.z) - terrainH(p.x - e, p.z)) / (2 * e), 1, -(terrainH(p.x, p.z + e) - terrainH(p.x, p.z - e)) / (2 * e)).normalize();
  SD.d = (p.y - h) * SD.n.y; SD.surf = 'grass'; SD.col = null;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const dx = p.x - b.c.x, dy = p.y - b.c.y, dz = p.z - b.c.z;
    const qx = Math.abs(dx) - b.h.x, qy = Math.abs(dy) - b.h.y, qz = Math.abs(dz) - b.h.z;
    if (qx > SD.d + r || qy > SD.d + r || qz > SD.d + r) continue;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0), out = Math.hypot(ox, oy, oz);
    const d = out + Math.min(Math.max(qx, qy, qz), 0);
    if (d < SD.d) {
      SD.d = d; SD.surf = b.surf; SD.col = b;
      if (out > 0) SD.n.set(ox * Math.sign(dx), oy * Math.sign(dy), oz * Math.sign(dz)).normalize();
      else if (qx >= qy && qx >= qz) SD.n.set(Math.sign(dx) || 1, 0, 0);
      else if (qy >= qz) SD.n.set(0, Math.sign(dy) || 1, 0);
      else SD.n.set(0, 0, Math.sign(dz) || 1);
    }
  }
  SD.d -= r;
  return SD;
}

// ---------- mirror ----------
function makeMirror(w, h) {
  const rt = new T.WebGLRenderTarget(1024, 1024);
  const texM = new T.Matrix4();
  const mat = new T.ShaderMaterial({
    uniforms: { tDiffuse: { value: rt.texture }, textureMatrix: { value: texM } },
    vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; void main(){ vUv = textureMatrix * vec4(position,1.0); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec4 vUv; void main(){ vec4 b = texture2DProj(tDiffuse, vUv); gl_FragColor = vec4(b.rgb*vec3(0.93,0.97,1.0),1.0);\n#include <encodings_fragment>\n}'
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), mat);
  const vcam = new T.PerspectiveCamera();
  vcam.layers.mask = (1 << 0) | (1 << 3);
  const plane = new T.Plane(), n = V3(), mPos = V3(), cPos = V3(), rot = new T.Matrix4(), look = V3(), view = V3(), target = V3(), q = new T.Vector4(), clip = new T.Vector4();
  mesh.onBeforeRender = (rend, sc, cam) => {
    mPos.setFromMatrixPosition(mesh.matrixWorld);
    cPos.setFromMatrixPosition(cam.matrixWorld);
    rot.extractRotation(mesh.matrixWorld);
    n.set(0, 0, 1).applyMatrix4(rot);
    view.subVectors(mPos, cPos);
    if (view.dot(n) > 0 || view.length() > 30) return;
    view.reflect(n).negate().add(mPos);
    rot.extractRotation(cam.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rot).add(cPos);
    target.subVectors(mPos, look).reflect(n).negate().add(mPos);
    vcam.position.copy(view);
    vcam.up.set(0, 1, 0).applyMatrix4(rot).reflect(n);
    vcam.lookAt(target);
    vcam.far = cam.far;
    vcam.updateMatrixWorld();
    vcam.projectionMatrix.copy(cam.projectionMatrix);
    texM.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    texM.multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse).multiply(mesh.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(n, mPos).applyMatrix4(vcam.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = vcam.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + pm[8]) / pm[0]; q.y = (Math.sign(clip.y) + pm[9]) / pm[5]; q.z = -1; q.w = (1 + pm[10]) / pm[14];
    clip.multiplyScalar(2 / clip.dot(q));
    pm[2] = clip.x; pm[6] = clip.y; pm[10] = clip.z + 1; pm[14] = clip.w;
    mesh.visible = false;
    const curRT = rend.getRenderTarget(), xrOn = rend.xr.enabled;
    rend.xr.enabled = false;
    rend.setRenderTarget(rt);
    rend.state.buffers.depth.setMask(true);
    if (rend.autoClear === false) rend.clear();
    rend.render(sc, vcam);
    rend.xr.enabled = xrOn;
    rend.setRenderTarget(curRT);
    if (cam.viewport !== undefined) rend.state.viewport(cam.viewport);
    mesh.visible = true;
  };
  return mesh;
}
const mirror = makeMirror(3.2, 2.4);
mirror.position.set(0, 1.45, MIRROR_Z - 0.09);
scene.add(mirror);
{
  const fm = new T.MeshLambertMaterial({ color: 0x3b2a1c });
  [[0, 2.7, 3.5, 0.12], [0, 0.2, 3.5, 0.12], [-1.68, 1.45, 0.12, 2.6], [1.68, 1.45, 0.12, 2.6]].forEach(([x, y, w, h]) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, 0.1), fm); m.position.set(x, y, MIRROR_Z - 0.07); scene.add(m);
  });
}

// ---------- GLB (core three only) ----------
function parseGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a GLB');
  let off = 12, json = null, bin = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), st = off + 8;
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, st, len)));
    else if (type === 0x004E4942) bin = buf.slice(st, st + len);
    off = st + len;
  }
  return { json, bin };
}
function accessor(g, i) {
  const a = g.json.accessors[i], bv = g.json.bufferViews[a.bufferView];
  const C = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type];
  const es = C.BYTES_PER_ELEMENT, base = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || n * es;
  let arr;
  if (stride === n * es) arr = new C(g.bin.slice(base, base + a.count * n * es));
  else {
    arr = new C(a.count * n);
    for (let k = 0; k < a.count; k++) { const el = new C(g.bin.slice(base + k * stride, base + k * stride + n * es)); for (let j = 0; j < n; j++) arr[k * n + j] = el[j]; }
  }
  if (a.normalized && C !== Float32Array) {
    const div = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType];
    const f = new Float32Array(arr.length); for (let k = 0; k < arr.length; k++) f[k] = arr[k] / div; arr = f;
  }
  return arr;
}
const loadImg = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
async function buildTemplate(g) {
  const J = g.json;
  const texs = await Promise.all((J.textures || []).map(async t => {
    const im = J.images[t.source], bv = J.bufferViews[im.bufferView];
    const blob = new Blob([g.bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)], { type: im.mimeType });
    const tx = new T.Texture(await loadImg(URL.createObjectURL(blob)));
    tx.flipY = false; tx.encoding = T.sRGBEncoding; tx.wrapS = tx.wrapT = T.RepeatWrapping; tx.needsUpdate = true;
    return tx;
  }));
  const mats = J.materials.map(m => {
    const p = m.pbrMetallicRoughness || {}, f = p.baseColorFactor || [1, 1, 1, 1];
    const mat = new T.MeshStandardMaterial({ color: new T.Color(f[0], f[1], f[2]), roughness: p.roughnessFactor ?? 1, metalness: p.metallicFactor ?? 0, skinning: true });
    if (p.baseColorTexture) mat.map = texs[p.baseColorTexture.index];
    if (m.doubleSided) mat.side = T.DoubleSide;
    mat.name = m.name || '';
    return mat;
  });
  const meshNode = J.nodes.findIndex(n => n.mesh !== undefined && n.skin !== undefined);
  const skin = J.skins[J.nodes[meshNode].skin];
  const prims = J.meshes[J.nodes[meshNode].mesh].primitives.map(p => {
    const A = p.attributes, geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(accessor(g, A.POSITION), 3));
    if (A.NORMAL !== undefined) geo.setAttribute('normal', new T.BufferAttribute(accessor(g, A.NORMAL), 3));
    if (A.TEXCOORD_0 !== undefined) geo.setAttribute('uv', new T.BufferAttribute(accessor(g, A.TEXCOORD_0), 2));
    let ji = accessor(g, A.JOINTS_0); if (ji instanceof Uint8Array) ji = new Uint16Array(ji);
    geo.setAttribute('skinIndex', new T.BufferAttribute(ji, 4));
    geo.setAttribute('skinWeight', new T.BufferAttribute(accessor(g, A.WEIGHTS_0), 4));
    if (p.indices !== undefined) geo.setIndex(new T.BufferAttribute(accessor(g, p.indices), 1));
    if (A.NORMAL === undefined) geo.computeVertexNormals();
    return { geo, mat: p.material ?? 0 };
  });
  const eye = V3(); let ec = 0;
  prims.forEach(pr => { if (/^eye/i.test(mats[pr.mat].name)) { pr.geo.computeBoundingBox(); eye.add(pr.geo.boundingBox.getCenter(V3())); ec++; } });
  if (ec) eye.divideScalar(ec); else eye.set(0, 1.0, -0.11);
  const box = re => { const b = new T.Box3(); let hit = false; prims.forEach(pr => { if (re.test(mats[pr.mat].name)) { pr.geo.computeBoundingBox(); b.union(pr.geo.boundingBox); hit = true; } }); return hit ? b : null; };
  const eyes = [/^eye left/i, /^eye right/i].map(box).filter(Boolean).map(b => ({ c: b.getCenter(V3()), h: b.getSize(V3()).multiplyScalar(0.5) }));
  const mouth = box(/^mouth/i);
  // some exporters write the inverse bind matrices row-major (GORA_Rig.glb does); glTF wants column-major, so fix them
  const ibm = accessor(g, skin.inverseBindMatrices);
  for (let o = 0; o + 16 <= ibm.length; o += 16) {
    const rowMajor = Math.abs(ibm[o + 3]) + Math.abs(ibm[o + 7]) + Math.abs(ibm[o + 11]) > 1e-4 && Math.abs(ibm[o + 12]) + Math.abs(ibm[o + 13]) + Math.abs(ibm[o + 14]) < 1e-6;
    if (rowMajor) for (let r = 0; r < 4; r++) for (let c = r + 1; c < 4; c++) { const t = ibm[o + r * 4 + c]; ibm[o + r * 4 + c] = ibm[o + c * 4 + r]; ibm[o + c * 4 + r] = t; }
  }
  // hand pieces in hand-bone space (vertices mostly weighted to the hand/fingers), used when a hand comes off
  const parentOf = []; J.nodes.forEach((n, i) => (n.children || []).forEach(c => { parentOf[c] = i; }));
  const nodeW = [];
  const nw = i => nodeW[i] || (nodeW[i] = (() => { const n = J.nodes[i]; const m = new T.Matrix4().compose(V3().fromArray(n.translation || [0, 0, 0]), new T.Quaternion().fromArray(n.rotation || [0, 0, 0, 1]), V3().fromArray(n.scale || [1, 1, 1])); return parentOf[i] !== undefined ? nw(parentOf[i]).clone().multiply(m) : m; })());
  const jointNames = skin.joints.map(j => J.nodes[j].name || '');
  const handGeo = {};
  for (const key of ['R', 'L']) {
    const B = BN[key], hi = J.nodes.findIndex(n => n.name === B.hand);
    if (hi < 0) continue;
    const inv = nw(hi).clone().invert(), nrm = new T.Matrix3().getNormalMatrix(inv);
    const chain = new Set(jointNames.map((n, k) => (n.startsWith(B.pre) && /Hand|Thumb|Index|Middle/.test(n)) ? k : -1).filter(k => k >= 0));
    const parts = [], cen = V3(); let cn = 0;
    prims.forEach(pr => {
      if (!/fur|face|hand/i.test(mats[pr.mat].name) || !pr.geo.index) return;
      const A = pr.geo.attributes, P = A.position, Jn = A.skinIndex, Wt = A.skinWeight, N = A.normal, UV = A.uv;
      const map = new Int32Array(P.count).fill(-1), pos = [], nor = [], uv = [], idx = [];
      for (let v = 0; v < P.count; v++) {
        let w = 0;
        if (chain.has(Jn.getX(v))) w += Wt.getX(v); if (chain.has(Jn.getY(v))) w += Wt.getY(v);
        if (chain.has(Jn.getZ(v))) w += Wt.getZ(v); if (chain.has(Jn.getW(v))) w += Wt.getW(v);
        if (w < 0.5) continue;
        map[v] = pos.length / 3;
        const q = V3().fromBufferAttribute(P, v).applyMatrix4(inv); pos.push(q.x, q.y, q.z); cen.add(q); cn++;
        if (N) { const nn = V3().fromBufferAttribute(N, v).applyMatrix3(nrm).normalize(); nor.push(nn.x, nn.y, nn.z); }
        if (UV) uv.push(UV.getX(v), UV.getY(v));
      }
      const I = pr.geo.index;
      for (let t = 0; t < I.count; t += 3) { const a = map[I.getX(t)], b = map[I.getX(t + 1)], c = map[I.getX(t + 2)]; if (a >= 0 && b >= 0 && c >= 0) idx.push(a, b, c); }
      if (!idx.length) return;
      const g2 = new T.BufferGeometry();
      g2.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      if (nor.length) g2.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); else g2.computeVertexNormals();
      if (uv.length) g2.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g2.setIndex(idx);
      parts.push({ geo: g2, mat: pr.mat });
    });
    handGeo[key] = { parts, center: cn ? cen.divideScalar(cn) : V3(0, -0.1, 0) };
  }
  return { J, mats, prims, joints: skin.joints, ibm, meshNode, eye, eyes, mouth, handGeo };
}

// ---------- avatar ----------
const BN = { // the +X arm chain is the avatar's right side (it faces -Z)
  R: { up: 'LeftUpperArm', lo: 'LeftLowerArm', hand: 'LeftHand', pre: 'Left' },
  L: { up: 'RightUpperArm', lo: 'RightLowerArm', hand: 'RightHand', pre: 'Right' }
};
function makeAvatar(TP, furHex, layer) {
  const J = TP.J, nodes = [];
  J.nodes.forEach((n, i) => {
    if (i === TP.meshNode) return;
    const b = new T.Bone(); b.name = n.name || ('n' + i);
    if (n.translation) b.position.fromArray(n.translation);
    if (n.rotation) b.quaternion.fromArray(n.rotation);
    if (n.scale) b.scale.fromArray(n.scale);
    nodes[i] = b;
  });
  J.nodes.forEach((n, i) => { if (nodes[i] && n.children) n.children.forEach(c => { if (nodes[c]) nodes[i].add(nodes[c]); }); });
  const group = new T.Group();
  J.scenes[J.scene || 0].nodes.forEach(i => { if (nodes[i]) group.add(nodes[i]); });
  const skel = new T.Skeleton(TP.joints.map(i => nodes[i]), TP.joints.map((_, k) => new T.Matrix4().fromArray(TP.ibm, k * 16)));
  const mats = TP.mats.map(m => m.clone());
  TP.prims.forEach(pr => {
    const m = new T.SkinnedMesh(pr.geo, mats[pr.mat]);
    m.frustumCulled = false;
    m.bind(skel, new T.Matrix4());
    if (layer) m.layers.set(layer);
    group.add(m);
  });
  const by = {}; nodes.forEach(b => { if (b) by[b.name] = b; });
  group.updateMatrixWorld(true);
  const wp = name => by[name].getWorldPosition(V3());
  const av = { group, by, fur: mats.filter(m => /fur/i.test(m.name)), yaw: 0, side: {}, face: {}, eyeOff: TP.eye.clone().sub(wp('Head')), headRel: by.Head.position.clone() };
  for (const key of ['R', 'L']) {
    const B = BN[key], sgn = key === 'R' ? 1 : -1;
    const pU = wp(B.up), pL = wp(B.lo), pH = wp(B.hand);
    const restU = pL.clone().sub(pU), restL = pH.clone().sub(pL);
    const pI = wp(B.pre + 'Index01'), pM = wp(B.pre + 'Middle01');
    const F = pI.clone().add(pM).multiplyScalar(0.5).sub(pH).normalize();
    const N = V3().crossVectors(restL.clone().normalize(), V3(0, 0, -1)).normalize();
    if (N.x * sgn > 0) N.negate();
    N.sub(F.clone().multiplyScalar(F.dot(N))).normalize();
    const Fg = V3(0, -0.34, -0.94).normalize(), Ng = V3(-sgn, 0, 0);
    Ng.sub(Fg.clone().multiplyScalar(Fg.dot(Ng))).normalize();
    const Mr = new T.Matrix4().makeBasis(F, N, V3().crossVectors(F, N));
    const Mg = new T.Matrix4().makeBasis(Fg, Ng, V3().crossVectors(Fg, Ng));
    const C = new T.Quaternion().setFromRotationMatrix(Mg.multiply(Mr.transpose()));
    const fingers = [];
    const addF = (names, grp, maxA) => names.forEach((nm, k) => {
      const b = by[B.pre + nm]; if (!b || !b.children[0]) return;
      const dir = b.children[0].getWorldPosition(V3()).sub(b.getWorldPosition(V3())).normalize();
      const ax = V3().crossVectors(dir, N).normalize();
      fingers.push({ b, rest: b.quaternion.clone(), ax: ax.applyQuaternion(b.getWorldQuaternion(new T.Quaternion()).invert()), grp, max: maxA[k] });
    });
    addF(['Thumb01', 'Thumb02'], 0, [0.7, 0.9]);
    addF(['Index01', 'Index02', 'Index03'], 1, [1.3, 1.5, 1.1]);
    addF(['Middle01', 'Middle02', 'Middle03'], 2, [1.35, 1.55, 1.15]);
    av.side[key] = { sgn, up: by[B.up], lo: by[B.lo], hand: by[B.hand], restU, restL, lenU: restU.length(), lenL: restL.length(), C,
      palm: pI.clone().add(pM).add(pH).multiplyScalar(1 / 3).sub(pH), fingers, curl: [0, 0, 0] };
  }
  ['Jaw', 'UpperLip', 'MouthCorner_L', 'MouthCorner_R', 'Brow_L', 'Brow_R', 'UpperLid_L', 'UpperLid_R'].forEach(n => { if (by[n]) av.face[n] = { b: by[n], rest: by[n].position.clone() }; });
  if (layer !== 5) av.tears = makeTears(group, layer); // first-person view has no face to cry on
  av.fparts = makeFaceParts(TP, by.Head, layer);
  av.sev = { R: false, L: false };
  for (const key of ['R', 'L']) { // hidden wound at the wrist, shown when the hand comes off
    const s = av.side[key], cap = makeGoreCap(0.052, layer);
    cap.position.copy(s.hand.position); cap.quaternion.setFromUnitVectors(Y, s.hand.position.clone().normalize());
    cap.visible = false; s.lo.add(cap); s.stump = cap;
  }
  av.nose = new T.Object3D(); av.nose.position.set(0, 0.095, -0.16); av.nose.quaternion.setFromUnitVectors(Y, V3(0, -1, 0)); by.Head.add(av.nose);
  setFur(av, furHex);
  return av;
}
function setFur(av, hex) {
  const c = new T.Color(hex); c.convertSRGBToLinear();
  av.fur.forEach(m => { m.color.copy(c).multiplyScalar(1.6); });
}
const qa = new T.Quaternion(), qb = new T.Quaternion(), qRoot = new T.Quaternion(), qInv = new T.Quaternion();
const vS = V3(), vT = V3(), vE = V3(), vDir = V3(), vPole = V3(), vPerp = V3();
// hands[k] = {p, q} world grip pose; curls[k] = [thumb, index, middle]; ex = [mouth, smile, blinkR, blinkL, brow]
function poseAvatar(av, headP, headQ, hands, curls, ex, arm, dt) {
  tmpV.set(0, 0, -1).applyQuaternion(headQ);
  let dy = Math.atan2(-tmpV.x, -tmpV.z) - av.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  av.yaw += dy * Math.min(1, dt * (Math.abs(dy) > 0.9 ? 10 : 4));
  qRoot.setFromAxisAngle(Y, av.yaw);
  const root = av.by.Root;
  tmpV2.copy(headP).sub(vE.copy(av.eyeOff).applyQuaternion(headQ));
  root.position.copy(tmpV2).sub(tmpV3.copy(av.headRel).applyQuaternion(qRoot));
  root.quaternion.copy(qRoot);
  av.by.Head.quaternion.copy(qInv.copy(qRoot).invert()).multiply(headQ);
  for (const key of ['R', 'L']) { av.side[key].up.scale.setScalar(arm); av.side[key].hand.scale.setScalar(av.sev && av.sev[key] ? 1e-4 : 1 / arm); }
  root.updateMatrixWorld(true);
  for (const key of ['R', 'L']) {
    const s = av.side[key], h = hands[key];
    const Qh = qb.copy(h.q).multiply(s.C);
    vT.subVectors(h.p, vT.copy(s.palm).applyQuaternion(Qh));
    s.up.getWorldPosition(vS);
    vDir.subVectors(vT, vS);
    const a = s.lenU * arm, b = s.lenL * arm;
    const d = clamp(vDir.length(), Math.abs(a - b) + 0.01, a + b - 0.002);
    vDir.normalize();
    const x = (a * a - b * b + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a * a - x * x));
    vPole.set(s.sgn * 0.9, -0.7, 0.55).applyQuaternion(qRoot);
    vPerp.copy(vPole).sub(tmpV.copy(vDir).multiplyScalar(vPole.dot(vDir))).normalize();
    vE.copy(vS).addScaledVector(vDir, x).addScaledVector(vPerp, hh);
    tmpV.copy(s.restU).normalize().applyQuaternion(qRoot);
    const Qu = qa.setFromUnitVectors(tmpV, tmpV2.subVectors(vE, vS).normalize()).multiply(qRoot);
    s.up.quaternion.copy(qInv.copy(qRoot).invert()).multiply(Qu);
    tmpV.copy(s.restL).normalize().applyQuaternion(Qu);
    tmpV2.copy(vS).addScaledVector(vDir, d).sub(vE).normalize();
    const Ql = tmpQ.setFromUnitVectors(tmpV, tmpV2).multiply(Qu);
    s.lo.quaternion.copy(qInv.copy(Qu).invert()).multiply(Ql);
    s.hand.quaternion.copy(qInv.copy(Ql).invert()).multiply(Qh);
    const c = curls[key];
    for (let i = 0; i < 3; i++) s.curl[i] += (c[i] - s.curl[i]) * Math.min(1, dt * 18);
    for (const f of s.fingers) f.b.quaternion.copy(f.rest).multiply(tmpQ2.setFromAxisAngle(f.ax, f.max * s.curl[f.grp]));
  }
  poseFace(av, ex, dt);
}
function poseFace(av, ex, dt) {
  const F = av.face, set = (n, x, y, z) => { if (F[n]) F[n].b.position.set(F[n].rest.x + x, F[n].rest.y + y, F[n].rest.z + z); };
  // ex = [jaw, smileR, smileL, lidR, lidL, browR, browL, pucker, browTilt(+sad / -angry), stretch, lipRaise, tremble, tears]
  // the +X ("_L") face bones are the player's right side
  av.t = (av.t || 0) + dt;
  const tr = ex[11] || 0, tt = av.t;
  const n1 = tr ? (Math.sin(tt * 31) * 0.6 + Math.sin(tt * 47 + 1) * 0.4) * tr : 0;
  const n2 = tr ? (Math.sin(tt * 37 + 2) * 0.6 + Math.sin(tt * 53) * 0.4) * tr : 0;
  const j = clamp(ex[0] + n1 * 0.05, 0, 1), sR = ex[1], sL = ex[2], pk = ex[7] || 0, tilt = ex[8] || 0, st = ex[9] || 0, lr = ex[10] || 0;
  const cX = v => (v > 0 ? 0.014 * v : -0.004 * v);
  set('Jaw', 0, -0.05 * j, 0.012 * j);
  set('UpperLip', 0, 0.006 * j + 0.002 * (sR + sL) + 0.008 * lr + 0.0012 * n2, -0.006 * pk);
  set('MouthCorner_L', cX(sR) + 0.014 * st - 0.014 * pk - 0.004 * j, 0.03 * sR - 0.012 * j - 0.005 * st + 0.002 * n1, -0.004 * pk);
  set('MouthCorner_R', -(cX(sL) + 0.014 * st - 0.014 * pk - 0.004 * j), 0.03 * sL - 0.012 * j - 0.005 * st + 0.002 * n2, -0.004 * pk);
  set('Brow_L', 0.003 * Math.min(0, ex[5]), 0.012 * ex[5] + 0.0015 * n2, 0);
  set('Brow_R', -0.003 * Math.min(0, ex[6]), 0.012 * ex[6] + 0.0015 * n1, 0);
  if (F.Brow_L) F.Brow_L.b.rotation.z = -0.35 * tilt;   // tilt > 0 lifts the inner ends (sad / scared)
  if (F.Brow_R) F.Brow_R.b.rotation.z = 0.35 * tilt;
  set('UpperLid_L', 0, -0.012 * ex[3] + 0.0015 * n1, 0);
  set('UpperLid_R', 0, -0.012 * ex[4] + 0.0015 * n2, 0);
  if (av.fparts) for (const q of av.fparts) { // q.s = +1: player's right side (+X)
    const s = q.s, lid = s > 0 ? ex[3] : ex[4], brow = s > 0 ? ex[5] : ex[6], sm = s > 0 ? sR : sL, tz = -0.35 * tilt * s;
    q.up.rotation.set((lid >= 0 ? 0.95 - 2.3 * lid : 0.95 - 0.55 * lid) + 0.03 * n1, 0, tz);
    q.lo.rotation.set(-0.95 + 0.55 * clamp(Math.max(0, sm) * 0.7 + Math.max(0, lid - 0.3) * 0.6, 0, 1), 0, tz);
    q.brow.position.set(q.browRest.x - s * 0.006 * Math.max(0, -brow), q.browRest.y + 0.02 * brow + 0.0015 * n2, q.browRest.z);
    q.brow.rotation.set(0, -0.33 * s, -0.45 * tilt * s);
    const am = Math.abs(sm);
    q.corner.visible = am > 0.08;
    if (q.corner.visible) {
      q.corner.position.set(q.cornerRest.x + s * (0.004 * Math.max(0, sm) + 0.004 * st), q.cornerRest.y + 0.012 * sm - 0.012 * j - 0.004 * st, q.cornerRest.z);
      q.corner.scale.set(0.015 * Math.min(1, am * 1.3), 0.0032, 0.004);
      q.corner.rotation.set(0, -0.25 * s, 0.65 * sm * s);
    }
  }
  av.group.updateMatrixWorld(true);
  updateTears(av, ex[12] || 0, dt);
}
// extra face parts: the GORA rig's eyes are fixed balls with no lids or brows, so these make expressions readable
function shellGeo(t0) { // half an ellipsoid shell with a dark lash line at its rim
  const g = new T.SphereGeometry(1, 24, 8, 0, Math.PI * 2, t0, Math.PI / 2), p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) { const k = Math.abs(p.getY(i)) < 0.2 ? 0.17 : 1; col.push(k, k, k); }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  return g;
}
const LID_UP_GEO = shellGeo(0), LID_LO_GEO = shellGeo(Math.PI / 2), BLOB_GEO = new T.SphereGeometry(1, 16, 8);
const linCol = h => new T.Color(h).convertSRGBToLinear();
const LID_MAT = new T.MeshStandardMaterial({ color: linCol('#8f8a84'), vertexColors: true, roughness: 0.9, side: T.DoubleSide });
const BROW_MAT = new T.MeshStandardMaterial({ color: linCol('#2a3036'), roughness: 1 });
const CORNER_MAT = new T.MeshStandardMaterial({ color: linCol('#1f1212'), roughness: 1 });
function makeFaceParts(TP, head, layer) {
  if (!TP.eyes || TP.eyes.length < 2) return null;
  const hp = head.getWorldPosition(V3()), out = [];
  const mouthY = TP.mouth ? (TP.mouth.min.y + TP.mouth.max.y) / 2 : 0.904, mouthX = TP.mouth ? TP.mouth.max.x : 0.064, mouthZ = TP.mouth ? TP.mouth.min.z : -0.149;
  const add = (parent, geo, mat) => { const m = new T.Mesh(geo, mat); if (layer) m.layers.set(layer); parent.add(m); return m; };
  for (const s of [1, -1]) {
    const E = TP.eyes.find(e => Math.sign(e.c.x) === s) || TP.eyes[s > 0 ? 0 : 1];
    const lidG = new T.Group();
    lidG.position.copy(E.c).sub(hp); lidG.scale.set(E.h.x * 1.07, E.h.y * 1.12, E.h.z * 1.18);
    head.add(lidG);
    const browRest = E.c.clone().sub(hp).add(V3(0.002 * s, E.h.y + 0.015, -0.0115));
    const brow = add(head, BLOB_GEO, BROW_MAT); brow.scale.set(E.h.x * 0.95, 0.009, 0.008);
    const cornerRest = V3(s * mouthX * 0.94, mouthY, mouthZ + 0.008).sub(hp);
    const corner = add(head, BLOB_GEO, CORNER_MAT);
    out.push({ s, up: add(lidG, LID_UP_GEO, LID_MAT), lo: add(lidG, LID_LO_GEO, LID_MAT), brow, browRest, corner, cornerRest });
  }
  return out;
}
// tears: run down the cheeks (path measured from the GORA rig, head-bone space), then drip off the jaw
const TEAR_PATH = [[0.131, -0.145], [0.109, -0.148], [0.089, -0.153], [0.069, -0.151], [0.049, -0.144]];
const TEAR_GEO = new T.SphereGeometry(0.0055, 8, 6); TEAR_GEO.scale(1, 1.7, 1);
const TEAR_MAT = new T.MeshStandardMaterial({ color: 0xcfeeff, emissive: 0x2a4a66, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85 });
const tearM = new T.Matrix4(), tearQ = new T.Quaternion(), tearS = V3(), tearZero = new T.Matrix4().makeScale(0, 0, 0);
function makeTears(group, layer) {
  const n = 16, m = new T.InstancedMesh(TEAR_GEO, TEAR_MAT, n);
  m.frustumCulled = false;
  if (layer) m.layers.set(layer);
  for (let i = 0; i < n; i++) m.setMatrixAt(i, tearZero);
  group.add(m);
  return { m, spawn: 0, side: 1, parts: Array.from({ length: n }, () => ({ alive: false, falling: false, age: 0, fallAge: 0, side: 1, drift: 0, speed: 1, wp: V3(), v: V3() })) };
}
function updateTears(av, amt, dt) {
  const tr = av.tears; if (!tr) return;
  const head = av.by.Head;
  if (amt > 0.05) {
    tr.spawn -= dt;
    if (tr.spawn <= 0) {
      tr.spawn = (0.2 + Math.random() * 0.35) / amt;
      const p = tr.parts.find(q => !q.alive);
      if (p) { tr.side = -tr.side; Object.assign(p, { alive: true, falling: false, age: 0, fallAge: 0, side: tr.side, drift: (Math.random() - 0.5) * 0.012, speed: 0.7 + Math.random() * 0.5 }); }
    }
  }
  head.getWorldQuaternion(tearQ);
  for (let i = 0; i < tr.parts.length; i++) {
    const p = tr.parts[i];
    if (!p.alive) { tr.m.setMatrixAt(i, tearZero); continue; }
    p.age += dt;
    let sc = 1;
    if (!p.falling) {
      const f = Math.min(p.age * p.speed * 3, TEAR_PATH.length - 1.001), a = Math.floor(f), t = f - a, A = TEAR_PATH[a], B = TEAR_PATH[a + 1];
      p.wp.set(p.side * (0.062 + 0.0015 * f) + p.drift * f / 4, A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t);
      head.localToWorld(p.wp);
      sc = Math.min(1, p.age * 4) * (0.8 + 0.2 * f / 4);
      if (f >= TEAR_PATH.length - 1.01) { p.falling = true; p.v.set(0, -0.3, 0); }
    } else {
      p.fallAge += dt; p.v.y -= 9.8 * dt; p.wp.addScaledVector(p.v, dt);
      sc = Math.max(0, 1 - p.fallAge * 1.5);
      if (p.fallAge > 0.7) p.alive = false;
    }
    tearS.setScalar(sc);
    tr.m.setMatrixAt(i, tearM.compose(p.wp, tearQ, tearS));
  }
  tr.m.instanceMatrix.needsUpdate = true;
}
function makeTag() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding;
  const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  sp.scale.set(0.6, 0.15, 1);
  sp.userData.draw = (t, col) => {
    const x = cv.getContext('2d'); x.clearRect(0, 0, 256, 64);
    x.fillStyle = 'rgba(10,20,16,.65)'; x.fillRect(8, 8, 240, 48);
    x.fillStyle = col; x.fillRect(8, 8, 10, 48);
    x.fillStyle = '#fff'; x.font = 'bold 30px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(t, 134, 33, 220); tex.needsUpdate = true;
  };
  return sp;
}

// ---------- gore: stumps, severed hands, blood, ragdolls, corpses ----------
const rnd = (a, b) => a + Math.random() * (b - a);
// flesh dome with vertex-coloured muscle, clots and fat
function fleshGeo() {
  const g = new T.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position, col = [];
  const L = c => c.map(v => Math.pow(v, 2.2));
  const muscle = L([0.5, 0.045, 0.045]), clot = L([0.2, 0.01, 0.015]), fat = L([0.86, 0.74, 0.52]), fascia = L([0.58, 0.2, 0.2]);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const jag = 1 + (Math.sin(x * 23 + z * 7) * 0.05 + Math.sin(z * 31 - x * 11) * 0.04) * (1 - y);
    p.setXYZ(i, x * jag, y * (0.75 + 0.5 * Math.abs(Math.sin(x * 17 + z * 13))), z * jag);
    const n = Math.sin(x * 13 + z * 9) * Math.cos(z * 15 - x * 5), r = Math.hypot(x, z);
    let c = n > 0.78 ? fat : n < -0.45 ? clot : muscle;
    if (r > 0.9) c = fascia;
    const k = 0.85 + 0.3 * Math.abs(Math.sin(x * 41 + z * 37));
    col.push(c[0] * k, c[1] * k, c[2] * k);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
// ring of torn skin, raw red at the top edge fading to the dark fur colour
function rimGeo() {
  const g = new T.CylinderGeometry(1, 1, 1, 22, 2, true), p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i));
    if (y > 0.4) p.setY(i, y + Math.abs(Math.sin(a * 7)) * 0.35 + Math.abs(Math.sin(a * 13 + 1)) * 0.2);
    const t = (y + 0.5);
    col.push(Math.pow(0.24 + 0.24 * t, 2.2), Math.pow(0.27 * (1 - t) + 0.03, 2.2), Math.pow(0.31 * (1 - t) + 0.03, 2.2));
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
// bone with a splintered, jagged broken end
function boneGeo() {
  const g = new T.CylinderGeometry(1, 1.1, 1, 10, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.45) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, 0.5 + Math.abs(Math.sin(a * 3 + 0.7)) * 0.45 + Math.abs(Math.sin(a * 5)) * 0.2); }
  g.translate(0, 0.5, 0); g.computeVertexNormals();
  return g;
}
const tubeGeo = new T.CylinderGeometry(1, 0.75, 1, 7, 3); tubeGeo.translate(0, 0.5, 0);
const GORE_GEO = { flesh: fleshGeo(), rim: rimGeo(), bone: boneGeo(), tube: tubeGeo, blob: new T.SphereGeometry(1, 10, 6), disc: new T.CylinderGeometry(1, 1, 1, 10) };
const GORE = {
  flesh: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05 }),
  rim: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: T.DoubleSide }),
  bone: new T.MeshStandardMaterial({ color: linCol('#e8dfcd'), roughness: 0.55 }),
  marrow: new T.MeshStandardMaterial({ color: linCol('#7a1c16'), roughness: 0.45 }),
  vessel: new T.MeshStandardMaterial({ color: linCol('#6b0d22'), roughness: 0.18, metalness: 0.1 }),
  nerve: new T.MeshStandardMaterial({ color: linCol('#dccfa3'), roughness: 0.6 }),
  blood: new T.MeshStandardMaterial({ color: linCol('#4e0000'), roughness: 0.06, metalness: 0.2, emissive: linCol('#140000') })
};
// cut end of a limb: +Y points out of the wound. R = limb radius.
function makeGoreCap(R, layer) {
  const g = new T.Group();
  const add = (geo, mat, sx, sy, sz, x, y, z, rx = 0, rz = 0) => { const m = new T.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); if (layer) m.layers.set(layer); g.add(m); return m; };
  add(GORE_GEO.rim, GORE.rim, R * 1.03, R * 0.32, R * 1.03, 0, -R * 0.05, 0);
  add(GORE_GEO.flesh, GORE.flesh, R * 0.97, R * 0.38, R * 0.97, 0, 0, 0);
  // radius + ulna, snapped, with marrow showing
  [[-0.32, 0.12, 0.17, 0.62], [0.3, -0.08, 0.13, 0.45]].forEach(([x, z, r, len]) => {
    add(GORE_GEO.bone, GORE.bone, R * r, R * len, R * r, R * x, R * 0.1, R * z, rnd(-0.15, 0.15), rnd(-0.2, 0.2));
    add(GORE_GEO.disc, GORE.marrow, R * r * 0.62, R * 0.05, R * r * 0.62, R * x, R * (0.1 + len * 0.86), R * z);
  });
  // one short vessel and one short nerve
  add(GORE_GEO.tube, GORE.vessel, R * 0.075, R * 0.42, R * 0.075, R * 0.08, R * 0.12, R * 0.45, 0.45, -0.2);
  add(GORE_GEO.tube, GORE.nerve, R * 0.045, R * 0.3, R * 0.045, -R * 0.12, R * 0.1, -R * 0.48, -0.4, 0.35);
  // wet blood beads on the meat
  for (let k = 0; k < 5; k++) { const a = rnd(0, 6.28), d = rnd(0.2, 0.75); add(GORE_GEO.blob, GORE.blood, R * rnd(0.12, 0.22), R * 0.07, R * rnd(0.1, 0.2), Math.cos(a) * d * R, R * (0.33 - d * 0.2), Math.sin(a) * d * R); }
  return g;
}
function setSevered(av, key, on) {
  if (!av || !av.sev || av.sev[key] === on) return;
  av.sev[key] = on;
  av.side[key].stump.visible = on;
}

// --- blood drops (instanced) ---
const DROP_N = 600;
const DROP_MAT = new T.MeshStandardMaterial({ color: linCol('#5a0000'), roughness: 0.08, metalness: 0.15, emissive: linCol('#170000') });
const dropMesh = new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), DROP_MAT, DROP_N);
dropMesh.frustumCulled = false;
scene.add(dropMesh);
const drops = Array.from({ length: DROP_N }, () => ({ alive: false, p: V3(), v: V3(), r: 0.005, age: 0 }));
let dropNext = 0;
const gM = new T.Matrix4(), gQ = new T.Quaternion(), gS = V3(), gV = V3(), gV2 = V3(), gZero = new T.Matrix4().makeScale(0, 0, 0);
for (let i = 0; i < DROP_N; i++) dropMesh.setMatrixAt(i, gZero);
function spawnDrop(p, v, r) {
  const d = drops[dropNext]; dropNext = (dropNext + 1) % DROP_N;
  d.alive = true; d.p.copy(p); d.v.copy(v); d.r = r; d.age = 0;
}

// --- splatter decals: procedural textures, instanced per texture ---
function splatTex(seed, kind) {
  let s = seed; const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d'), c = 128;
  x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineCap = 'round';
  const blob = (bx, by, r) => { x.beginPath(); x.arc(bx, by, r, 0, Math.PI * 2); x.fill(); };
  if (kind === 'pool') {
    for (let k = 0; k < 44; k++) { const a = R() * 6.28, d = R() * 72; blob(c + Math.cos(a) * d, c + Math.sin(a) * d * 0.85, (14 + R() * 32) * (1 - d / 110)); }
    for (let k = 0; k < 12; k++) { const a = R() * 6.28, d = 80 + R() * 34; blob(c + Math.cos(a) * d, c + Math.sin(a) * d, 2 + R() * 7); }
  } else if (kind === 'drop') {
    blob(c, c, 34 + R() * 10);
    for (let k = 0; k < 14; k++) { const a = R() * 6.28, d = 40 + R() * 40; blob(c + Math.cos(a) * d, c + Math.sin(a) * d, 2 + R() * 6); }
    for (let k = 0; k < 9; k++) { const a = R() * 6.28; x.lineWidth = 3 + R() * 5; x.beginPath(); x.moveTo(c, c); x.lineTo(c + Math.cos(a) * (40 + R() * 16), c + Math.sin(a) * (40 + R() * 16)); x.stroke(); }
  } else {
    for (let k = 0; k < 16; k++) { const a = R() * 6.28, d = R() * 26; blob(c + Math.cos(a) * d, c + Math.sin(a) * d, 16 + R() * 22); }
    for (let k = 0; k < 16; k++) { // streaks flung out from the impact, ending in droplets
      const a = R() * 6.28, len = 50 + R() * 70, ex = c + Math.cos(a) * len, ey = c + Math.sin(a) * len;
      x.lineWidth = 3 + R() * 9; x.beginPath(); x.moveTo(c, c); x.lineTo(ex, ey); x.stroke(); blob(ex, ey, 2 + R() * 6);
    }
    for (let k = 0; k < 40; k++) { const a = R() * 6.28, d = 60 + R() * 62; blob(c + Math.cos(a) * d, c + Math.sin(a) * d, 1 + R() * 4); }
  }
  // thin, lighter centre; darker dried rim (coffee-ring look)
  x.globalCompositeOperation = 'source-atop';
  const gr = x.createRadialGradient(c, c, 0, c, c, 128);
  gr.addColorStop(0, 'rgb(245,245,245)'); gr.addColorStop(0.7, 'rgb(255,255,255)'); gr.addColorStop(1, 'rgb(175,175,175)');
  x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding;
  return t;
}
const SPLAT_KINDS = [['splat', 11], ['splat', 23], ['splat', 37], ['drop', 5], ['drop', 9], ['pool', 3]];
const SPLAT_N = 140;
const splatSets = SPLAT_KINDS.map(([kind, seed]) => {
  const mat = new T.MeshStandardMaterial({ map: splatTex(seed * 7919, kind), color: linCol('#7a0303'), roughness: 0.14, metalness: 0.08,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, alphaTest: 0.03 });
  const m = new T.InstancedMesh(new T.PlaneGeometry(1, 1), mat, SPLAT_N);
  m.frustumCulled = false;
  for (let i = 0; i < SPLAT_N; i++) m.setMatrixAt(i, gZero);
  scene.add(m);
  return { kind, m, next: 0, list: Array.from({ length: SPLAT_N }, () => ({ grow: 0, age: 0, size: 0, target: 0, sx: 1, p: V3(), q: new T.Quaternion() })), dirty: true };
});
const splatBasis = new T.Matrix4(), sX = V3(), sY = V3();
function splat(kind, p, n, size, tangent, grow) {
  const sets = splatSets.filter(s => s.kind === kind), set = sets[Math.floor(Math.random() * sets.length)];
  const o = set.list[set.next]; set.next = (set.next + 1) % SPLAT_N;
  sX.copy(tangent && tangent.lengthSq() > 0.01 ? tangent : sY.set(Math.random() - 0.5, 0.1, Math.random() - 0.5));
  sX.sub(gV.copy(n).multiplyScalar(sX.dot(n)));
  if (sX.lengthSq() < 1e-6) sX.set(1, 0, 0).sub(gV.copy(n).multiplyScalar(n.x));
  sX.normalize(); sY.crossVectors(n, sX);
  o.q.setFromRotationMatrix(splatBasis.makeBasis(sX, sY, n));
  o.p.copy(p).addScaledVector(n, 0.002);
  o.sx = 1 + Math.min(1.6, (tangent ? tangent.length() : 0) * 0.25);
  o.target = size; o.grow = grow || 0; o.age = 0; o.size = grow ? size * 0.12 : size;
  set.dirty = true;
  return o;
}
function groundBelow(p, out) { // find the surface under p (up to 3 m down)
  out.copy(p);
  for (let k = 0; k < 30; k++) { sdScene(out, 0); if (SD.d <= 0.01) return SD.n; out.y -= Math.max(0.05, SD.d); }
  return null;
}

// --- bleeding emitters: arterial spurts (heartbeat rhythm) then steady dripping ---
const emitters = [];
function inScene(o) { while (o.parent) { if (!o.visible) return false; o = o.parent; } return o === scene; }
function addBleed(obj, opt = {}) {
  emitters.push({ obj, t: 0, artery: !!opt.artery, strength: opt.strength || 1, life: opt.life || 1e9, nextDrip: rnd(0, 0.2), nextPulse: 0 });
  if (emitters.length > 48) emitters.shift();
}
const eP = V3(), eD = V3(), eQ = new T.Quaternion();
function bloodBurst(p, amount, up) { // impact spray
  const n = Math.min(160, 12 + amount * 1.4);
  for (let k = 0; k < n; k++) spawnDrop(gV2.set(p.x + rnd(-0.08, 0.08), p.y + rnd(0.02, 0.15), p.z + rnd(-0.08, 0.08)),
    gV.set(rnd(-1, 1) * (1.2 + amount * 0.04), rnd(0.5, 1.6) * (up || 1) * (1 + amount * 0.03), rnd(-1, 1) * (1.2 + amount * 0.04)), rnd(0.003, 0.011));
  const n0 = groundBelow(p, gV2);
  if (n0) splat('splat', gV2, n0, 0.25 + amount * 0.009, null);
}

// --- severed hands ---
const severedHands = [];
function spawnSeveredHand(av, key, vel, color) {
  if (!TPL || !TPL.handGeo || !av.side[key]) return null;
  const s = av.side[key];
  s.hand.updateWorldMatrix(true, false);
  const p = s.hand.getWorldPosition(V3()), q = s.hand.getWorldQuaternion(new T.Quaternion());
  const g = new T.Group();
  const furC = new T.Color(color || S.color); furC.convertSRGBToLinear();
  TPL.handGeo[key].parts.forEach(pt => {
    const tm = TPL.mats[pt.mat];
    const m = new T.MeshStandardMaterial({ map: tm.map, color: /fur/i.test(tm.name) ? furC.clone().multiplyScalar(1.6) : tm.color.clone(), roughness: tm.roughness, metalness: tm.metalness });
    g.add(new T.Mesh(pt.geo, m));
  });
  const cap = makeGoreCap(0.052, 0);
  cap.quaternion.setFromUnitVectors(Y, s.restL.clone().normalize().negate());
  g.add(cap);
  g.position.copy(p); g.quaternion.copy(q);
  scene.add(g);
  const o = { g, cap, p, v: vel.clone(), q, w: V3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), t: 240, sleep: false, still: 0, c: TPL.handGeo[key].center };
  severedHands.push(o);
  if (severedHands.length > 16) removeSevered(severedHands[0]);
  addBleed(cap, { strength: 1.3, life: 90 });
  return o;
}
function removeSevered(o) { scene.remove(o.g); const i = severedHands.indexOf(o); if (i >= 0) severedHands.splice(i, 1); }
const hC = V3(), hQ = new T.Quaternion();
function updateSevered(dt) {
  for (let i = severedHands.length - 1; i >= 0; i--) {
    const o = severedHands[i];
    o.t -= dt;
    if (o.t <= 0) { removeSevered(o); continue; }
    if (o.t < 3) o.g.position.y -= dt * 0.04;
    if (o.sleep) continue;
    o.v.y -= 9.8 * dt;
    o.p.addScaledVector(o.v, dt);
    const wl = o.w.length();
    if (wl > 1e-4) o.q.premultiply(hQ.setFromAxisAngle(gV.copy(o.w).divideScalar(wl), wl * dt));
    hC.copy(o.c).applyQuaternion(o.q).add(o.p);
    sdScene(hC, 0.045);
    if (SD.d < 0) {
      o.p.addScaledVector(SD.n, -SD.d);
      const vn = o.v.dot(SD.n);
      if (vn < 0) {
        o.v.addScaledVector(SD.n, -vn * 1.3);
        o.v.addScaledVector(gV.copy(o.v).sub(gV2.copy(SD.n).multiplyScalar(o.v.dot(SD.n))), -0.35);
        if (vn < -2) { playTap(SD.surf, hC, Math.min(0.6, -vn * 0.08)); splat('drop', gV2.copy(hC).addScaledVector(SD.n, -0.04), SD.n, 0.08, null); }
      }
      o.w.multiplyScalar(0.8);
      if (o.v.lengthSq() < 0.01 && o.w.lengthSq() < 0.05) { o.still += dt; if (o.still > 0.6) o.sleep = true; } else o.still = 0;
    }
    o.g.position.copy(o.p); o.g.quaternion.copy(o.q);
  }
}

// --- ragdoll: verlet particles for body bottom, root, chest, head, both shoulders, elbows, wrists ---
// index: 0 B, 1 P, 2 C, 3 H, 4 shoulderR, 5 elbowR, 6 wristR, 7 shoulderL, 8 elbowL, 9 wristL
const RD_R = [0.2, 0.19, 0.16, 0.14, 0.08, 0.06, 0.05, 0.08, 0.06, 0.05];
const TORSO = new Set([0, 1, 2, 3, 4, 7]), rvm = V3(), rdv = V3();
const RD_IM = [0.2, 0.2, 0.2, 0.25, 0.25, 1, 1.25, 0.25, 1, 1.25]; // inverse masses
const HEAD_C = V3(0, 0.15, -0.03), HEAD_C_N = HEAD_C.clone().normalize();
function avatarParticles(av) {
  const root = av.by.Root; av.group.updateMatrixWorld(true);
  const rq = root.getWorldQuaternion(new T.Quaternion()), rp = root.getWorldPosition(V3());
  const hq = av.by.Head.getWorldQuaternion(new T.Quaternion());
  const wp = b => b.getWorldPosition(V3()), s = av.side;
  return [rp.clone().add(V3(0, -0.38, 0).applyQuaternion(rq)), rp.clone(), rp.clone().add(V3(0, 0.117, 0).applyQuaternion(rq)),
    wp(av.by.Head).add(HEAD_C.clone().applyQuaternion(hq)), wp(s.R.up), wp(s.R.lo), wp(s.R.hand), wp(s.L.up), wp(s.L.lo), wp(s.L.hand)];
}
class Ragdoll {
  constructor(pts, vel, av, arm, bounce) {
    this.p = pts.map(v => v.clone());
    this.o = pts.map(v => v.clone().addScaledVector(vel, -1 / 144));
    this.e = bounce; this.sleep = false; this.still = 0; this.age = 0;
    const T6 = [0, 1, 2, 3, 4, 7]; this.c = [];
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) this.c.push([T6[i], T6[j], this.p[T6[i]].distanceTo(this.p[T6[j]])]);
    const sR = av.side.R, sL = av.side.L;
    this.c.push([4, 5, sR.lenU * arm], [5, 6, sR.lenL * arm], [7, 8, sL.lenU * arm], [8, 9, sL.lenL * arm]);
    this.min = [[2, 6, 0.2], [2, 9, 0.2], [0, 6, 0.24], [0, 9, 0.24], [3, 6, 0.17], [3, 9, 0.17], [1, 5, 0.15], [1, 8, 0.15]];
  }
  kick(i, v) { this.o[i].addScaledVector(v, -1 / 144); }
  solve(iters) { // keep the torso rigid and the arms their length
    const P = this.p;
    for (let it = 0; it < iters; it++) {
      for (const [a, b, L] of this.c) { // weighted by mass: the torso is much heavier than an arm
        gV.subVectors(P[b], P[a]); const d = gV.length() || 1e-6, k = (d - L) / d / (RD_IM[a] + RD_IM[b]);
        P[a].addScaledVector(gV, k * RD_IM[a]); P[b].addScaledVector(gV, -k * RD_IM[b]);
      }
      for (const [a, b, L] of this.min) {
        gV.subVectors(P[b], P[a]); const d = gV.length() || 1e-6;
        if (d < L) { const k = (d - L) / d / (RD_IM[a] + RD_IM[b]); P[a].addScaledVector(gV, k * RD_IM[a]); P[b].addScaledVector(gV, -k * RD_IM[b]); }
      }
    }
  }
  step(dt) {
    if (this.sleep) return;
    this.age += dt;
    const n = 2, h = dt / n, P = this.p, O = this.o;
    for (let s = 0; s < n; s++) {
      for (let i = 0; i < P.length; i++) {
        gV.subVectors(P[i], O[i]).multiplyScalar(0.996);
        O[i].copy(P[i]); P[i].add(gV); P[i].y -= 9.8 * h * h;
      }
      this.solve(8);
      let hitN = null, hitD = 0;
      for (let i = 0; i < P.length; i++) {
        sdScene(P[i], RD_R[i]);
        if (SD.d >= 0) continue;
        if (TORSO.has(i)) { // the torso is pushed out and bounces as one solid piece (below)
          if (SD.d < hitD) { hitD = SD.d; hitN = (hitN || V3()).copy(SD.n); this.surf = SD.surf; }
          continue;
        }
        gV.subVectors(P[i], O[i]);            // velocity before the push-out, so bounces keep their energy
        P[i].addScaledVector(SD.n, -SD.d);
        const vn = gV.dot(SD.n);
        if (vn < 0) {
          gV.addScaledVector(SD.n, -vn * (1 + this.e));
          const vn2 = gV.dot(SD.n); gV2.copy(gV).addScaledVector(SD.n, -vn2).multiplyScalar(0.8);
          gV.copy(SD.n).multiplyScalar(vn2).add(gV2);
        }
        O[i].subVectors(P[i], gV);
      }
      if (hitN) {
        TORSO.forEach(i => { P[i].addScaledVector(hitN, -hitD); O[i].addScaledVector(hitN, -hitD); });
        rvm.set(0, 0, 0); TORSO.forEach(i => rvm.add(gV.subVectors(P[i], O[i]))); rvm.multiplyScalar(1 / TORSO.size);
        const vn = rvm.dot(hitN);
        if (vn < 0) {
          rdv.copy(hitN).multiplyScalar(-vn * (1 + this.e));                       // bounce
          rdv.addScaledVector(gV.copy(rvm).addScaledVector(hitN, -vn), -0.25);      // ground friction
          TORSO.forEach(i => O[i].sub(rdv));
          if (vn * 144 < -2.5) playTap(this.surf || 'grass', P[1], Math.min(0.8, -vn * 144 * 0.07));
        }
      }
      this.solve(4);
    }
    let mx = 0; for (let i = 0; i < P.length; i++) mx = Math.max(mx, P[i].distanceToSquared(O[i]));
    if (mx < 0.0012 * 0.0012) { this.still += dt; if (this.still > 1.2) this.sleep = true; } else this.still = 0;
  }
  flat() { const a = []; this.p.forEach(v => a.push(r3(v.x), r3(v.y), r3(v.z))); return a; }
}
const rX = V3(), rY = V3(), rZ = V3(), rB = new T.Matrix4(), rQ = new T.Quaternion(), rQi = new T.Quaternion(), rE = V3();
const LIMP = [0.3, 0.38, 0.45];
function poseFromParticles(av, P, arm, ex, dt) {
  rX.subVectors(P[4], P[7]).normalize();
  rY.subVectors(P[2], P[0]); rY.addScaledVector(rX, -rX.dot(rY)).normalize();
  rZ.crossVectors(rX, rY);
  rQ.setFromRotationMatrix(rB.makeBasis(rX, rY, rZ));
  const root = av.by.Root;
  root.position.copy(P[1]); root.quaternion.copy(rQ);
  for (const key of ['R', 'L']) { av.side[key].up.scale.setScalar(arm); av.side[key].hand.scale.setScalar(av.sev && av.sev[key] ? 1e-4 : 1 / arm); }
  root.updateMatrixWorld(true);
  rQi.copy(rQ).invert();
  av.by.Head.getWorldPosition(gV);
  gV2.subVectors(P[3], gV).applyQuaternion(rQi).normalize();
  av.by.Head.quaternion.setFromUnitVectors(HEAD_C_N, gV2);
  [['R', 4, 5, 6], ['L', 7, 8, 9]].forEach(([key, , ie, ih]) => {
    const s = av.side[key];
    s.up.getWorldPosition(vS);
    tmpV.copy(s.restU).normalize().applyQuaternion(rQ);
    const Qu = qa.setFromUnitVectors(tmpV, tmpV2.subVectors(P[ie], vS).normalize()).multiply(rQ);
    s.up.quaternion.copy(rQi).multiply(Qu);
    rE.copy(s.restU).multiplyScalar(arm).applyQuaternion(Qu).add(vS);
    tmpV.copy(s.restL).normalize().applyQuaternion(Qu);
    const Ql = tmpQ.setFromUnitVectors(tmpV, tmpV2.subVectors(P[ih], rE).normalize()).multiply(Qu);
    s.lo.quaternion.copy(qInv.copy(Qu).invert()).multiply(Ql);
    s.hand.quaternion.identity();
    for (const f of s.fingers) f.b.quaternion.copy(f.rest).multiply(tmpQ2.setFromAxisAngle(f.ax, f.max * LIMP[f.grp]));
  });
  poseFace(av, ex, dt);
}

// --- corpses: stay 4 minutes, then sink away ---
const corpses = [];
const DEAD_FACE = [0.35, -0.35, -0.35, 0.72, 0.8, -0.15, -0.15, 0, 0.35, 0.1, 0.1, 0, 0];
function spawnCorpse(color, pts, vel, sev) {
  if (!TPL) return null;
  const av = makeAvatar(TPL, color, 0);
  scene.add(av.group);
  const rd = new Ragdoll(pts, vel, av, 1, 0.28);
  rd.kick(3, V3(rnd(-2, 2), rnd(0, 2), rnd(-2, 2)));
  const c = { av, rd, t: 240, pool: false };
  for (const k of ['R', 'L']) if (sev && sev[k]) { setSevered(av, k, true); addBleed(av.side[k].stump, { strength: 0.8 }); }
  addBleed(av.nose, { strength: 0.35, life: 40 });
  poseFromParticles(av, rd.p, 1, DEAD_FACE, 0.016);
  corpses.push(c);
  if (corpses.length > 10) removeCorpse(corpses[0]);
  return c;
}
function removeCorpse(c) { scene.remove(c.av.group); const i = corpses.indexOf(c); if (i >= 0) corpses.splice(i, 1); }
function updateCorpses(dt) {
  for (let i = corpses.length - 1; i >= 0; i--) {
    const c = corpses[i];
    c.t -= dt;
    if (c.t <= 0) { removeCorpse(c); continue; }
    if (!c.rd.sleep) { c.rd.step(dt); poseFromParticles(c.av, c.rd.p, 1, DEAD_FACE, dt); }
    if (!c.pool && (c.rd.sleep || c.rd.age > 3)) { // blood pool slowly spreading under the body
      c.pool = true;
      const n = groundBelow(c.rd.p[1], gV2);
      if (n) splat('pool', gV2, n, rnd(0.9, 1.3), null, 30);
    }
    if (c.t < 3) { c.av.group.position.y = -(3 - c.t) * 0.2; c.av.group.updateMatrixWorld(true); }
  }
}

// --- per-frame gore update ---
function updateGore(dt) {
  // bleeding
  for (let i = emitters.length - 1; i >= 0; i--) {
    const e = emitters[i];
    e.t += dt;
    if (e.t > e.life || !inScene(e.obj)) { emitters.splice(i, 1); continue; }
    e.obj.getWorldPosition(eP); e.obj.getWorldQuaternion(eQ);
    eD.set(0, 1, 0).applyQuaternion(eQ);
    if (e.artery && e.t < 6) { // pulsing arterial spurts that weaken
      e.nextPulse -= dt;
      if (e.nextPulse <= 0) {
        e.nextPulse = rnd(0.72, 0.85);
        const k = 1 - e.t / 6, n = Math.round(rnd(6, 11) * k + 2);
        for (let j = 0; j < n; j++) spawnDrop(gV2.copy(eP).addScaledVector(eD, 0.03), gV.copy(eD).multiplyScalar(rnd(1.6, 3.4) * k + 0.3).add(tmpV.set(rnd(-0.4, 0.4), rnd(-0.2, 0.4), rnd(-0.4, 0.4))), rnd(0.003, 0.007));
      }
    }
    e.nextDrip -= dt;
    if (e.nextDrip <= 0) { // drips form and fall off
      e.nextDrip = (0.12 + Math.min(2.2, e.t * 0.035)) * rnd(0.6, 1.4) / e.strength;
      spawnDrop(gV2.copy(eP).addScaledVector(eD, 0.02).add(tmpV.set(rnd(-0.012, 0.012), -0.01, rnd(-0.012, 0.012))), tmpV.set(rnd(-0.05, 0.05), -0.05, rnd(-0.05, 0.05)), rnd(0.0045, 0.0085));
    }
  }
  // drops
  let any = false;
  for (let i = 0; i < DROP_N; i++) {
    const d = drops[i];
    if (!d.alive) continue;
    any = true;
    d.age += dt;
    d.v.y -= 9.8 * dt; d.v.multiplyScalar(1 - 0.35 * dt);
    const sp = d.v.length(), steps = Math.min(3, Math.ceil(sp * dt / 0.06) || 1);
    let hit = false;
    for (let k = 0; k < steps && !hit; k++) {
      d.p.addScaledVector(d.v, dt / steps);
      sdScene(d.p, d.r);
      if (SD.d < 0) {
        hit = true;
        d.p.addScaledVector(SD.n, -SD.d - d.r);
        const vt = gV.copy(d.v).addScaledVector(SD.n, -d.v.dot(SD.n));
        const size = d.r * (6 + sp * 1.4);
        splat(size < 0.045 ? 'drop' : 'splat', d.p, SD.n, size, vt);
        if (sp > 4 && Math.random() < 0.5) for (let j = 0; j < 2; j++) spawnDrop(gV2.copy(d.p).addScaledVector(SD.n, 0.01), tmpV.copy(SD.n).multiplyScalar(rnd(0.5, 1.2)).addScaledVector(vt, 0.3).add(eD.set(rnd(-0.4, 0.4), 0, rnd(-0.4, 0.4))), d.r * 0.5);
      }
    }
    if (hit || d.age > 6 || d.p.y < -30) { d.alive = false; dropMesh.setMatrixAt(i, gZero); continue; }
    gQ.setFromUnitVectors(Y, gV.copy(d.v).divideScalar(sp || 1));
    gS.set(d.r, d.r * (1 + Math.min(3, sp * 0.22)), d.r);
    dropMesh.setMatrixAt(i, gM.compose(d.p, gQ, gS));
  }
  if (any || dropMesh.userData.wasAny) dropMesh.instanceMatrix.needsUpdate = true;
  dropMesh.userData.wasAny = any;
  // splats (pools grow)
  for (const set of splatSets) {
    for (let i = 0; i < SPLAT_N; i++) {
      const o = set.list[i];
      if (!o.target) continue;
      if (o.grow && o.age < o.grow) { o.age += dt; o.size = o.target * (0.12 + 0.88 * Math.min(1, Math.sqrt(o.age / o.grow))); set.dirty = true; }
      if (set.dirty) set.m.setMatrixAt(i, gM.compose(o.p, o.q, gS.set(o.size * o.sx, o.size, 1)));
    }
    if (set.dirty) { set.m.instanceMatrix.needsUpdate = true; set.dirty = false; }
  }
  updateSevered(dt);
  updateCorpses(dt);
}

// ---------- audio ----------
const actx = new (window.AudioContext || window.webkitAudioContext)();
const sfxGain = actx.createGain(); sfxGain.connect(actx.destination);
const sfxBuf = Object.create(null);
const silent = actx.createMediaStreamDestination();
function applyVolume() { sfxGain.gain.value = S.master * S.sfx; }
applyVolume();
function playTap(surf, pos, vol) {
  if (!sfxBuf[surf]) return;
  const src = actx.createBufferSource(); src.buffer = sfxBuf[surf];
  src.playbackRate.value = 0.9 + Math.random() * 0.22;
  const g = actx.createGain(); g.gain.value = clamp(vol, 0.05, 1);
  const p = actx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 1.2; p.rolloffFactor = 1.3;
  if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
  src.connect(g).connect(p).connect(sfxGain);
  src.start();
}
function updateListener() {
  const L = actx.listener;
  camera.getWorldPosition(tmpV); camera.getWorldQuaternion(tmpQ);
  const f = tmpV2.set(0, 0, -1).applyQuaternion(tmpQ), u = tmpV3.set(0, 1, 0).applyQuaternion(tmpQ);
  if (L.positionX) {
    L.positionX.value = tmpV.x; L.positionY.value = tmpV.y; L.positionZ.value = tmpV.z;
    L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = u.x; L.upY.value = u.y; L.upZ.value = u.z;
  } else { L.setPosition(tmpV.x, tmpV.y, tmpV.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
}

// ---------- mic ----------
const Mic = { stream: null, analyser: null, data: null, freq: null, mouth: 0, oo: 0, ee: 0, note: '', asking: false };
const micOut = () => Mic.stream || silent.stream;
async function setMic(on) {
  S.mic = on; saveSettings();
  if (on && !Mic.stream) {
    if (Mic.asking) return;
    Mic.asking = true; Mic.note = 'Allow the mic in the pop-up'; uiDirty = true;
    try {
      Mic.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const src = actx.createMediaStreamSource(Mic.stream);
      Mic.analyser = actx.createAnalyser(); Mic.analyser.fftSize = 512;
      Mic.data = new Float32Array(Mic.analyser.fftSize);
      Mic.freq = new Uint8Array(Mic.analyser.frequencyBinCount);
      src.connect(Mic.analyser);
      Mic.note = '';
    } catch (e) { Mic.stream = null; S.mic = false; saveSettings(); Mic.note = 'Mic blocked. Allow it in browser site settings.'; }
    Mic.asking = false;
  }
  if (Mic.stream) {
    const track = Mic.stream.getAudioTracks()[0];
    Mic.stream.getAudioTracks().forEach(t => { t.enabled = S.mic; });
    for (const c of Net.calls.values()) { // swap the silent track for the real mic on open calls
      const pc = c.peerConnection; if (!pc) continue;
      pc.getSenders().forEach(sn => { if (sn.track && sn.track.kind === 'audio' && sn.track !== track) sn.replaceTrack(track).catch(() => {}); });
    }
  }
  uiDirty = true; drawWrist();
}
function micTick(dt) {
  let lvl = 0;
  if (Mic.analyser && S.mic) {
    Mic.analyser.getFloatTimeDomainData(Mic.data);
    let s = 0; for (let i = 0; i < Mic.data.length; i++) s += Mic.data[i] * Mic.data[i];
    lvl = Math.sqrt(s / Mic.data.length);
  }
  const t = clamp((lvl - 0.01) * S.sens / 0.09, 0, 1);
  Mic.mouth += (t - Mic.mouth) * Math.min(1, dt * (t > Mic.mouth ? 30 : 10));
  // rough vowel guess: low spectral centre = "oo/oh" (pucker), high = "ee" (stretch)
  let oo = 0, ee = 0;
  if (t > 0.08 && Mic.freq) {
    Mic.analyser.getByteFrequencyData(Mic.freq);
    const hz = actx.sampleRate / Mic.analyser.fftSize; let sw = 0, sm = 0;
    for (let i = Math.floor(200 / hz); i < Math.min(Mic.freq.length, Math.floor(4000 / hz)); i++) { sw += Mic.freq[i]; sm += Mic.freq[i] * i * hz; }
    if (sw > 0) { const c = sm / sw; oo = clamp((1100 - c) / 500, 0, 1); ee = clamp((c - 1500) / 1000, 0, 1); }
  }
  Mic.oo += (oo * t - Mic.oo) * Math.min(1, dt * 12);
  Mic.ee += (ee * t - Mic.ee) * Math.min(1, dt * 12);
}
let blinkT = 3, blinkV = 0;
function autoBlink(dt) {
  blinkT -= dt;
  if (blinkT < 0) { blinkV = 1; blinkT = 2.5 + Math.random() * 3.5; }
  blinkV = Math.max(0, blinkV - dt * 7);
  return blinkV > 0.5 ? 1 : blinkV * 2;
}

// ---------- player / controllers ----------
const mkHand = () => ({ p: V3(), q: new T.Quaternion(), grip: null, ray: null, src: null, anchored: false, anchor: V3(), lastTap: 0, prev: V3(), curl: [0, 0, 0], btn: {} });
const hands = { R: mkHand(), L: mkHand() };
const vel = V3(), velHist = [], prevRig = V3();
let wasAnchored = false;
const me = { fp: null, mir: null };
const life = { hp: 100, state: 'alive', t: 0, lastHurt: -1e9, rd: null, peak: 0, airVy: 0, sev: { R: false, L: false }, hurt: 0 };
let expr = new Array(13).fill(0);
// Face: 'headset' = real tracking from the headset's face sensors (Quest Pro); otherwise voice-driven
const Face = { mode: 'voice', track: new Array(13).fill(0), lastT: 0 };
// [jaw, smileR, smileL, lidR, lidL, browR, browL, pucker, browTilt(+sad / -angry), stretch, lipRaise, tremble, tears]
const EXPRS = [
  { name: 'Neutral', desc: 'Calm, blank face', v: [0, 0, 0, 0.05, 0.05, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: 'Happy', desc: 'Big smile, soft eyes', v: [0.15, 1, 1, 0.25, 0.25, 0.3, 0.3, 0, 0, 0.1, 0.1, 0, 0] },
  { name: 'Angry', desc: 'Brows down, snarl, glare', v: [0.1, -0.5, -0.5, 0.35, 0.35, -0.9, -0.9, 0, -1, 0.25, 0.7, 0.1, 0] },
  { name: 'Sad', desc: 'Pout, brows tilted up, droopy eyes', v: [0, -0.9, -0.9, 0.45, 0.45, 0.15, 0.15, 0.15, 1, 0, 0, 0.1, 0] },
  { name: 'Shocked', desc: 'Jaw drop, huge eyes, brows up', v: [0.85, 0, 0, -0.8, -0.8, 1, 1, 0.35, 0.2, 0, 0.2, 0, 0] },
  { name: 'Scared', desc: 'Wide eyes, stretched mouth, shaking', v: [0.35, -0.4, -0.4, -0.7, -0.7, 0.8, 0.8, 0, 0.9, 1, 0.3, 0.55, 0] },
  { name: 'Crying', desc: 'Sobbing with real tears', v: [0.2, -1, -1, 0.6, 0.6, 0.35, 0.35, 0, 1, 0.4, 0.5, 0.8, 1] }
];
const Expr = { sel: -1, cur: -1, phase: 'idle', t: 0, W: 0, sob: 0 };
function pickExpr(i) { // tap = starts in 1 s, lasts 8-20 s; tap the same one again = stop
  if (Expr.sel === i && Expr.phase !== 'idle') { Expr.phase = 'idle'; Expr.sel = -1; }
  else { Expr.sel = i; Expr.phase = 'pending'; Expr.t = 1; }
  uiDirty = true; drawWrist();
}
function exprTick(dt) {
  if (Expr.phase === 'pending') {
    Expr.t -= dt;
    if (Expr.t <= 0) { Expr.phase = 'active'; Expr.cur = Expr.sel; Expr.t = 8 + Math.random() * 12; Expr.sob = 0; uiDirty = true; drawWrist(); }
  } else if (Expr.phase === 'active') {
    const sec = Math.ceil(Expr.t);
    Expr.t -= dt;
    if (Expr.t <= 0) { Expr.phase = 'idle'; Expr.sel = -1; uiDirty = true; drawWrist(); }
    else if (Math.ceil(Expr.t) !== sec) { if (uiOpen) uiDirty = true; drawWrist(); }
  }
  Expr.W += ((Expr.phase === 'active' ? 1 : 0) - Expr.W) * Math.min(1, dt * 7);
}
function readHeadsetFace(frame) {
  let ex = null;
  try { ex = frame && frame.expressions; } catch (e) {}
  if (!ex) return false;
  const E = {};
  try { for (const [k, v] of ex) E[String(k).toLowerCase()] = +v || 0; }
  catch (e) { try { ex.forEach((v, k) => { E[String(k).toLowerCase()] = +v || 0; }); } catch (e2) { return false; } }
  if (!Object.keys(E).length) return false;
  const g = (base, side) => {
    if (!side) return E[base] || 0;
    const w = side === 'l' ? 'left' : 'right'; let sum = 0, n = 0;
    for (const k of [base + '_' + side, base + '_' + w, base + '_' + side + '_top', base + '_' + side + '_bottom', base + '_' + w + '_top', base + '_' + w + '_bottom']) if (E[k] !== undefined) { sum += E[k]; n++; }
    return n ? sum / n : 0;
  };
  const avg = (b) => (g(b, 'l') + g(b, 'r')) / 2, t = Face.track;
  t[0] = g('jaw_drop');
  t[1] = clamp(g('lip_corner_puller', 'r') - g('lip_corner_depressor', 'r'), -1, 1);
  t[2] = clamp(g('lip_corner_puller', 'l') - g('lip_corner_depressor', 'l'), -1, 1);
  t[3] = clamp(g('eyes_closed', 'r') + 0.4 * g('lid_tightener', 'r') - 0.8 * g('upper_lid_raiser', 'r'), -0.8, 1);
  t[4] = clamp(g('eyes_closed', 'l') + 0.4 * g('lid_tightener', 'l') - 0.8 * g('upper_lid_raiser', 'l'), -0.8, 1);
  t[5] = clamp((g('inner_brow_raiser', 'r') + g('outer_brow_raiser', 'r')) * 0.6 - g('brow_lowerer', 'r'), -1, 1);
  t[6] = clamp((g('inner_brow_raiser', 'l') + g('outer_brow_raiser', 'l')) * 0.6 - g('brow_lowerer', 'l'), -1, 1);
  t[7] = Math.max(g('lip_pucker', 'r'), g('lip_pucker', 'l'), g('lip_funneler', 'r'), g('lip_funneler', 'l'));
  t[8] = clamp(avg('inner_brow_raiser') - 0.5 * avg('outer_brow_raiser') - 0.6 * avg('brow_lowerer'), -1, 1);
  t[9] = avg('lip_stretcher');
  t[10] = Math.max(avg('upper_lip_raiser'), 0.6 * avg('nose_wrinkler'));
  t[11] = 0; t[12] = 0;
  if (Face.mode !== 'headset') { Face.mode = 'headset'; uiDirty = true; drawWrist(); }
  Face.lastT = performance.now();
  return true;
}
function buildExpr(dt) {
  if (Face.mode === 'headset' && performance.now() - Face.lastT > 2000) { Face.mode = 'voice'; uiDirty = true; drawWrist(); }
  exprTick(dt);
  let base, bl = 0;
  if (Face.mode === 'headset') base = Face.track.slice();
  else {
    bl = autoBlink(dt);
    const m = Mic.mouth;
    base = [m * (1 - 0.4 * Mic.oo), 0.35 * Mic.ee, 0.35 * Mic.ee, 0, 0, m * 0.35, m * 0.35, Mic.oo, 0, 0, 0, 0, 0];
  }
  if (Expr.W > 0.005 && Expr.cur >= 0) {
    const P = EXPRS[Expr.cur], v = P.v, w = Expr.W;
    for (let i = 1; i < 13; i++) base[i] += (v[i] - base[i]) * w;
    let jaw = v[0];
    if (P.name === 'Crying') { Expr.sob += dt; jaw += 0.3 * Math.pow(Math.max(0, Math.sin(Expr.sob * 4.5)), 2); } // sobbing gasps
    base[0] = Math.max(base[0], jaw * w); // you can still talk over any face
  }
  base[3] += (1 - base[3]) * bl; base[4] += (1 - base[4]) * bl;
  return base;
}

const wrist = textPlane(0.16, 0.1, 256, 160, (x, w, h) => {
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h);
  x.fillStyle = 'rgba(12,24,19,.85)'; x.fillRect(0, 0, w, h);
  const hp = life.hp;
  x.fillStyle = '#2a1414'; x.fillRect(12, 8, 232, 18);
  x.fillStyle = hp > 60 ? '#7fd36b' : hp > 30 ? '#e8b64a' : '#e0453a'; x.fillRect(12, 8, 232 * hp / 100, 18);
  x.fillStyle = '#fff'; x.font = 'bold 15px system-ui'; x.fillText('HP ' + Math.ceil(hp), 16, 22);
  x.translate(0, 32);
  x.fillStyle = '#7fd36b'; x.font = 'bold 26px system-ui'; x.fillText('ROOM ' + ROOM.toUpperCase(), 12, 34);
  x.fillStyle = '#fff'; x.font = '22px system-ui'; x.fillText((remotes.size + 1) + ' / ' + MAX_PLAYERS + ' players', 12, 66);
  x.fillStyle = S.mic ? '#cfe' : '#ff9a8b'; x.fillText(S.mic ? 'Mic ON  (Y = off)' : 'Mic OFF (Y = on)', 12, 96);
  x.fillStyle = '#9fb5ab'; x.font = '16px system-ui';
  x.fillText(Net.state + (Expr.phase === 'active' ? '  ·  ' + EXPRS[Expr.cur].name + ' ' + Math.ceil(Expr.t) + 's' : Expr.phase === 'pending' ? '  ·  ' + EXPRS[Expr.sel].name + '…' : (Face.mode === 'headset' ? '  ·  Face tracked' : '')), 12, 120);
});
wrist.position.set(0.035, 0.02, 0.09); wrist.rotation.set(-1.1, 0, 1.3);
wrist.layers.set(5);
const drawWrist = () => wrist.userData.redraw();

const laser = new T.Line(new T.BufferGeometry().setFromPoints([V3(0, 0, 0), V3(0, 0, -1)]), new T.LineBasicMaterial({ color: 0x9cff86 }));
laser.layers.set(5); laser.visible = false;
const dot = new T.Mesh(new T.SphereGeometry(0.008, 8, 6), new T.MeshBasicMaterial({ color: 0xffffff }));
dot.layers.set(5); dot.visible = false;

for (let i = 0; i < 2; i++) {
  const g = renderer.xr.getControllerGrip(i), r = renderer.xr.getController(i);
  rig.add(g); rig.add(r);
  const hook = (obj, field) => {
    obj.addEventListener('connected', e => {
      const k = e.data.handedness === 'left' ? 'L' : 'R';
      hands[k][field] = obj; hands[k].src = e.data;
      if (field === 'grip' && k === 'L') obj.add(wrist);
      if (field === 'ray' && k === 'R') obj.add(laser);
    });
    obj.addEventListener('disconnected', () => { for (const k in hands) if (hands[k][field] === obj) hands[k][field] = null; });
  };
  hook(g, 'grip'); hook(r, 'ray');
}
function pressed(h, i) { // edge-detected button press
  const gp = h.src && h.src.gamepad, b = gp && gp.buttons[i], now = !!(b && b.pressed), was = !!h.btn[i];
  h.btn[i] = now;
  return now && !was;
}
function readCurls(h) {
  const gp = h.src && h.src.gamepad; if (!gp) return [0, 0, 0];
  const b = gp.buttons, v = i => (b[i] ? (b[i].value || (b[i].pressed ? 1 : 0)) : 0);
  let thumb = 0;
  [3, 4, 5].forEach(i => { if (b[i] && b[i].pressed) thumb = 1; else if (b[i] && b[i].touched) thumb = Math.max(thumb, 0.55); });
  return [thumb, v(0), v(1)];
}

const scaleNow = () => BASE_SCALE * S.height;
function applyHeight() { // rescale around the player so they don't slide
  camera.getWorldPosition(tmpV);
  rig.scale.setScalar(scaleNow());
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(tmpV2);
  rig.position.x += tmpV.x - tmpV2.x; rig.position.z += tmpV.z - tmpV2.z;
  hands.R.anchored = hands.L.anchored = false;
}
function respawn() {
  rig.rotation.set(0, 0, 0);
  rig.scale.setScalar(scaleNow());
  const s = scaleNow();
  rig.position.set(SPAWN.x - camera.position.x * s, 0.02, SPAWN.z - camera.position.z * s);
  vel.set(0, 0, 0); velHist.length = 0;
  hands.R.anchored = hands.L.anchored = false;
}
const camW = V3(), gripW = V3();
function handTarget(h, out) { // arm length stretches your reach away from your head
  h.grip.getWorldPosition(out);
  return out.sub(camW).multiplyScalar(S.arm).add(camW);
}
// ---------- health, fall damage, ragdoll, death ----------
const PAIN_FACE = [0.4, -0.6, -0.6, 0.95, 0.95, -0.3, -0.3, 0, 0.7, 0.7, 0.4, 0.35, 0];
const sevStr = () => (life.sev.R ? 'R' : '') + (life.sev.L ? 'L' : '');
function handleButtons(dt) { // left stick click = settings, Y = mic, right stick = turn
  if (pressed(hands.L, 3)) toggleSettings();
  if (pressed(hands.L, 5)) setMic(!S.mic);
  const gpR = hands.R.src && hands.R.src.gamepad;
  if (gpR && gpR.axes.length >= 4) {
    const ax = gpR.axes[2];
    if (S.turn === 'snap') {
      if (Math.abs(ax) > 0.7 && snapReady) { turn(ax > 0 ? -Math.PI / 4 : Math.PI / 4, true); snapReady = false; }
      if (Math.abs(ax) < 0.3) snapReady = true;
    } else if (S.turn === 'smooth' && Math.abs(ax) > 0.2) turn(-ax * 2.6 * dt);
  }
}
function teleportTo(L) { // teleport pads at the tower base
  const s = scaleNow(), d = L.d || [0, -1], yaw = Math.atan2(-d[0], -d[1]);
  rig.rotation.set(0, yaw, 0);
  const cl = V3(camera.position.x * s, 0, camera.position.z * s).applyAxisAngle(Y, yaw);
  const tx = TOWER.x + (L.d ? d[0] * 3 : 0), tz = TOWER.z + (L.d ? d[1] * 3 : 0);
  rig.position.set(tx - cl.x, L.h + 0.03, tz - cl.z);
  vel.set(0, 0, 0); velHist.length = 0; wasAnchored = false;
  hands.R.anchored = hands.L.anchored = false;
  life.peak = L.h;
  playTap('metal', V3(tx, L.h, tz), 0.6);
}
function landImpact(drop, now) {
  const dmg = drop >= 80 ? 100 : drop >= 50 ? 70 : 30;
  const chance = drop >= 80 ? 0.4 : drop >= 50 ? 0.2 : drop >= 30 ? 0.1 : 0;
  rig.updateMatrixWorld(true); camera.getWorldPosition(camW);
  const at = V3(camW.x, rig.position.y + 0.1, camW.z), impact = V3(vel.x, -life.airVy, vel.z);
  let lost = '';
  if (Math.random() < chance) { const o = ['R', 'L'].filter(k => !life.sev[k]); if (o.length) lost = o[Math.floor(Math.random() * o.length)]; }
  life.hp = Math.max(0, life.hp - dmg); life.lastHurt = now; life.hurt = Math.min(1, 0.35 + dmg / 100);
  bloodBurst(at, dmg);
  playTap('wound', at, 1);
  if (lost) severLocal(lost);
  netSend({ t: 'hurt', d: dmg, p: [at.x, at.y, at.z].map(r3), h: lost });
  if (life.hp <= 0) die(at, impact); else knockdown(dmg >= 70 ? 5 : 3, impact, dmg);
  drawWrist();
}
function severLocal(k) {
  spawnSeveredHand(me.mir, k, V3(rnd(-2.5, 2.5), rnd(2, 4.5), rnd(-2.5, 2.5)), S.color);
  me.mir.side[k].hand.getWorldPosition(tmpV3);
  setSevered(me.fp, k, true); setSevered(me.mir, k, true); life.sev[k] = true;
  addBleed(me.fp.side[k].stump, { artery: true, strength: 1.2 });
  playTap('limb', tmpV3, 1);
}
function knockdown(sec, impact, dmg) { // bouncy ragdoll; your view rides along with the head
  const v = V3(impact.x * 0.5 + rnd(-1.5, 1.5), Math.min(7, Math.abs(impact.y) * 0.35), impact.z * 0.5 + rnd(-1.5, 1.5));
  life.rd = new Ragdoll(avatarParticles(me.mir), v, me.mir, S.arm, 0.78);
  life.rd.kick(3, V3(rnd(-3, 3), rnd(0, 2), rnd(-3, 3)));
  life.rd.kick(6, V3(rnd(-4, 4), rnd(0, 4), rnd(-4, 4)));
  life.rd.kick(9, V3(rnd(-4, 4), rnd(0, 4), rnd(-4, 4)));
  life.state = 'ragdoll'; life.t = sec;
  hands.R.anchored = hands.L.anchored = false;
  if (dmg >= 70) addBleed(me.mir.nose, { strength: 0.6, life: 20 });
}
function ragdollTick(dt) {
  const rd = life.rd; rd.step(dt);
  rig.updateMatrixWorld(true); camera.getWorldPosition(camW);
  rig.position.x += rd.p[3].x - camW.x; rig.position.y += rd.p[3].y + 0.05 - camW.y; rig.position.z += rd.p[3].z - camW.z;
  rig.updateMatrixWorld(true); camera.getWorldPosition(camW);
  hands.R.p.copy(rd.p[6]); hands.L.p.copy(rd.p[9]);
  hands.R.curl = LIMP.slice(); hands.L.curl = LIMP.slice();
  life.t -= dt;
  if (life.t <= 0) { // get back up
    life.state = 'alive'; life.rd = null;
    vel.set(0, 0, 0); velHist.length = 0; wasAnchored = false;
    hands.R.anchored = hands.L.anchored = false;
    life.peak = rig.position.y;
  }
}
function die(at, impact) {
  playTap('major', at, 1);
  bloodBurst(at, 160, 1.4);
  const pts = avatarParticles(me.mir), v = V3(impact.x * 0.3, Math.min(3, Math.abs(impact.y) * 0.12), impact.z * 0.3);
  spawnCorpse(S.color, pts, v, life.sev);
  const pp = []; pts.forEach(q => pp.push(r3(q.x), r3(q.y), r3(q.z)));
  netSend({ t: 'die', pp, v: [v.x, v.y, v.z].map(r3), sv: sevStr(), c: S.color, p: [at.x, at.y, at.z].map(r3) });
  life.state = 'dead'; life.t = 4.5; life.rd = null;
  me.fp.group.visible = me.mir.group.visible = false;
  vel.set(0, 0, 0); hands.R.anchored = hands.L.anchored = false;
}
function respawnAlive() {
  life.hp = 100; life.state = 'alive'; life.rd = null; life.t = 0; life.hurt = 0;
  for (const k of ['R', 'L']) { setSevered(me.fp, k, false); setSevered(me.mir, k, false); life.sev[k] = false; }
  me.fp.group.visible = me.mir.group.visible = true;
  respawn();
  life.peak = rig.position.y;
  drawWrist();
}
function updateVR(dt, now) {
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(camW);
  handleButtons(dt);
  if (life.state === 'dead') { life.t -= dt; if (life.t <= 0) respawnAlive(); return; }
  if (life.state === 'ragdoll') { ragdollTick(dt); return; }
  const offsets = V3(); let nOff = 0;
  for (const k of ['R', 'L']) {
    const h = hands[k];
    if (!h.grip) continue;
    handTarget(h, gripW);
    sdScene(gripW, 0.045);
    if (h.anchored) {
      if (SD.d > 0.03 || gripW.distanceTo(h.anchor) > 0.6) h.anchored = false;
      else { offsets.add(tmpV.subVectors(h.anchor, gripW)); nOff++; }
    } else if (SD.d < 0) {
      if (SD.col && SD.col.pad) { teleportTo(SD.col.pad); return; }
      h.anchored = true;
      h.anchor.copy(gripW).addScaledVector(SD.n, -SD.d);
      offsets.add(tmpV.subVectors(h.anchor, gripW)); nOff++;
      const speed = h.prev.distanceTo(gripW) / Math.max(dt, 0.005);
      if (now - h.lastTap > 0.12 && speed > 0.25) {
        h.lastTap = now;
        const vol = clamp(speed / 3, 0.12, 1);
        playTap(SD.surf, h.anchor, vol);
        netSend({ t: 'tap', s: SD.surf, p: [h.anchor.x, h.anchor.y, h.anchor.z].map(r3), v: r3(vol) });
        const ha = h.src && h.src.gamepad && h.src.gamepad.hapticActuators && h.src.gamepad.hapticActuators[0];
        if (ha && ha.pulse) ha.pulse(vol * 0.6, 35);
      }
    }
    h.prev.copy(gripW);
  }
  prevRig.copy(rig.position);
  let hitBody = false;
  if (nOff) { rig.position.addScaledVector(offsets, 1 / nOff); vel.set(0, 0, 0); hitBody = bodyCollide(); }
  else {
    if (wasAnchored && velHist.length) {
      const avg = V3(); velHist.forEach(v => avg.add(v)); avg.divideScalar(velHist.length).multiplyScalar(1.15);
      if (avg.length() > 8) avg.setLength(8);
      vel.copy(avg);
    }
    vel.y -= 9.8 * dt;
    vel.multiplyScalar(1 - 0.15 * dt);
    const n = Math.min(6, Math.max(1, Math.ceil(vel.length() * dt / 0.12))); // sub-steps so fast falls can't tunnel
    for (let k = 0; k < n; k++) {
      life.airVy = vel.y;
      rig.position.addScaledVector(vel, dt / n);
      if (bodyCollide()) { hitBody = true; break; }
    }
  }
  wasAnchored = nOff > 0;
  const step = V3().subVectors(rig.position, prevRig).divideScalar(Math.max(dt, 0.005));
  if (nOff) { velHist.push(step); if (velHist.length > 6) velHist.shift(); } else velHist.length = 0;
  // fall damage: measured from the highest point since you last touched anything
  if (!(nOff || hitBody)) life.peak = Math.max(life.peak, rig.position.y);
  else {
    const drop = life.peak - rig.position.y;
    if (drop >= 20 && life.airVy < -8) { landImpact(drop, now); return; }
    life.peak = rig.position.y;
  }
  if (now - life.lastHurt > 15 && life.hp < 100) { // slow healing after 15 s without damage
    const before = Math.ceil(life.hp); life.hp = Math.min(100, life.hp + 2 * dt);
    if (Math.ceil(life.hp) !== before) drawWrist();
  }
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(camW);
  for (const k of ['R', 'L']) {
    const h = hands[k];
    if (h.grip) {
      if (h.anchored) h.p.copy(h.anchor); else handTarget(h, h.p);
      h.grip.getWorldQuaternion(h.q);
      h.curl = readCurls(h);
    } else {
      h.p.copy(camW); h.p.y -= 0.45; h.p.x += k === 'R' ? 0.25 : -0.25;
      camera.getWorldQuaternion(h.q);
    }
  }
}
let snapReady = true;
function turn(a, drop) {
  camera.getWorldPosition(tmpV);
  rig.position.sub(tmpV).applyAxisAngle(Y, a).add(tmpV);
  rig.rotation.y += a;
  if (drop) for (const k in hands) hands[k].anchored = false;
}
function bodyCollide() {
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(tmpV3);
  const footR = 0.14; let hit = false;
  for (let it = 0; it < 3; it++) { // your real floor
    tmpV.set(tmpV3.x, rig.position.y + footR, tmpV3.z);
    sdScene(tmpV, footR);
    if (SD.d >= 0) break;
    rig.position.addScaledVector(SD.n, -SD.d); tmpV3.addScaledVector(SD.n, -SD.d);
    const vn = vel.dot(SD.n); if (vn < 0) vel.addScaledVector(SD.n, -vn);
    hit = true;
  }
  for (let it = 0; it < 3; it++) { // head
    sdScene(tmpV3, 0.13);
    if (SD.d >= 0) break;
    rig.position.addScaledVector(SD.n, -SD.d); tmpV3.addScaledVector(SD.n, -SD.d);
    const vn = vel.dot(SD.n); if (vn < 0) vel.addScaledVector(SD.n, -vn);
    hit = true;
  }
  if (rig.position.y < -20) { respawn(); life.peak = rig.position.y; }
  return hit;
}

// ---------- damage vignette + death screen ----------
const hurtCv = document.createElement('canvas'); hurtCv.width = hurtCv.height = 256;
{ const x = hurtCv.getContext('2d'), g = x.createRadialGradient(128, 128, 40, 128, 128, 128);
  g.addColorStop(0, 'rgba(120,0,0,0)'); g.addColorStop(0.55, 'rgba(120,0,0,0.35)'); g.addColorStop(1, 'rgba(90,0,0,1)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256); }
const hurtTex = new T.CanvasTexture(hurtCv); hurtTex.encoding = T.sRGBEncoding;
const hurtPlane = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: hurtTex, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
hurtPlane.position.z = -0.2; hurtPlane.renderOrder = 998; hurtPlane.layers.set(5); hurtPlane.visible = false;
camera.add(hurtPlane);
const deathPanel = textPlane(1.6, 1.6, 512, 512, (x, w, h) => {
  x.fillStyle = 'rgba(28,0,0,0.9)'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#ff4a3a'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 76px system-ui,sans-serif'; x.fillText('YOU DIED', w / 2, h / 2 - 20);
  x.fillStyle = '#e6c9c4'; x.font = '28px system-ui'; x.fillText('Respawning…', w / 2, h / 2 + 50);
});
deathPanel.material.depthTest = false; deathPanel.renderOrder = 999; deathPanel.layers.set(5); deathPanel.position.z = -0.5; deathPanel.visible = false;
camera.add(deathPanel);
function updateOverlay(dt) {
  life.hurt = Math.max(0, life.hurt - dt * 0.9);
  const o = Math.min(0.95, Math.max(life.hurt, Math.max(0, (60 - life.hp) / 60) * 0.4, life.state === 'ragdoll' ? 0.3 : 0));
  hurtPlane.material.opacity = o; hurtPlane.visible = o > 0.01;
  deathPanel.visible = life.state === 'dead';
}

// ---------- settings panel (left stick click) ----------
const UIW = 1024, UIH = 1330, ROW0 = 215, ROWH = 96, XROW0 = 215, XROWH = 118;
const pct = v => Math.round(v * 100) + '%';
const CTRL = [
  { t: 'slider', k: 'height', label: 'Height', min: 0.7, max: 1.3, fmt: pct },
  { t: 'slider', k: 'arm', label: 'Arm length', min: 0.8, max: 1.4, fmt: pct },
  { t: 'slider', k: 'master', label: 'Master volume', min: 0, max: 1, fmt: pct },
  { t: 'slider', k: 'voice', label: 'Voice chat volume', min: 0, max: 1, fmt: pct },
  { t: 'slider', k: 'sfx', label: 'Effects volume', min: 0, max: 1, fmt: pct },
  { t: 'toggle', k: 'mic', label: 'Microphone' },
  { t: 'slider', k: 'sens', label: 'Mouth sensitivity', min: 0.5, max: 2, fmt: pct },
  { t: 'choice', k: 'turn', label: 'Turning', opts: ['snap', 'smooth', 'off'], names: ['Snap', 'Smooth', 'Off'] },
  { t: 'swatch', k: 'color', label: 'Fur colour' },
  { t: 'buttons', btns: [{ id: 'name', label: 'New name' }, { id: 'respawn', label: 'Respawn' }] }
];
let uiDirty = true, uiOpen = false, uiHover = null, uiDrag = -1, uiTab = 'general';
const ui = textPlane(0.56, 0.56 * UIH / UIW, UIW, UIH, drawUI);
ui.layers.set(5);
function rr(x, X, y, w, h, r) { x.beginPath(); x.moveTo(X + r, y); x.arcTo(X + w, y, X + w, y + h, r); x.arcTo(X + w, y + h, X, y + h, r); x.arcTo(X, y + h, X, y, r); x.arcTo(X, y, X + w, y, r); x.closePath(); }
function drawFaceIcon(x, cx, cy, r, v) {
  x.save();
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = '#3c5560'; x.fill();
  x.beginPath(); x.ellipse(cx, cy + r * 0.12, r * 0.78, r * 0.72, 0, 0, Math.PI * 2); x.fillStyle = '#b9ab98'; x.fill();
  const lid = v[3], brow = v[5], tilt = v[8], ey = cy - r * 0.12;
  x.lineCap = 'round';
  for (const s of [-1, 1]) {
    const ex = cx + s * r * 0.32, eh = Math.max(r * 0.02, r * 0.15 * (1 - lid));
    x.beginPath(); x.ellipse(ex, ey, r * 0.14, eh, 0, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
    if (eh > r * 0.05) { x.beginPath(); x.arc(ex, ey, lid < -0.3 ? r * 0.04 : r * 0.07, 0, Math.PI * 2); x.fillStyle = '#111'; x.fill(); }
    const by = ey - r * 0.28 - brow * r * 0.1;
    x.beginPath(); x.moveTo(cx + s * r * 0.12, by - tilt * r * 0.1); x.lineTo(cx + s * r * 0.5, by + tilt * r * 0.06);
    x.lineWidth = r * 0.08; x.strokeStyle = '#1d1a17'; x.stroke();
    if (v[12] > 0) { x.beginPath(); x.ellipse(ex + s * r * 0.05, ey + r * 0.32, r * 0.05, r * 0.1, 0, 0, Math.PI * 2); x.fillStyle = '#7fc8ff'; x.fill(); }
  }
  const my = cy + r * 0.42, mw = r * (0.32 - v[7] * 0.12 + v[9] * 0.15), sm = v[1];
  if (v[0] > 0.3) { x.beginPath(); x.ellipse(cx, my, mw * 0.8, r * (0.06 + v[0] * 0.2), 0, 0, Math.PI * 2); x.fillStyle = '#2a1414'; x.fill(); }
  else { x.beginPath(); x.moveTo(cx - mw, my - sm * r * 0.08); x.quadraticCurveTo(cx, my + sm * r * 0.25, cx + mw, my - sm * r * 0.08); x.lineWidth = r * 0.07; x.strokeStyle = '#2a1414'; x.stroke(); }
  x.restore();
}
function drawUI(x, w, h) {
  x.clearRect(0, 0, w, h);
  rr(x, 0, 0, w, h, 40); x.fillStyle = 'rgba(10,22,17,.94)'; x.fill();
  x.lineWidth = 4; x.strokeStyle = '#2d5a45'; x.stroke();
  x.fillStyle = '#e9f2ec'; x.font = 'bold 60px system-ui,sans-serif'; x.textBaseline = 'middle'; x.textAlign = 'left';
  x.fillText('SETTINGS', 60, 72);
  const hv = id => uiHover && uiHover.id === id;
  rr(x, 834, 36, 130, 72, 18); x.fillStyle = hv('close') ? '#3d6b55' : '#22412f'; x.fill();
  x.fillStyle = '#fff'; x.font = 'bold 34px system-ui'; x.textAlign = 'center'; x.fillText('Close', 899, 73);
  [['general', 'General', 60], ['faces', 'Expressions', 519]].forEach(([id, label, X]) => {
    rr(x, X, 128, 445, 66, 18);
    x.fillStyle = uiTab === id ? '#7fd36b' : (hv('tab:' + id) ? '#3d6b55' : '#22412f'); x.fill();
    x.fillStyle = uiTab === id ? '#0b1a0e' : '#fff'; x.font = 'bold 34px system-ui'; x.textAlign = 'center'; x.fillText(label, X + 222, 162);
  });
  if (uiTab === 'general') {
    CTRL.forEach((c, i) => {
      const y = ROW0 + i * ROWH;
      x.textAlign = 'left'; x.fillStyle = '#e9f2ec'; x.font = 'bold 34px system-ui,sans-serif';
      if (c.label) x.fillText(c.label, 60, y + 28);
      const v = S[c.k];
      if (c.t === 'slider') {
        x.textAlign = 'right'; x.fillStyle = '#9fd38a'; x.font = '32px system-ui'; x.fillText(c.fmt(v), 964, y + 28);
        const t = (v - c.min) / (c.max - c.min);
        rr(x, 60, y + 62, 904, 14, 7); x.fillStyle = '#23392f'; x.fill();
        rr(x, 60, y + 62, 904 * t, 14, 7); x.fillStyle = '#7fd36b'; x.fill();
        x.beginPath(); x.arc(60 + 904 * t, y + 69, hv(i) || uiDrag === i ? 25 : 21, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
      } else if (c.t === 'toggle') {
        rr(x, 824, y + 2, 140, 56, 28); x.fillStyle = v ? '#7fd36b' : (hv(i) ? '#4a5a52' : '#34423b'); x.fill();
        x.beginPath(); x.arc(v ? 936 : 852, y + 30, 22, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
        x.textAlign = 'left'; x.font = '28px system-ui'; x.fillStyle = Mic.note ? '#ffb19e' : '#8fa89d';
        x.fillText(Mic.note || (v ? 'On: others can hear you' : 'Off: nobody can hear you'), 60, y + 72);
      } else if (c.t === 'choice') {
        c.opts.forEach((o, k) => {
          const X = 400 + k * 190;
          rr(x, X, y + 2, 176, 60, 16); x.fillStyle = v === o ? '#7fd36b' : (uiHover && uiHover.id === i && uiHover.sub === k ? '#3d6b55' : '#22412f'); x.fill();
          x.fillStyle = v === o ? '#0b1a0e' : '#fff'; x.textAlign = 'center'; x.font = 'bold 30px system-ui'; x.fillText(c.names[k], X + 88, y + 33);
        });
      } else if (c.t === 'swatch') {
        COLORS.forEach((col, k) => {
          const X = 92 + k * 112;
          x.beginPath(); x.arc(X, y + 68, 24, 0, Math.PI * 2); x.fillStyle = col; x.fill();
          if (v === col || (uiHover && uiHover.id === i && uiHover.sub === k)) { x.lineWidth = 6; x.strokeStyle = v === col ? '#fff' : '#9fd38a'; x.stroke(); }
        });
      } else if (c.t === 'buttons') {
        c.btns.forEach((b, k) => {
          const X = 60 + k * 464;
          rr(x, X, y + 10, 440, 74, 20); x.fillStyle = hv(b.id) ? '#3d6b55' : '#22412f'; x.fill();
          x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = 'bold 34px system-ui'; x.fillText(b.label, X + 220, y + 47);
        });
      }
    });
  } else {
    EXPRS.forEach((E, i) => {
      const y = XROW0 + i * XROWH, on = Expr.sel === i && Expr.phase !== 'idle';
      rr(x, 60, y + 6, 904, 104, 22);
      x.fillStyle = on ? '#2f5f3f' : (hv('expr:' + i) ? '#2a4a3a' : '#17291f'); x.fill();
      if (on) { x.lineWidth = 4; x.strokeStyle = '#7fd36b'; x.stroke(); }
      drawFaceIcon(x, 126, y + 58, 40, E.v);
      x.textAlign = 'left'; x.fillStyle = '#fff'; x.font = 'bold 40px system-ui'; x.fillText(E.name, 196, y + 42);
      x.fillStyle = '#8fa89d'; x.font = '26px system-ui'; x.fillText(E.desc, 196, y + 84);
      if (on) {
        x.textAlign = 'right'; x.font = 'bold 32px system-ui'; x.fillStyle = '#9fd38a';
        x.fillText(Expr.phase === 'pending' ? 'Starting…' : 'ON · ' + Math.ceil(Expr.t) + 's', 940, y + 58);
      }
    });
    x.textAlign = 'left'; x.fillStyle = '#cfe0d6'; x.font = '28px system-ui';
    x.fillText('Pick one: 1 second later your face does it for 8–20 seconds.', 60, 1082);
    x.fillText('Everyone sees it. Tap it again to stop early.', 60, 1122);
  }
  x.textAlign = 'left'; x.fillStyle = '#e9f2ec'; x.font = 'bold 32px system-ui';
  x.fillText(S.name + '  ·  Room ' + ROOM.toUpperCase() + '  ·  ' + (remotes.size + 1) + ' players', 60, 1210);
  x.fillStyle = Face.mode === 'headset' ? '#9fd38a' : '#cfe0d6'; x.font = '28px system-ui';
  x.fillText(Face.mode === 'headset' ? 'Face: tracked by your headset' : 'Face: follows your voice + the Expressions tab', 60, 1254);
  x.fillStyle = '#8fa89d'; x.font = '26px system-ui';
  x.fillText('Point with your right hand, pull trigger. Click left stick to close.', 60, 1300);
}
function uiHit(px, py) {
  if (px > 834 && px < 964 && py > 36 && py < 108) return { id: 'close' };
  if (py > 128 && py < 194 && px > 60 && px < 964) return { id: px < 512 ? 'tab:general' : 'tab:faces' };
  if (uiTab === 'faces') {
    const i = Math.floor((py - XROW0) / XROWH);
    return (i >= 0 && i < EXPRS.length && px > 60 && px < 964) ? { id: 'expr:' + i } : null;
  }
  const i = Math.floor((py - ROW0) / ROWH);
  if (i < 0 || i >= CTRL.length) return null;
  const c = CTRL[i], y = ROW0 + i * ROWH, ly = py - y;
  if (c.t === 'slider' && ly > 38) return { id: i };
  if (c.t === 'toggle' && px > 790 && ly < 66) return { id: i };
  if (c.t === 'choice' && px > 400 && ly < 70) { const k = Math.floor((px - 400) / 190); if (k >= 0 && k < 3) return { id: i, sub: k }; }
  if (c.t === 'swatch' && ly > 38) { const k = Math.round((px - 92) / 112); if (k >= 0 && k < COLORS.length && Math.abs(px - (92 + k * 112)) < 44) return { id: i, sub: k }; }
  if (c.t === 'buttons' && ly > 6) return { id: c.btns[px < 512 ? 0 : 1].id };
  return null;
}
function sliderSet(i, px) {
  const c = CTRL[i];
  S[c.k] = Math.round((c.min + clamp((px - 60) / 904, 0, 1) * (c.max - c.min)) * 100) / 100;
  settingChanged(c.k);
}
function uiClick(hit, px) {
  if (!hit) return;
  if (hit.id === 'close') return toggleSettings();
  if (hit.id === 'tab:general' || hit.id === 'tab:faces') { uiTab = hit.id.slice(4); uiDirty = true; return; }
  if (typeof hit.id === 'string' && hit.id.startsWith('expr:')) { pickExpr(+hit.id.slice(5)); return; }
  if (hit.id === 'name') { S.name = randName(); settingChanged('name'); return; }
  if (hit.id === 'respawn') { respawnAlive(); return; }
  const c = CTRL[hit.id]; if (!c) return;
  if (c.t === 'slider') { uiDrag = hit.id; sliderSet(hit.id, px); }
  else if (c.t === 'toggle') setMic(!S.mic);
  else if (c.t === 'choice') { S.turn = c.opts[hit.sub]; settingChanged('turn'); }
  else if (c.t === 'swatch') { S.color = COLORS[hit.sub]; settingChanged('color'); }
}
function settingChanged(k) {
  if (k === 'height') applyHeight();
  if (k === 'master' || k === 'sfx') applyVolume();
  if (k === 'color' && me.fp) { setFur(me.fp, S.color); setFur(me.mir, S.color); }
  saveSettings(); uiDirty = true;
}
function toggleSettings() {
  uiOpen = !uiOpen;
  if (uiOpen) { // put the panel in front of you
    tmpV.set(0, 0, -1).applyQuaternion(camera.quaternion); tmpV.y = 0; tmpV.normalize();
    ui.position.copy(camera.position).addScaledVector(tmpV, 0.55); ui.position.y -= 0.12;
    ui.rotation.set(0, Math.atan2(-tmpV.x, -tmpV.z), 0);
    rig.add(ui); uiDirty = true;
  } else { rig.remove(ui); uiDrag = -1; saveSettings(); }
  laser.visible = uiOpen; dot.visible = false;
}
const raycaster = new T.Raycaster(); raycaster.layers.set(5);
const rayO = V3(), rayD = V3();
function updateUI() {
  if (!uiOpen) return;
  const h = hands.R;
  let hit = null, px = 0;
  if (h.ray) {
    h.ray.getWorldPosition(rayO); h.ray.getWorldQuaternion(tmpQ);
    rayD.set(0, 0, -1).applyQuaternion(tmpQ);
    raycaster.set(rayO, rayD);
    const hs = raycaster.intersectObject(ui, false);
    if (hs.length && hs[0].uv) {
      px = hs[0].uv.x * UIW; const py = (1 - hs[0].uv.y) * UIH;
      hit = uiHit(px, py);
      laser.scale.z = hs[0].distance / rig.scale.x;
      dot.visible = true; if (dot.parent !== ui) ui.add(dot);
      dot.position.copy(ui.worldToLocal(hs[0].point.clone())); dot.position.z = 0.003;
    } else { laser.scale.z = 1.5; dot.visible = false; }
    const gp = h.src && h.src.gamepad, trig = !!(gp && gp.buttons[0] && gp.buttons[0].value > 0.6);
    if (trig && !h.uiTrig && hs.length) uiClick(hit, px);
    if (trig && uiDrag >= 0 && hs.length && uiTab === 'general') sliderSet(uiDrag, px);
    if (!trig && uiDrag >= 0) { uiDrag = -1; uiDirty = true; }
    h.uiTrig = trig;
  }
  const key = hit ? hit.id + ':' + hit.sub : '';
  if (key !== (uiHover ? uiHover.id + ':' + uiHover.sub : '')) { uiHover = hit; uiDirty = true; }
  if (uiDirty) { ui.userData.redraw(); uiDirty = false; }
}

// ---------- multiplayer (PeerJS; first player in the room hosts) ----------
const r3 = v => Math.round(v * 1000) / 1000;
const hostId = () => ROOM_PREFIX + ROOM;
let peerLib = loadScript(PEER_URLS).then(() => true).catch(() => false);
async function netStart() {
  Net.state = 'Connecting…'; drawWrist();
  if (!(await peerLib)) { Net.state = 'Multiplayer blocked'; Net.ready = true; PROG.net = 1; drawWrist(); return; }
  tryHost();
}
function netReady(s) { Net.state = s; Net.ready = true; PROG.net = 1; drawWrist(); uiDirty = true; }
function tryHost() {
  const gen = ++Net.gen;
  const p = new Peer(hostId(), { debug: 0 });
  p.on('open', () => { if (gen === Net.gen) becomeHost(p); });
  p.on('error', e => {
    if (gen !== Net.gen) return;
    if (e.type === 'unavailable-id') { p.destroy(); becomeClient(); }
    else if (!Net.peer) { Net.state = 'Net error: ' + e.type; drawWrist(); setTimeout(() => { if (gen === Net.gen) { p.destroy(); tryHost(); } }, 3000); }
  });
}
function becomeHost(p) {
  Net.peer = p; Net.isHost = true; Net.id = p.id; netReady('Hosting room');
  p.on('connection', c => {
    c.on('open', () => {
      if (Net.conns.size >= MAX_PLAYERS - 1) { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); return; }
      Net.conns.set(c.peer, c); sendRoster();
    });
    c.on('data', d => { if (d && typeof d === 'object') { d.id = c.peer; onMsg(d); for (const [id, o] of Net.conns) if (id !== c.peer && o.open) o.send(d); } });
    c.on('close', () => { Net.conns.delete(c.peer); dropRemote(c.peer); sendRoster(); });
  });
  p.on('call', answerCall);
  p.on('disconnected', () => { try { p.reconnect(); } catch (e) {} });
}
function becomeClient() {
  const gen = Net.gen;
  const p = new Peer({ debug: 0 });
  p.on('open', id => {
    if (gen !== Net.gen) return;
    Net.peer = p; Net.isHost = false; Net.id = id;
    const c = p.connect(hostId(), { serialization: 'json' });
    c.on('open', () => { Net.hostConn = c; netReady('Connected'); });
    c.on('data', d => { if (d && d.t === 'full') { netReady('Room full'); return; } if (d && typeof d === 'object') onMsg(d); });
    c.on('close', () => hostLost(gen));
    setTimeout(() => { if (gen === Net.gen && !Net.hostConn) hostLost(gen); }, 8000);
  });
  p.on('error', e => { if (gen === Net.gen && !Net.hostConn && (e.type === 'peer-unavailable' || e.type === 'network')) hostLost(gen); });
  p.on('call', answerCall);
}
function netStop() {
  Net.gen++;
  for (const id of [...remotes.keys()]) dropRemote(id);
  try { Net.peer && Net.peer.destroy(); } catch (e) {}
  Net.peer = null; Net.hostConn = null; Net.isHost = false; Net.conns.clear(); Net.calls.clear();
}
function hostLost(gen) {
  if (gen !== Net.gen) return;
  netStop();
  Net.state = 'Rejoining…'; drawWrist();
  setTimeout(tryHost, 300 + Math.random() * 1500);
}
function netSend(d) {
  if (Net.isHost) { d.id = Net.id; for (const c of Net.conns.values()) if (c.open) c.send(d); }
  else if (Net.hostConn && Net.hostConn.open) Net.hostConn.send(d);
}
function sendRoster() {
  const ids = [Net.id, ...Net.conns.keys()];
  netSend({ t: 'roster', ids });
  onMsg({ t: 'roster', ids, id: Net.id });
}
function answerCall(call) { call.answer(micOut()); handleCall(call); }
function handleCall(call) {
  Net.calls.set(call.peer, call);
  call.on('stream', s => attachVoice(call.peer, s));
  call.on('close', () => { if (Net.calls.get(call.peer) === call) Net.calls.delete(call.peer); });
  call.on('error', () => { Net.calls.delete(call.peer); });
}
function attachVoice(id, stream) { // played through an <audio> element so the headset's echo cancelling works
  const r = getRemote(id); if (!r) return;
  if (r.voice) { try { r.voice.pause(); r.voice.srcObject = null; } catch (e) {} }
  const el = new Audio(); el.autoplay = true; el.srcObject = stream;
  el.play().catch(() => {});
  r.voice = el;
}
const arr3 = a => { if (!Array.isArray(a) || a.length !== 3) return null; const v = a.map(Number); return v.every(n => Number.isFinite(n) && Math.abs(n) < 1e4) ? V3(v[0], v[1], v[2]) : null; };
function onMsg(d) {
  if (!d || (d.id === Net.id && d.t !== 'roster')) return;
  if (d.t === 's') {
    const r = getRemote(d.id); if (!r) return;
    r.st = d; r.seen = performance.now();
    const nm = String(d.n || '').slice(0, 12), col = /^#[0-9a-f]{6}$/i.test(d.c) ? d.c : '#888888';
    if (r.name !== nm || r.color !== col) { r.name = nm; r.color = col; r.tag.userData.draw(nm, col); setFur(r.av, col); }
  } else if (d.t === 'hurt') {
    const p = arr3(d.p); if (!p) return;
    const r = remotes.get(d.id), dmg = clamp(+d.d || 0, 0, 100);
    bloodBurst(p, dmg); playTap('wound', p, 0.9);
    if (r && (d.h === 'R' || d.h === 'L') && !r.av.sev[d.h]) {
      spawnSeveredHand(r.av, d.h, V3(rnd(-2.5, 2.5), rnd(2, 4.5), rnd(-2.5, 2.5)), r.color);
      setSevered(r.av, d.h, true); addBleed(r.av.side[d.h].stump, { artery: true, strength: 1.2 }); playTap('limb', p, 1);
    }
    if (r && dmg >= 70 && dmg < 100) addBleed(r.av.nose, { strength: 0.6, life: 20 });
  } else if (d.t === 'die') {
    if (!Array.isArray(d.pp) || d.pp.length !== 30) return;
    const pts = []; for (let i = 0; i < 10; i++) { const q = arr3(d.pp.slice(i * 3, i * 3 + 3)); if (!q) return; pts.push(q); }
    const sv = typeof d.sv === 'string' ? d.sv : '', r = remotes.get(d.id);
    spawnCorpse(/^#[0-9a-f]{6}$/i.test(d.c) ? d.c : '#888888', pts, arr3(d.v) || V3(), { R: sv.includes('R'), L: sv.includes('L') });
    const p = arr3(d.p); if (p) { bloodBurst(p, 160, 1.4); playTap('major', p, 1); }
    if (r) r.av.group.visible = r.tag.visible = false;
  } else if (d.t === 'tap') {
    if (Array.isArray(d.p) && sfxBuf[d.s]) playTap(d.s, tmpV.set(+d.p[0] || 0, +d.p[1] || 0, +d.p[2] || 0), clamp(+d.v || 0.3, 0.05, 1) * 0.8);
  } else if (d.t === 'roster' && Array.isArray(d.ids)) {
    for (const id of [...remotes.keys()]) if (!d.ids.includes(id)) dropRemote(id);
    for (const id of d.ids) {
      if (typeof id !== 'string' || id === Net.id || Net.calls.has(id) || !Net.peer) continue;
      if (Net.id < id) { const call = Net.peer.call(id, micOut()); if (call) handleCall(call); }
    }
    drawWrist(); uiDirty = true;
  }
}
function getRemote(id) {
  let r = remotes.get(id);
  if (r || !TPL) return r || null;
  const av = makeAvatar(TPL, '#888888', 0);
  scene.add(av.group);
  const tag = makeTag(); scene.add(tag);
  r = { id, av, tag, st: null, seen: performance.now(), name: null, color: null, voice: null,
    cur: { h: V3(), hq: new T.Quaternion(), R: { p: V3(), q: new T.Quaternion() }, L: { p: V3(), q: new T.Quaternion() }, ex: new Array(13).fill(0), curl: { R: [0, 0, 0], L: [0, 0, 0] }, arm: 1, init: false } };
  remotes.set(id, r);
  drawWrist(); uiDirty = true;
  return r;
}
function dropRemote(id) {
  const r = remotes.get(id); if (!r) return;
  scene.remove(r.av.group); scene.remove(r.tag);
  if (r.voice) { try { r.voice.pause(); r.voice.srcObject = null; } catch (e) {} }
  const c = Net.calls.get(id); if (c) { try { c.close(); } catch (e) {} Net.calls.delete(id); }
  remotes.delete(id);
  drawWrist(); uiDirty = true;
}
const p7 = (p, q) => [r3(p.x), r3(p.y), r3(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)];
function netTick(dt) {
  Net.timer -= dt;
  if (Net.timer > 0 || !Net.peer) return;
  Net.timer = 1 / 15;
  camera.getWorldPosition(tmpV); camera.getWorldQuaternion(tmpQ);
  netSend({ t: 's', n: S.name, c: S.color, a: S.arm, h: p7(tmpV, tmpQ), r: p7(hands.R.p, hands.R.q), l: p7(hands.L.p, hands.L.q),
    f: [...hands.R.curl, ...hands.L.curl].map(v => Math.round(v * 100) / 100), e: expr.map(v => Math.round(v * 100) / 100),
    hp: Math.ceil(life.hp), sv: sevStr(), rg: life.state === 'ragdoll' && life.rd ? life.rd.flat() : undefined, dd: life.state === 'dead' ? 1 : undefined });
}
function updateRemotes(dt) {
  const now = performance.now(), k = 1 - Math.exp(-dt * 14);
  camera.getWorldPosition(camW);
  for (const [id, r] of remotes) {
    if (now - r.seen > 12000) { dropRemote(id); continue; }
    const s = r.st;
    if (!s || !Array.isArray(s.h) || !Array.isArray(s.r) || !Array.isArray(s.l)) { r.av.group.visible = r.tag.visible = false; continue; }
    const sv = typeof s.sv === 'string' ? s.sv : '';
    setSevered(r.av, 'R', sv.includes('R')); setSevered(r.av, 'L', sv.includes('L'));
    if (s.dd) { r.av.group.visible = r.tag.visible = false; continue; }
    r.av.group.visible = r.tag.visible = true;
    const c = r.cur, a = c.init ? k : 1;
    const ld = (v, q, arr) => { v.lerp(tmpV.set(+arr[0] || 0, +arr[1] || 0, +arr[2] || 0), a); q.slerp(tmpQ.set(+arr[3] || 0, +arr[4] || 0, +arr[5] || 0, +arr[6] || 1).normalize(), a); };
    ld(c.h, c.hq, s.h); ld(c.R.p, c.R.q, s.r); ld(c.L.p, c.L.q, s.l);
    const e = Array.isArray(s.e) ? s.e : [], f = Array.isArray(s.f) ? s.f : [];
    for (let i = 0; i < 13; i++) c.ex[i] += (clamp(+e[i] || 0, -1, 1) - c.ex[i]) * Math.min(1, dt * 20);
    for (let i = 0; i < 3; i++) { c.curl.R[i] = clamp(+f[i] || 0, 0, 1); c.curl.L[i] = clamp(+f[i + 3] || 0, 0, 1); }
    c.arm = clamp(+s.a || 1, 0.8, 1.4);
    c.init = true;
    const rg = Array.isArray(s.rg) && s.rg.length === 30 ? s.rg.map(Number) : null;
    if (rg && rg.every(Number.isFinite)) { // they're ragdolling
      const pts = []; for (let i = 0; i < 10; i++) pts.push(V3(rg[i * 3], rg[i * 3 + 1], rg[i * 3 + 2]));
      poseFromParticles(r.av, pts, c.arm, PAIN_FACE, dt);
      r.tag.position.copy(pts[3]).y += 0.3;
    } else {
      poseAvatar(r.av, c.h, c.hq, c, c.curl, c.ex, c.arm, dt);
      r.tag.position.copy(c.h).y += 0.33;
    }
    if (r.voice) r.voice.volume = clamp(1.6 / (camW.distanceTo(c.h) + 0.6), 0.04, 1) * S.voice * S.master;
  }
}

// ---------- in-headset loading screen ----------
const loadScene = new T.Scene();
loadScene.background = new T.Color(0x07110d);
const loadPanel = textPlane(2.0, 1.0, 1024, 512, (x, w, h) => {
  x.clearRect(0, 0, w, h);
  x.fillStyle = '#e9f2ec'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '900 150px system-ui,sans-serif'; x.fillText('GORA', w / 2, 130);
  x.fillStyle = '#8fa89d'; x.font = '30px system-ui'; x.fillText('P L A Y G R O U N D', w / 2, 225);
  rr(x, 212, 290, 600, 22, 11); x.fillStyle = '#16261f'; x.fill();
  rr(x, 212, 290, Math.max(22, 600 * progress()), 22, 11); x.fillStyle = '#7fd36b'; x.fill();
  x.fillStyle = '#cfe0d6'; x.font = '32px system-ui'; x.fillText(loadText, w / 2, 360);
  x.fillStyle = '#6f8a7e'; x.font = '28px system-ui'; x.fillText('Tip: click the LEFT STICK any time for settings', w / 2, 450);
});
loadPanel.position.set(0, 1.5, -2.4);
loadScene.add(loadPanel);
const ring = new T.Mesh(new T.TorusGeometry(0.25, 0.02, 8, 48, Math.PI * 1.4), new T.MeshBasicMaterial({ color: 0x7fd36b }));
ring.position.set(0, 0.75, -2.4);
loadScene.add(ring);

// ---------- boot: load assets while the player is still on the 2D page ----------
let TPL = null, rigError = null, sfxDone = false;
(async () => {
  try {
    setLoad('Loading your rig…');
    const buf = await fetchProgress(ASSETS.rig, v => { PROG.rig = v * 0.9; setLoad('Loading your rig… ' + Math.round(v * 100) + '%'); }, 2300000);
    const tpl = await buildTemplate(parseGLB(buf));
    me.fp = makeAvatar(tpl, S.color, 5);   // what you see: arms + body, head hidden
    me.fp.by.Head.scale.setScalar(0.001);
    me.mir = makeAvatar(tpl, S.color, 3);  // full body, only shown in the mirror
    scene.add(me.fp.group, me.mir.group);
    TPL = tpl; PROG.rig = 1;               // only mark ready once both avatars exist
    setLoad(sfxDone ? 'Ready' : 'Loading sounds…');
  } catch (e) { rigError = e.message; setLoad('Rig failed to load: ' + e.message); }
})();
(async () => {
  const keys = Object.keys(ASSETS.sfx); let n = 0;
  await Promise.all(keys.map(k => fetch(ASSETS.sfx[k]).then(r => r.arrayBuffer()).then(b => new Promise((res, rej) => actx.decodeAudioData(b, res, rej)))
    .then(d => { sfxBuf[k] = d; }).catch(() => {}).then(() => { PROG.sfx = ++n / keys.length; })));
  sfxDone = true;
  if (TPL) setLoad('Ready');
})();

// ---------- enter VR ----------
let mode = 'page', enterT = 0, loadDrawT = 0;
const play = $('play');
if (!navigator.xr || !navigator.xr.isSessionSupported) {
  pageLocked = true; msg(window.isSecureContext ? 'VR only: open this link in your headset’s browser.' : 'This page needs HTTPS (GitHub Pages) for VR.');
} else {
  navigator.xr.isSessionSupported('immersive-vr').then(ok => {
    if (ok) { play.style.display = 'block'; }
    else { pageLocked = true; msg('VR only: open this link in your headset’s browser.'); }
  }).catch(() => { pageLocked = true; msg('VR only: open this link in your headset’s browser.'); });
}
play.addEventListener('click', async () => {
  actx.resume().catch(() => {});
  let session;
  try { session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'expression-tracking'] }); }
  catch (e) {
    try { session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] }); }
    catch (e2) { msg('Could not start VR: ' + e2.message); return; }
  }
  await renderer.xr.setSession(session);
  mode = 'loading'; enterT = performance.now();
  rig.scale.setScalar(1); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
  Net.ready = false; PROG.net = 0; netStart();
  if (S.mic) setMic(true);
  session.addEventListener('end', () => {
    mode = 'page'; netStop(); Net.state = 'Offline';
    if (uiOpen) toggleSettings();
    msg('Tap to jump back in.');
  });
});
function loadingTick(now) {
  const t = (performance.now() - enterT) / 1000;
  if (rigError) loadText = 'Rig failed to load: ' + rigError;
  else if (!TPL) loadText = 'Loading your rig… ' + Math.round(PROG.rig * 100) + '%';
  else if (!sfxDone) loadText = 'Loading sounds…';
  else if (!Net.ready) loadText = 'Joining room ' + ROOM.toUpperCase() + '…';
  else loadText = 'Ready!';
  if (t > 7 && !Net.ready) { PROG.net = 1; } // don't wait forever on the network
  if (now - loadDrawT > 0.15) { loadDrawT = now; loadPanel.userData.redraw(); }
  ring.rotation.z -= 0.08;
  if (TPL && sfxDone && (Net.ready || t > 7) && t > 1.5) { // go straight into the game
    mode = 'game';
    respawnAlive();
  }
}

if (/debug/.test(location.search)) window.__gora = { life, landImpact, teleportTo, LEDGES, corpses, severedHands, emitters, drops, splatSets, remotes, me, rig, vel, S };
// ---------- main loop ----------
const clock = new T.Clock();
renderer.setAnimationLoop((time, frame) => {
  const dt = Math.min(0.05, clock.getDelta()), now = clock.elapsedTime;
  if (!renderer.xr.isPresenting) return;
  const xc = renderer.xr.getCamera(camera); // also refreshes the head pose for this frame
  xc.layers.enable(5); if (xc.cameras) xc.cameras.forEach(c => c.layers.enable(5));
  rig.updateMatrixWorld(true);
  if (mode === 'loading') { loadingTick(now); renderer.render(loadScene, camera); return; }
  if (mode !== 'game') return;
  updateVR(dt, now);
  micTick(dt);
  readHeadsetFace(frame);
  expr = buildExpr(dt);
  camera.getWorldPosition(tmpV); camera.getWorldQuaternion(tmpQ);
  const hp = tmpV.clone(), hq = tmpQ.clone(), cur = { R: hands.R.curl, L: hands.L.curl };
  if (life.state === 'alive') {
    poseAvatar(me.fp, hp, hq, hands, cur, expr, S.arm, dt);
    poseAvatar(me.mir, hp, hq, hands, cur, expr, S.arm, dt);
  } else if (life.state === 'ragdoll') {
    poseFromParticles(me.fp, life.rd.p, S.arm, PAIN_FACE, dt);
    poseFromParticles(me.mir, life.rd.p, S.arm, PAIN_FACE, dt);
  }
  updateGore(dt);
  updateOverlay(dt);
  updateUI();
  netTick(dt);
  updateRemotes(dt);
  updateListener();
  renderer.render(scene, camera);
});
}
})();
