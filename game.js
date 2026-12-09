'use strict';
/* GORA Playground (VR only): Gorilla Tag style free-roam test.
   Rig: assets/GORA_Rig.glb. Needs HTTPS (GitHub Pages) for VR, mic and voice. */
(() => {
const ASSETS = {
  rig: 'assets/GORA_Rig.glb',
  sfx: { grass: 'assets/sfx/Grass.mp3', wood: 'assets/sfx/Wood_Hit.mp3', stone: 'assets/sfx/ConcreteStone_Hit.mp3', metal: 'assets/sfx/Metal_Hit.mp3' }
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
scene.fog = new T.Fog(0xa9d6e2, 25, 70);
const camera = new T.PerspectiveCamera(75, innerWidth / innerHeight, 0.03, 200);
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
function terrainH(x, z) {
  const r = Math.hypot(x, z), f = smooth(6, 13, r);
  let h = (Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.9 + Math.sin(x * 0.29 + 1.3) * Math.sin(z * 0.23 + 0.4) * 0.45 + 0.2) * f;
  return h + Math.max(0, r - 27) ** 2 * 0.12;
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
  const g = new T.SphereGeometry(150, 24, 12), col = [], p = g.attributes.position;
  const top = new T.Color(0x5aa7d8), hor = new T.Color(0xcfe9ef), c = new T.Color();
  for (let i = 0; i < p.count; i++) { c.copy(hor).lerp(top, clamp(p.getY(i) / 90, 0, 1)); col.push(c.r, c.g, c.b); }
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
const SD = { d: 0, n: V3(), surf: 'grass' };
function sdScene(p, r) {
  const e = 0.05, h = terrainH(p.x, p.z);
  SD.n.set(-(terrainH(p.x + e, p.z) - terrainH(p.x - e, p.z)) / (2 * e), 1, -(terrainH(p.x, p.z + e) - terrainH(p.x, p.z - e)) / (2 * e)).normalize();
  SD.d = (p.y - h) * SD.n.y; SD.surf = 'grass';
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const dx = p.x - b.c.x, dy = p.y - b.c.y, dz = p.z - b.c.z;
    const qx = Math.abs(dx) - b.h.x, qy = Math.abs(dy) - b.h.y, qz = Math.abs(dz) - b.h.z;
    if (qx > SD.d + r || qy > SD.d + r || qz > SD.d + r) continue;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0), out = Math.hypot(ox, oy, oz);
    const d = out + Math.min(Math.max(qx, qy, qz), 0);
    if (d < SD.d) {
      SD.d = d; SD.surf = b.surf;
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
  return { J, mats, prims, joints: skin.joints, ibm, meshNode, eye, eyes, mouth };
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
  for (const key of ['R', 'L']) { av.side[key].up.scale.setScalar(arm); av.side[key].hand.scale.setScalar(1 / arm); }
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

const wrist = textPlane(0.16, 0.08, 256, 128, (x, w, h) => {
  x.clearRect(0, 0, w, h);
  x.fillStyle = 'rgba(12,24,19,.85)'; x.fillRect(0, 0, w, h);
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
function updateVR(dt, now) {
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(camW);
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
  if (nOff) { rig.position.addScaledVector(offsets, 1 / nOff); vel.set(0, 0, 0); }
  else {
    if (wasAnchored && velHist.length) {
      const avg = V3(); velHist.forEach(v => avg.add(v)); avg.divideScalar(velHist.length).multiplyScalar(1.15);
      if (avg.length() > 8) avg.setLength(8);
      vel.copy(avg);
    }
    vel.y -= 9.8 * dt;
    vel.multiplyScalar(1 - 0.15 * dt);
    rig.position.addScaledVector(vel, dt);
  }
  wasAnchored = nOff > 0;
  bodyCollide();
  const step = V3().subVectors(rig.position, prevRig).divideScalar(Math.max(dt, 0.005));
  if (nOff) { velHist.push(step); if (velHist.length > 6) velHist.shift(); } else velHist.length = 0;

  // buttons: left stick click = settings, Y = mic, right stick = turn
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
  const footR = 0.14;
  for (let it = 0; it < 3; it++) { // your real floor
    tmpV.set(tmpV3.x, rig.position.y + footR, tmpV3.z);
    sdScene(tmpV, footR);
    if (SD.d >= 0) break;
    rig.position.addScaledVector(SD.n, -SD.d); tmpV3.addScaledVector(SD.n, -SD.d);
    const vn = vel.dot(SD.n); if (vn < 0) vel.addScaledVector(SD.n, -vn);
  }
  for (let it = 0; it < 3; it++) { // head
    sdScene(tmpV3, 0.13);
    if (SD.d >= 0) break;
    rig.position.addScaledVector(SD.n, -SD.d); tmpV3.addScaledVector(SD.n, -SD.d);
    const vn = vel.dot(SD.n); if (vn < 0) vel.addScaledVector(SD.n, -vn);
  }
  if (rig.position.y < -20) respawn();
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
  if (hit.id === 'respawn') { respawn(); return; }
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
function onMsg(d) {
  if (!d || (d.id === Net.id && d.t !== 'roster')) return;
  if (d.t === 's') {
    const r = getRemote(d.id); if (!r) return;
    r.st = d; r.seen = performance.now();
    const nm = String(d.n || '').slice(0, 12), col = /^#[0-9a-f]{6}$/i.test(d.c) ? d.c : '#888888';
    if (r.name !== nm || r.color !== col) { r.name = nm; r.color = col; r.tag.userData.draw(nm, col); setFur(r.av, col); }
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
    f: [...hands.R.curl, ...hands.L.curl].map(v => Math.round(v * 100) / 100), e: expr.map(v => Math.round(v * 100) / 100) });
}
function updateRemotes(dt) {
  const now = performance.now(), k = 1 - Math.exp(-dt * 14);
  camera.getWorldPosition(camW);
  for (const [id, r] of remotes) {
    if (now - r.seen > 12000) { dropRemote(id); continue; }
    const s = r.st;
    if (!s || !Array.isArray(s.h) || !Array.isArray(s.r) || !Array.isArray(s.l)) { r.av.group.visible = r.tag.visible = false; continue; }
    r.av.group.visible = r.tag.visible = true;
    const c = r.cur, a = c.init ? k : 1;
    const ld = (v, q, arr) => { v.lerp(tmpV.set(+arr[0] || 0, +arr[1] || 0, +arr[2] || 0), a); q.slerp(tmpQ.set(+arr[3] || 0, +arr[4] || 0, +arr[5] || 0, +arr[6] || 1).normalize(), a); };
    ld(c.h, c.hq, s.h); ld(c.R.p, c.R.q, s.r); ld(c.L.p, c.L.q, s.l);
    const e = Array.isArray(s.e) ? s.e : [], f = Array.isArray(s.f) ? s.f : [];
    for (let i = 0; i < 13; i++) c.ex[i] += (clamp(+e[i] || 0, -1, 1) - c.ex[i]) * Math.min(1, dt * 20);
    for (let i = 0; i < 3; i++) { c.curl.R[i] = clamp(+f[i] || 0, 0, 1); c.curl.L[i] = clamp(+f[i + 3] || 0, 0, 1); }
    c.arm = clamp(+s.a || 1, 0.8, 1.4);
    c.init = true;
    poseAvatar(r.av, c.h, c.hq, c, c.curl, c.ex, c.arm, dt);
    r.tag.position.copy(c.h).y += 0.33;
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
    respawn();
    drawWrist();
  }
}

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
  poseAvatar(me.fp, hp, hq, hands, cur, expr, S.arm, dt);
  poseAvatar(me.mir, hp, hq, hands, cur, expr, S.arm, dt);
  updateUI();
  netTick(dt);
  updateRemotes(dt);
  updateListener();
  renderer.render(scene, camera);
});
}
})();
