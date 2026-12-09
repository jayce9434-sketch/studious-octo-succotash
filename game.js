'use strict';
/* GORA Playground (VR only): Gorilla Tag style free-roam test.
   Rig: assets/GORA_Rig.glb. Needs HTTPS (GitHub Pages) for VR, mic and voice. */
(() => {
const ASSETS = {
  rig: 'assets/GORA_Rig.glb',
  sfx: { grass: 'assets/sfx/Grass.mp3', wood: 'assets/sfx/Wood_Hit.mp3', stone: 'assets/sfx/ConcreteStone_Hit.mp3', metal: 'assets/sfx/Metal_Hit.mp3',
    wound: 'assets/sfx/BloodWound.mp3', limb: 'assets/sfx/Limb_comes_off.mp3', major: 'assets/sfx/Major_Part_Comes_off.mp3',
    gulp: 'assets/sfx/gulp.mp3', splash: 'assets/sfx/liquid_hit_ground.mp3' },
  flask: 'assets/Flask.glb',
  monsters: { charcoal: 'assets/Charcoal.glb', angler: 'assets/Angler.glb', shredder: 'assets/Shredder.glb' }
};
const THREE_URLS = ['https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', 'https://unpkg.com/three@0.128.0/build/three.min.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js'];
const PEER_URLS = ['https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js', 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
const BASE_SCALE = 0.85;   // real metres -> game metres at Height 100%
const STAND_H = 0.62;      // where your eyes are put when you spawn (you then rest on your hands, like Gorilla Tag)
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
let NOW_T = 0; // game clock in seconds, safe to read anywhere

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
const hemi = new T.HemisphereLight(0xdff3ff, 0x4a5a32, 0.85);
scene.add(hemi);
const sun = new T.DirectionalLight(0xfff1d6, 1.0);
sun.position.set(12, 20, 8);
scene.add(sun);

// ---------- procedural textures (made once at load: grass, bark, planks, stone, metal, leaves) ----------
const TEX = (() => {
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  // tileable value noise / fbm, cx x cy lattice cells across the tile
  function noise(w, h, cx, cy, seed) {
    const r = rng(seed), g = new Float32Array(cx * cy).map(() => r()), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const fy = y / h * cy, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty), y0 = iy % cy, y1 = (iy + 1) % cy;
      for (let x = 0; x < w; x++) {
        const fx = x / w * cx, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx), x0 = ix % cx, x1 = (ix + 1) % cx;
        const a = g[y0 * cx + x0] + (g[y0 * cx + x1] - g[y0 * cx + x0]) * sx, b = g[y1 * cx + x0] + (g[y1 * cx + x1] - g[y1 * cx + x0]) * sx;
        out[y * w + x] = a + (b - a) * sy;
      }
    }
    return out;
  }
  function fbm(w, h, cx, cy, oct, seed) {
    const out = new Float32Array(w * h); let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++) { const n = noise(w, h, cx << o, cy << o, seed + o * 101); for (let i = 0; i < n.length; i++) out[i] += n[i] * amp; tot += amp; amp *= 0.5; }
    for (let i = 0; i < out.length; i++) out[i] /= tot;
    return out;
  }
  const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function put(cv, fn) { // fn(x, y, i) -> [r, g, b]
    const x = cv.getContext('2d'), im = x.createImageData(cv.width, cv.height), d = im.data;
    for (let y = 0, i = 0; y < cv.height; y++) for (let xx = 0; xx < cv.width; xx++, i++) { const c = fn(xx, y, i); d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; }
    x.putImageData(im, 0, 0);
  }
  function heightOf(cv) { // luminance of a drawn canvas as a height field
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, h = new Float32Array(cv.width * cv.height);
    for (let i = 0; i < h.length; i++) h[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.55 + d[i * 4 + 2] * 0.15) / 255;
    return h;
  }
  function normalTex(h, w, hh, k) {
    const cv = canvas(w, hh);
    put(cv, (x, y) => {
      const l = h[y * w + (x + w - 1) % w], r = h[y * w + (x + 1) % w], u = h[((y + hh - 1) % hh) * w + x], dn = h[((y + 1) % hh) * w + x];
      let nx = (l - r) * k, ny = (dn - u) * k, nz = 1; const n = Math.hypot(nx, ny, nz); nx /= n; ny /= n; nz /= n;
      return [(nx * 0.5 + 0.5) * 255, (ny * 0.5 + 0.5) * 255, (nz * 0.5 + 0.5) * 255];
    });
    return cv;
  }
  let aniso = 8; try { aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy()); } catch (e) {}
  const tex = (cv, srgb) => { const t = new T.CanvasTexture(cv); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = aniso; if (srgb) t.encoding = T.sRGBEncoding; return t; };
  const out = {};
  { // grass: mottled turf with thousands of blades
    const S = 512, cv = canvas(S, S), base = fbm(S, S, 4, 4, 5, 11), dry = fbm(S, S, 3, 3, 4, 23);
    const g0 = hex('#2c5220'), g1 = hex('#4f8a2e'), yl = hex('#8c9a43');
    put(cv, (x, y, i) => mix(mix(g0, g1, base[i]), yl, Math.max(0, dry[i] - 0.55) * 1.6));
    const c = cv.getContext('2d'), r = rng(7);
    for (let k = 0; k < 14000; k++) {
      const x = r() * S, y = r() * S, len = 4 + r() * 10, a = r() * Math.PI * 2, t = r();
      const col = mix(hex(t < 0.5 ? '#2a4d1c' : '#3f7426'), hex(t < 0.85 ? '#6fa63c' : '#a5b452'), r());
      c.strokeStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`; c.lineWidth = 1 + r() * 1.4; c.lineCap = 'round';
      for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        const sx = x + ox, sy = y + oy; if (sx < -20 || sx > S + 20 || sy < -20 || sy > S + 20) continue;
        c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len); c.stroke();
      }
    }
    out.grass = tex(cv, true); out.grassN = tex(normalTex(heightOf(cv), S, S, 5), false);
  }
  { // bark: vertical fibres and deep grooves
    const W = 256, H = 512, cv = canvas(W, H), f = fbm(W, H, 24, 3, 4, 31), g = fbm(W, H, 10, 2, 3, 37), sp = fbm(W, H, 32, 32, 2, 41);
    const d0 = hex('#2e1f14'), d1 = hex('#6a4a2f'), d2 = hex('#86623f');
    put(cv, (x, y, i) => { const groove = Math.pow(Math.min(1, Math.abs(f[i] - 0.5) * 3.2), 0.7), v = groove * (0.75 + g[i] * 0.5); return mix(mix(d0, d1, v), d2, Math.max(0, sp[i] - 0.6) * 1.5); });
    out.bark = tex(cv, true); out.barkN = tex(normalTex(heightOf(cv), W, H, 7), false);
  }
  { // planks: four boards per tile, staggered joints, grain and knots
    const S = 512, cv = canvas(S, S), warp = fbm(S, S, 4, 8, 3, 51), fine = fbm(S, S, 64, 4, 2, 53), r = rng(57), BH = S / 4;
    const tone = [0, 1, 2, 3].map(() => 0.82 + r() * 0.3), joint = [0, 1, 2, 3].map(() => r() * S);
    const w0 = hex('#5e3a1f'), w1 = hex('#a4703f');
    put(cv, (x, y, i) => {
      const b = Math.floor(y / BH), yy = y - b * BH, jx = Math.abs(((x - joint[b]) % S + S) % S - S / 2) > S / 2 - 3;
      if (yy < 3 || yy > BH - 3 || jx) return hex('#24160c');
      const grain = 0.5 + 0.5 * Math.sin((yy + warp[i] * 60) * 0.42 + b * 9), v = (0.55 + grain * 0.3 + fine[i] * 0.25) * tone[b];
      return mix(w0, w1, Math.min(1, v));
    });
    const c = cv.getContext('2d');
    for (let k = 0; k < 6; k++) { // knots
      const x = r() * S, y = (Math.floor(r() * 4) + 0.3 + r() * 0.4) * BH, rr = 5 + r() * 7;
      for (let q = 4; q >= 1; q--) { c.fillStyle = `rgba(${40 + q * 12},${24 + q * 8},${12 + q * 4},0.55)`; c.beginPath(); c.ellipse(x, y, rr * q / 2.2, rr * q / 4.5, 0, 0, Math.PI * 2); c.fill(); }
    }
    c.fillStyle = '#1a1a1a'; for (let b = 0; b < 4; b++) for (const jx of [joint[b] + 10, joint[b] - 10]) for (const dy of [0.3, 0.7]) { c.beginPath(); c.arc(((jx % S) + S) % S, b * BH + BH * dy, 2.2, 0, 7); c.fill(); }
    out.plank = tex(cv, true); out.plankN = tex(normalTex(heightOf(cv), S, S, 4), false);
  }
  { // stone: tileable cobbles (jittered Voronoi), mortar, speckle
    const S = 512, N = 7, cell = S / N, r = rng(61), pts = [], tone = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { pts.push([(i + 0.15 + r() * 0.7) * cell, (j + 0.15 + r() * 0.7) * cell]); tone.push(r()); }
    const sp = fbm(S, S, 16, 16, 4, 67), big = fbm(S, S, 3, 3, 3, 71), hgt = new Float32Array(S * S), cv = canvas(S, S);
    const s0 = hex('#5d6264'), s1 = hex('#9ea3a2'), moss = hex('#4d6a32');
    put(cv, (x, y, i) => {
      const ci = Math.floor(x / cell), cj = Math.floor(y / cell); let d1 = 1e9, d2 = 1e9, best = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = (ci + di + N) % N, jj = (cj + dj + N) % N, p = pts[jj * N + ii];
        const px = p[0] + (ci + di - ii) * cell, py = p[1] + (cj + dj - jj) * cell, d = Math.hypot(x - px, y - py);
        if (d < d1) { d2 = d1; d1 = d; best = jj * N + ii; } else if (d < d2) d2 = d;
      }
      const edge = Math.min(1, (d2 - d1) / 9), hgtv = Math.sqrt(edge) * (0.7 + sp[i] * 0.3);
      hgt[i] = hgtv;
      let c = mix(s0, s1, 0.25 + tone[best] * 0.5 + (sp[i] - 0.5) * 0.5);
      c = mix(c, moss, Math.max(0, big[i] - 0.62) * 2.2 * (1 - edge * 0.5));
      return mix(hex('#2b2d2c'), c, 0.25 + 0.75 * Math.sqrt(edge));
    });
    out.stone = tex(cv, true); out.stoneN = tex(normalTex(hgt, S, S, 9), false);
  }
  { // metal: brushed, scuffed
    const W = 256, H = 256, cv = canvas(W, H), br = fbm(W, H, 2, 64, 3, 81), sc = fbm(W, H, 8, 8, 4, 83), m0 = hex('#7e878c'), m1 = hex('#c3cbcf'), rust = hex('#7a4a2a');
    put(cv, (x, y, i) => mix(mix(m0, m1, 0.35 + br[i] * 0.5), rust, Math.max(0, sc[i] - 0.68) * 2.2));
    const c = cv.getContext('2d'), r = rng(87);
    c.strokeStyle = 'rgba(235,240,242,0.35)'; c.lineWidth = 0.8;
    for (let k = 0; k < 60; k++) { const x = r() * W, y = r() * H, a = r() * Math.PI, l = 8 + r() * 30; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
    out.metal = tex(cv, true); out.metalN = tex(normalTex(heightOf(cv), W, H, 1.5), false);
  }
  { // leaves: overlapping leaf shapes with dark gaps
    const S = 256, cv = canvas(S, S), c = cv.getContext('2d'), r = rng(91);
    c.fillStyle = '#16300f'; c.fillRect(0, 0, S, S);
    for (let k = 0; k < 900; k++) {
      const x = r() * S, y = r() * S, a = r() * Math.PI * 2, l = 6 + r() * 9, col = mix(hex('#2d5a1e'), hex('#7cb24a'), r() * r() * 1.3);
      c.fillStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
      for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) { c.beginPath(); c.ellipse(x + ox, y + oy, l, l * 0.42, a, 0, Math.PI * 2); c.fill(); }
    }
    out.leaf = tex(cv, true); out.leafN = tex(normalTex(heightOf(cv), S, S, 5), false);
  }
  return out;
})();
// box UVs in metres so textures keep their size on any box (tile = metres per texture repeat)
function boxGeo(sx, sy, sz, tile, rot) {
  const g = new T.BoxGeometry(sx, sy, sz), uv = g.attributes.uv, dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  const ou = Math.random(), ov = Math.random();
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v, [du, dv] = dims[f]; let u = uv.getX(i) * du / tile, w = uv.getY(i) * dv / tile;
    if (rot && f < 2 || rot && f > 3) { const t = u; u = w; w = t; }
    uv.setXY(i, u + ou, w + ov);
  }
  return g;
}
const TILE = { wood: 1.2, plank: 1.6, stone: 2.2, metal: 1.0, leaf: 1.4 };
// ---------- world ----------
const colliders = [], colliders2 = [];   // colliders2: The Hollow (the monster map, far to the north at z ~ 400)
let terrainGeo = null, WORLD = scene, COLS = colliders;
const HOL = { x: 0, z: 400 }, CAMP = { x: 0, z: 436 }, CAMP_R = 5.5, HCABIN = { x: -17, z: 392 }, HGRAVE = { x: 19, z: 408 }, HWATCH = { x: 13, z: 377 };
const inHollowAt = z => z > 200;
const TOWER = { x: 0, z: -22, h: 200 };
const ARENA = { x: 17, z: -4 };                      // boss arena centre
const padDist = (x, z) => Math.hypot(Math.max(0, Math.abs(x - 6.3) - 2.4), z + 11.5); // the row of tower pads
function terrainH(x, z) {
  if (z > 200) return hollowH(x, z);
  const r = Math.hypot(x, z), f = smooth(6, 13, r) * smooth(8, 13, Math.hypot(x - TOWER.x, z - TOWER.z)) * smooth(9, 12.5, Math.hypot(x - ARENA.x, z - ARENA.z)) * smooth(1.8, 4.5, padDist(x, z));
  let h = (Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.9 + Math.sin(x * 0.29 + 1.3) * Math.sin(z * 0.23 + 0.4) * 0.45 + 0.2) * f;
  return h + Math.max(0, r - 27) ** 2 * 0.12 * smooth(8, 13, Math.hypot(x - TOWER.x, z - TOWER.z));
}
{
  const g = new T.PlaneGeometry(90, 90, 120, 120);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv, col = [];
  const c1 = new T.Color(0.86, 0.9, 0.84), c2 = new T.Color(1.08, 1.06, 0.95), c3 = new T.Color(0.95, 0.78, 0.55), c = new T.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, terrainH(x, z));
    uv.setXY(i, x / 1.8, z / 1.8);   // grass texture repeats every 1.8 m
    c.copy(c1).lerp(c2, (Math.sin(x * 0.37) * Math.sin(z * 0.29) + Math.sin(x * 0.11 + z * 0.13)) * 0.25 + 0.5);
    const path = smooth(4.6, 3.2, Math.hypot(x, z));
    if (path > 0) c.lerp(c3, path * 0.55);   // trampled, dusty patch at spawn
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  terrainGeo = g;
  scene.add(new T.Mesh(g, new T.MeshPhongMaterial({ map: TEX.grass, normalMap: TEX.grassN, vertexColors: true, shininess: 4, specular: 0x0c0c0c })));
}
const phong = (map, nmap, extra) => new T.MeshPhongMaterial(Object.assign({ map, normalMap: nmap, shininess: 6, specular: 0x161616 }, extra));
const MAT = {
  wood: phong(TEX.bark, TEX.barkN),
  plank: phong(TEX.plank, TEX.plankN, { shininess: 12 }),
  stone: phong(TEX.stone, TEX.stoneN),
  metal: new T.MeshStandardMaterial({ map: TEX.metal, normalMap: TEX.metalN, metalness: 0.7, roughness: 0.4 }),
  leaf: phong(TEX.leaf, TEX.leafN, { shininess: 3 }),
  leaf2: phong(TEX.leaf, TEX.leafN, { shininess: 3, color: 0xcfe8b8 })
};
function box(cx, cy, cz, sx, sy, sz, surf, mat) {
  COLS.push({ c: V3(cx, cy, cz), h: V3(sx / 2, sy / 2, sz / 2), surf });
  mat = mat || MAT[surf];
  const tile = mat === MAT.plank ? TILE.plank : mat.map === TEX.metal ? TILE.metal : TILE[surf] || 1.5;
  const m = new T.Mesh(boxGeo(sx, sy, sz, tile), mat);
  m.position.set(cx, cy, cz);
  WORLD.add(m);
  return m;
}
[[9, -7], [-10, -5], [13, 6], [-14, 9], [4, 14], [-5, -16], [18, -14], [-19, -12], [20, 15], [-3, 21], [24, 0], [-23, 2]].forEach(([x, z], i) => {
  const g = terrainH(x, z), H = 6 + (i % 3) * 1.5;
  box(x, g + H / 2 - 0.3, z, 0.7, H, 0.7, 'wood');
  box(x + (i % 2 ? 1.1 : -1.1), g + H * 0.55, z, 1.6, 0.25, 0.3, 'wood');
  const s = 3.2 + (i % 2);
  colliders.push({ c: V3(x, g + H + 0.6, z), h: V3(s * 0.55, s * 0.45, s * 0.55), surf: 'grass' });
  const lg = new T.IcosahedronGeometry(s * 0.75, 2), luv = lg.attributes.uv;
  for (let k = 0; k < luv.count; k++) luv.setXY(k, luv.getX(k) * 4, luv.getY(k) * 2.5);
  const leaf = new T.Mesh(lg, i % 2 ? MAT.leaf : MAT.leaf2);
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
let skyMesh = null;
box(0, 1.5, MIRROR_Z - 0.3, 4.2, 3, 0.4, 'stone');
box(-2.6, 1.6, MIRROR_Z - 0.1, 0.8, 3.2, 0.8, 'stone');
box(2.6, 1.6, MIRROR_Z - 0.1, 0.8, 3.2, 0.8, 'stone');
{ // sky
  const g = new T.SphereGeometry(450, 24, 12), col = [], p = g.attributes.position;
  const top = new T.Color(0x5aa7d8), hor = new T.Color(0xcfe9ef), c = new T.Color();
  for (let i = 0; i < p.count; i++) { c.copy(hor).lerp(top, clamp(p.getY(i) / 250, 0, 1)); col.push(c.r, c.g, c.b); }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  skyMesh = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false }));
  scene.add(skyMesh);
}
function textPlane(w, h, cw, ch, draw) {
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding;
  const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: tex, transparent: true }));
  m.userData.redraw = (...a) => { draw(cv.getContext('2d'), cw, ch, ...a); tex.needsUpdate = true; };
  m.userData.redraw();
  return m;
}
const band = phong(TEX.stone, TEX.stoneN, { color: 0x8a8f90 });
// ---- drop tower: ledges at 20 / 30 / 50 / 80 m and the 100 m top, teleport pads at the base ----
const LEDGES = [
  { h: 30.5, d: [1, 0], label: '30 m', note: '30 dmg · 10% lose a hand' },
  { h: 50.5, d: [0, 1], label: '50 m', note: '70 dmg · 20% lose a hand' },
  { h: 80.5, d: [-1, 0], label: '80 m', note: 'DEATH · 40% lose a hand' },
  { h: 130.5, d: [0, -1], label: '130 m', note: 'DEATH · 40% lose a hand' },
  { h: 200.3, d: null, label: '200 m', note: 'DEATH · 40% lose a hand' }
];
const LEDGE_OUT = 4.5; // ledge centre distance from the tower's centre
function ledgeRect(L) { // walkable area on a ledge (with a margin so calm bots don't wander off)
  if (!L.d) return { x0: TOWER.x - 3, x1: TOWER.x + 3, z0: TOWER.z - 3, z1: TOWER.z + 3 };
  const cx = TOWER.x + L.d[0] * LEDGE_OUT, cz = TOWER.z + L.d[1] * LEDGE_OUT, hx = L.d[0] ? 1.7 : 1.4, hz = L.d[1] ? 1.7 : 1.4;
  return { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz };
}
{
  const TX = TOWER.x, TZ = TOWER.z, H = TOWER.h;
  box(TX, H / 2, TZ, 4, H, 4, 'stone');
  for (let y = 10; y < H; y += 10) { const m = new T.Mesh(boxGeo(4.08, 0.25, 4.08, 2.2), band); m.position.set(TX, y, TZ); scene.add(m); }
  box(TX, H + 0.15, TZ, 8, 0.3, 8, 'wood', MAT.plank);
  LEDGES.forEach(L => {
    const sign = textPlane(1.6, 0.7, 512, 224, (x, w, h) => {
      x.fillStyle = '#20130b'; x.fillRect(0, 0, w, h);
      x.fillStyle = L.h > 75 ? '#ff6b5b' : '#ffd88a'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '900 96px system-ui,sans-serif'; x.fillText(L.label, w / 2, 80);
      x.fillStyle = '#f2e6d0'; x.font = 'bold 34px system-ui,sans-serif'; x.fillText(L.note, w / 2, 172);
    });
    if (!L.d) { sign.position.set(TX, H + 1.4, TZ + 3.9); scene.add(sign); return; }
    const [dx, dz] = L.d;
    box(TX + dx * LEDGE_OUT, L.h - 0.15, TZ + dz * LEDGE_OUT, dx ? 5 : 4, 0.3, dz ? 5 : 4, 'wood', MAT.plank);
    sign.position.set(TX + dx * 2.03, L.h + 1.5, TZ + dz * 2.03); sign.rotation.y = Math.atan2(dx, dz);
    scene.add(sign);
  });
  // teleport pads: touch one with a hand to go to that height
  LEDGES.forEach((L, i) => {
    const px = 4 + i * 1.15, pz = -11.5;
    box(px, 0.06, pz, 0.9, 0.12, 0.9, 'metal', new T.MeshStandardMaterial({ map: TEX.metal, color: 0x55606a, emissive: L.h > 75 ? 0x8a1010 : 0x1f6a2a, metalness: 0.5, roughness: 0.5 }));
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
{ // boss arena: stone floor ringed by pillars with torches, open toward spawn
  const AX = ARENA.x, AZ = ARENA.z, gate = Math.atan2(-AZ, -AX);
  box(AX, -0.1, AZ, 15, 0.4, 15, 'stone');
  const flame = new T.MeshBasicMaterial({ color: 0xff7a1a }), coal = new T.MeshBasicMaterial({ color: 0xffd060 });
  for (let k = 1; k < 12; k++) {
    const a = gate + k * Math.PI / 6, x = AX + Math.cos(a) * 7, z = AZ + Math.sin(a) * 7;
    box(x, 1.5, z, 0.9, 3, 0.9, 'stone');
    const f1 = new T.Mesh(new T.BoxGeometry(0.34, 0.34, 0.34), flame); f1.position.set(x, 3.17, z); f1.rotation.y = a; scene.add(f1);
    const f2 = new T.Mesh(new T.BoxGeometry(0.18, 0.3, 0.18), coal); f2.position.set(x, 3.4, z); f2.rotation.y = a + 0.7; scene.add(f2);
  }
  const sx = AX + Math.cos(gate) * 8.8, sz = AZ + Math.sin(gate) * 8.8;
  box(sx, 0.8, sz, 0.14, 1.6, 0.14, 'wood');
  const sign = textPlane(1.7, 0.95, 512, 288, (x, w, h) => {
    x.fillStyle = '#1b0f0b'; x.fillRect(0, 0, w, h); x.strokeStyle = '#7a1a10'; x.lineWidth = 12; x.strokeRect(6, 6, w - 12, h - 12);
    x.textAlign = 'center'; x.fillStyle = '#ff5a3a'; x.font = '900 64px system-ui,sans-serif'; x.fillText('BOSS ARENA', w / 2, 82);
    x.fillStyle = '#f2e6d0'; x.font = 'bold 50px system-ui,sans-serif'; x.fillText('BRUTUS', w / 2, 160);
    x.fillStyle = '#ffd27a'; x.font = 'bold 36px system-ui,sans-serif'; x.fillText('Kill him: +10 Ambers', w / 2, 230);
  });
  sign.position.set(sx, 1.95, sz); sign.rotation.y = Math.atan2(Math.cos(gate), Math.sin(gate)); scene.add(sign);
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

function shadeGround(geo, cols) { // soft contact shadows on the ground around trunks, rocks, posts and walls
  const C = geo.attributes.color, P = geo.attributes.position, near = cols.filter(c => c.c.y - c.h.y < terrainH(c.c.x, c.c.z) + 0.6 && c.h.x < 6);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i); let ao = 1;
    for (const c of near) {
      const dx = Math.max(0, Math.abs(x - c.c.x) - c.h.x), dz = Math.max(0, Math.abs(z - c.c.z) - c.h.z); if (dx > 1.5 || dz > 1.5) continue;
      ao *= 1 - 0.5 * Math.exp(-Math.hypot(dx, dz) / 0.45);
    }
    if (ao < 1) C.setXYZ(i, C.getX(i) * ao, C.getY(i) * ao, C.getZ(i) * ao);
  }
  C.needsUpdate = true;
}
function mergeStatic(parent, mats) { // one draw call per material for all the static scenery (Quest-friendly)
  const groups = new Map();
  parent.children.slice().forEach(o => { if (!(o instanceof T.Mesh) || !mats.has(o.material) || o.children.length) return; if (!groups.has(o.material)) groups.set(o.material, []); groups.get(o.material).push(o); });
  const nm = new T.Matrix3(), v = V3();
  for (const [mat, list] of groups) {
    if (list.length < 2) continue;
    let nv = 0, ni = 0; list.forEach(o => { const g = o.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; });
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni); let vo = 0, io = 0;
    list.forEach(o => {
      o.updateMatrixWorld(true);
      const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      nm.getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
        if (N) { v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z; }
        if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo; else for (let i = 0; i < P.count; i++) idx[io++] = vo + i;
      vo += P.count; parent.remove(o);
    });
    const mg = new T.BufferGeometry();
    mg.setAttribute('position', new T.BufferAttribute(pos, 3)); mg.setAttribute('normal', new T.BufferAttribute(nor, 3)); mg.setAttribute('uv', new T.BufferAttribute(uv, 2));
    mg.setIndex(new T.BufferAttribute(idx, 1)); mg.computeBoundingSphere && mg.computeBoundingSphere();
    parent.add(new T.Mesh(mg, mat));
  }
}
shadeGround(terrainGeo, colliders);
mergeStatic(scene, new Set(Object.values(MAT).concat([band])));
const mainWorld = scene.children.filter(o => o !== rig && o !== hemi && o !== sun && o !== skyMesh);
// ---------- THE HOLLOW: the monster map (dark, foggy woods at night) ----------
function hollowH(x, z) {
  const lx = x - HOL.x, lz = z - HOL.z, r = Math.hypot(lx, lz);
  let h = Math.sin(lx * 0.09) * Math.cos(lz * 0.08) * 0.9 + Math.sin(lx * 0.21 + 1.1) * Math.sin(lz * 0.17 + 0.3) * 0.45 + Math.sin(lx * 0.53) * Math.sin(lz * 0.47) * 0.12;
  h *= smooth(6, 11, Math.hypot(x - CAMP.x, z - CAMP.z)) * smooth(4.5, 8, Math.hypot(x - HCABIN.x, z - HCABIN.z)) * smooth(5, 9, Math.hypot(x - HGRAVE.x, z - HGRAVE.z)) * smooth(3, 6, Math.hypot(x - HWATCH.x, z - HWATCH.z));
  return h + Math.max(0, r - 47) ** 2 * 0.3;
}
const hollow = new T.Group(); hollow.visible = false; scene.add(hollow);
const hollowEnv = { light: null, flames: [], lanterns: [] };
let hollowGeo = null;
function makePortal(x, z, yaw, to, col1, col2, label) { // stone arch with a swirling gate; touch it to travel
  const g0 = terrainH(x, z), c = Math.cos(yaw), s2 = Math.sin(yaw);
  const px = (dx, dz) => [x + dx * c + dz * s2, z - dx * s2 + dz * c];
  for (const sx of [-1.15, 1.15]) { const [a, b] = px(sx, 0); box(a, g0 + 1.5, b, 0.6, 3.1, 0.6, 'stone'); }
  { const m = new T.Mesh(boxGeo(3, 0.55, 0.7, 2.2), MAT.stone); m.position.set(x, g0 + 3.2, z); m.rotation.y = yaw; WORLD.add(m); }
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 8, 128, 128, 128); grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.25, col2); grd.addColorStop(0.75, col1); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 5;
  for (let k = 0; k < 5; k++) { g.beginPath(); for (let t = 0; t < 1; t += 0.02) { const a = k * 1.2566 + t * 7, r = 12 + t * 110; g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); } g.stroke(); }
  const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding;
  const gate = new T.Mesh(new T.PlaneGeometry(1.75, 2.75), new T.MeshBasicMaterial({ map: tex, transparent: true, side: T.DoubleSide, depthWrite: false, fog: false }));
  gate.position.set(x, g0 + 1.45, z); gate.rotation.y = yaw; WORLD.add(gate);
  const sx = Math.abs(c) > 0.5 ? 1.7 : 0.18, sz = Math.abs(c) > 0.5 ? 0.18 : 1.7;
  COLS.push({ c: V3(x, g0 + 1.45, z), h: V3(sx / 2, 1.35, sz / 2), surf: 'stone', portal: to });
  const sign = textPlane(1.5, 0.42, 512, 144, (xx, w, h) => { xx.fillStyle = 'rgba(8,8,12,.85)'; xx.fillRect(0, 0, w, h); xx.fillStyle = col2; xx.textAlign = 'center'; xx.font = '900 64px system-ui,sans-serif'; xx.fillText(label, w / 2, 70); xx.fillStyle = '#ddd'; xx.font = 'bold 30px system-ui'; xx.fillText('touch the portal', w / 2, 122); });
  sign.position.set(x, g0 + 3.85, z); sign.rotation.y = yaw; WORLD.add(sign);
  portals.push(gate);
}
const portals = [];
// portal in the playground, near spawn
makePortal(-4.5, -9.5, 0, 'hollow', '#4a0a3a', '#ff3a6a', 'THE HOLLOW');
makePortal(-8.6, -9.5, 0, 'monster', '#3a0505', '#ff7a2a', 'BE THE MONSTER');
WORLD = hollow; COLS = colliders2;
{ // ground
  const g = new T.PlaneGeometry(130, 130, 150, 150); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv, col = [], c = new T.Color(), dead = new T.Color(0.62, 0.55, 0.4), dark = new T.Color(0.36, 0.34, 0.28), mud = new T.Color(0.5, 0.4, 0.3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + HOL.x, z = p.getZ(i) + HOL.z;
    p.setXYZ(i, x, hollowH(x, z), z); uv.setXY(i, x / 1.8, z / 1.8);
    c.copy(dead).lerp(dark, Math.max(0, Math.sin(x * 0.31) * Math.sin(z * 0.27) + Math.sin(x * 0.07 + z * 0.11) * 0.6) * 0.6);
    c.lerp(mud, smooth(7, 4, Math.hypot(x - CAMP.x, z - CAMP.z)) * 0.6);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  hollowGeo = g;
  hollow.add(new T.Mesh(g, new T.MeshPhongMaterial({ map: TEX.grass, normalMap: TEX.grassN, vertexColors: true, shininess: 3, specular: 0x060606 })));
}
const hrng = (seed => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; })(4242);
const hr = (a, b) => a + hrng() * (b - a);
const busy = [[CAMP, 10.5], [HCABIN, 7], [HGRAVE, 8.5], [HWATCH, 5], [{ x: 0, z: 400 }, 4]];
const freeAt = (x, z, pad = 0) => busy.every(([p, r]) => Math.hypot(x - p.x, z - p.z) > r + pad);
{ // dead trees with bare branches
  const branchMat = MAT.wood, trees = [];
  for (let k = 0, tries = 0; k < 52 && tries < 900; tries++) {
    const a = hr(0, Math.PI * 2), r = Math.sqrt(hrng()) * 44, x = HOL.x + Math.cos(a) * r, z = HOL.z + Math.sin(a) * r;
    if (!freeAt(x, z) || trees.some(t => Math.hypot(t[0] - x, t[1] - z) < 3.6)) continue;
    trees.push([x, z]); k++;
    const g = hollowH(x, z), H = hr(6, 10.5), w = hr(0.42, 0.62);
    box(x, g + H / 2 - 0.3, z, w, H, w, 'wood');
    const nb = 3 + Math.floor(hrng() * 3);
    for (let i = 0; i < nb; i++) {
      const L = hr(1.2, 2.6), t = hr(0.55, 1.15), yw = hr(0, Math.PI * 2), y0 = g + H * hr(0.45, 0.95);
      const d = V3(Math.sin(t) * Math.cos(yw), Math.cos(t), Math.sin(t) * Math.sin(yw));
      const m = new T.Mesh(boxGeo(0.15, L, 0.15, 1.2), branchMat);
      m.position.set(x, y0, z).addScaledVector(d, L / 2); m.quaternion.setFromUnitVectors(Y, d); hollow.add(m);
      if (hrng() < 0.6) { const d2 = d.clone().add(V3(hr(-0.6, 0.6), 0.5, hr(-0.6, 0.6))).normalize(), L2 = L * 0.5, tip = V3(x, y0, z).addScaledVector(d, L);
        const m2 = new T.Mesh(boxGeo(0.08, L2, 0.08, 1.2), branchMat); m2.position.copy(tip).addScaledVector(d2, L2 / 2); m2.quaternion.setFromUnitVectors(Y, d2); hollow.add(m2); }
    }
  }
}
for (let k = 0, tries = 0; k < 16 && tries < 300; tries++) { // rocks
  const a = hr(0, Math.PI * 2), r = hr(6, 43), x = HOL.x + Math.cos(a) * r, z = HOL.z + Math.sin(a) * r;
  if (!freeAt(x, z, 1)) continue; k++;
  const sx = hr(1, 2.6), sy = hr(0.6, 1.8), sz = hr(1, 2.4); box(x, hollowH(x, z) + sy / 2 - 0.2, z, sx, sy, sz, 'stone');
}
const lanternMat = new T.MeshBasicMaterial({ color: 0xffa040 });
function lantern(x, z, h = 1.7) { const g = hollowH(x, z); box(x, g + h / 2, z, 0.12, h, 0.12, 'wood'); const m = new T.Mesh(new T.BoxGeometry(0.2, 0.26, 0.2), lanternMat); m.position.set(x, g + h + 0.1, z); hollow.add(m); hollowEnv.lanterns.push(m); }
{ // the cabin: plank shack with a broken wall, a hole in the roof, a table and a dim lantern
  const cx = HCABIN.x, cz = HCABIN.z, g = hollowH(cx, cz), P = MAT.plank, T2 = g + 0.2;
  box(cx, g + 0.1, cz, 6, 0.2, 5, 'wood', P);
  box(cx, T2 + 1.3, cz - 2.45, 6, 2.6, 0.15, 'wood', P);                     // back
  box(cx - 2.95, T2 + 1.3, cz, 0.15, 2.6, 5, 'wood', P);                     // left
  box(cx + 2.95, T2 + 1.3, cz - 1.6, 0.15, 2.6, 1.8, 'wood', P);             // right, broken open
  box(cx + 2.95, T2 + 0.4, cz + 1.2, 0.15, 0.8, 2.6, 'wood', P);
  box(cx - 1.85, T2 + 1.3, cz + 2.45, 2.3, 2.6, 0.15, 'wood', P); box(cx + 1.85, T2 + 1.3, cz + 2.45, 2.3, 2.6, 0.15, 'wood', P); // front with a door gap
  box(cx, T2 + 2.4, cz + 2.45, 1.4, 0.4, 0.15, 'wood', P);
  box(cx - 1.5, T2 + 2.7, cz, 3.2, 0.18, 5.4, 'wood', P); box(cx + 2.2, T2 + 2.7, cz, 1.8, 0.18, 5.4, 'wood', P); // roof with a hole
  box(cx - 1.4, T2 + 0.4, cz - 1.2, 1.6, 0.08, 0.9, 'wood', P); box(cx - 1.4, T2 + 0.2, cz - 1.2, 0.12, 0.4, 0.12, 'wood');
  const lm = new T.Mesh(new T.BoxGeometry(0.16, 0.22, 0.16), lanternMat); lm.position.set(cx - 1.2, T2 + 0.56, cz - 1.1); hollow.add(lm); hollowEnv.lanterns.push(lm);
}
{ // graveyard: crooked rows of headstones inside an iron fence
  const gx = HGRAVE.x, gz = HGRAVE.z;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    if (hrng() < 0.18) continue;
    const x = gx - 3 + i * 2 + hr(-0.3, 0.3), z = gz - 2.4 + j * 1.6 + hr(-0.2, 0.2), hh = hr(0.6, 1.1);
    box(x, hollowH(x, z) + hh / 2 - 0.05, z, hr(0.45, 0.65), hh, 0.16, 'stone');
  }
  const W = 5.2, D = 4, g = hollowH(gx, gz);
  for (let t = -W; t <= W + 0.01; t += 1.04) for (const zz of [-D, D]) { if (zz === D && Math.abs(t) < 1) continue; box(gx + t, g + 0.6, gz + zz, 0.07, 1.2, 0.07, 'metal'); }
  for (let t = -D + 1; t <= D - 1 + 0.01; t += 1) for (const xx of [-W, W]) box(gx + xx, g + 0.6, gz + t, 0.07, 1.2, 0.07, 'metal');
  for (const zz of [-D, D]) for (const yy of [0.35, 1.05]) { if (zz === D) { box(gx - 3.1, g + yy, gz + zz, 4.2, 0.05, 0.05, 'metal'); box(gx + 3.1, g + yy, gz + zz, 4.2, 0.05, 0.05, 'metal'); } else box(gx, g + yy, gz + zz, W * 2, 0.05, 0.05, 'metal'); }
  for (const xx of [-W, W]) for (const yy of [0.35, 1.05]) box(gx + xx, g + yy, gz, 0.05, 0.05, D * 2, 'metal');
}
{ // watchtower: climb the rungs to get up out of reach
  const wx = HWATCH.x, wz = HWATCH.z, g = hollowH(wx, wz), H = 7;
  for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) box(wx + dx, g + H / 2, wz + dz, 0.3, H, 0.3, 'wood');
  box(wx, g + H, wz, 3.2, 0.2, 3.2, 'wood', MAT.plank);
  box(wx, g + H + 0.6, wz - 1.55, 3.2, 0.1, 0.1, 'wood'); box(wx - 1.55, g + H + 0.6, wz, 0.1, 0.1, 3.2, 'wood'); box(wx + 1.55, g + H + 0.6, wz, 0.1, 0.1, 3.2, 'wood');
  for (let k = 0; k < 15; k++) box(wx, g + 0.45 + k * 0.45, wz + 1.62, 0.9, 0.07, 0.07, 'wood');
  lantern(wx + 1.2, wz - 1.2, 0.01 + H);
}
{ // camp: fire pit, log seats, a lean-to, lanterns; monsters won't step into the firelight
  const cx = CAMP.x, cz = CAMP.z, g = hollowH(cx, cz);
  for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; box(cx + Math.cos(a) * 0.85, g + 0.12, cz + Math.sin(a) * 0.85, 0.32, 0.26, 0.32, 'stone'); }
  box(cx, g + 0.2, cz - 2.4, 2.2, 0.38, 0.38, 'wood'); box(cx - 2.4, g + 0.2, cz, 0.38, 0.38, 2.2, 'wood'); box(cx + 2.4, g + 0.2, cz + 0.3, 0.38, 0.38, 2.2, 'wood');
  const fm = [new T.MeshBasicMaterial({ color: 0xff5a14 }), new T.MeshBasicMaterial({ color: 0xffa52a }), new T.MeshBasicMaterial({ color: 0xffe08a })];
  for (let k = 0; k < 5; k++) { const f = new T.Mesh(new T.CylinderGeometry(0, 0.22 - k * 0.025, 0.55 + k * 0.08, 6), fm[k % 3]); f.position.set(cx + Math.cos(k * 1.3) * 0.18, g + 0.4, cz + Math.sin(k * 1.3) * 0.18); hollow.add(f); hollowEnv.flames.push(f); }
  const fire = new T.PointLight(0xff7a2a, 2.4, 16, 2); fire.position.set(cx, g + 1.1, cz); hollow.add(fire); hollowEnv.light = fire;
  for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; const m = new T.Mesh(new T.SphereGeometry(0.12, 6, 4), new T.MeshLambertMaterial({ color: 0xd8d2c4 })); m.position.set(cx + Math.cos(a) * CAMP_R, hollowH(cx + Math.cos(a) * CAMP_R, cz + Math.sin(a) * CAMP_R) + 0.05, cz + Math.sin(a) * CAMP_R); hollow.add(m); }
  { const a = new T.Mesh(boxGeo(2.6, 0.08, 2.4, 1.6), MAT.plank); a.position.set(cx + 3.3, g + 1, cz + 2.6); a.rotation.x = 0.75; hollow.add(a); box(cx + 3.3, g + 0.9, cz + 3.4, 2.6, 1.8, 0.12, 'wood'); }
  lantern(cx - 3.2, cz - 3.4); lantern(cx + 3.6, cz - 3.0);
  const sign = textPlane(1.5, 0.62, 512, 212, (x, w, h) => { x.fillStyle = '#16100a'; x.fillRect(0, 0, w, h); x.textAlign = 'center'; x.fillStyle = '#ffb35a'; x.font = '900 56px system-ui,sans-serif'; x.fillText('STAY IN THE FIRELIGHT', w / 2, 78); x.fillStyle = '#e8dcc8'; x.font = 'bold 32px system-ui'; x.fillText('Charcoal · Angler · Shredder', w / 2, 140); x.fillText('hunt out there', w / 2, 184); });
  box(cx - 2.6, g + 0.7, cz + 3.6, 0.12, 1.4, 0.12, 'wood'); sign.position.set(cx - 2.6, g + 1.6, cz + 3.55); sign.rotation.y = 0.35; hollow.add(sign);
  makePortal(cx, cz + 5.5, Math.PI, 'main', '#0a3a1a', '#6aff9a', 'PLAYGROUND');
}
// lantern trail from camp toward the middle, and a few lost ones in the woods
[[2, 428], [-1.5, 420], [1, 411], [-6, 403], [-11, 396], [8, 402], [14, 404], [9, 386], [-28, 412], [27, 384], [-20, 370]].forEach(([x, z]) => lantern(x, z));
{ // the moon
  const m = new T.Mesh(new T.SphereGeometry(13, 20, 12), new T.MeshBasicMaterial({ color: 0xdfe6ff, fog: false })); m.position.set(-150, 170, 240); hollow.add(m);
}
WORLD = scene; COLS = colliders;
shadeGround(hollowGeo, colliders2);
mergeStatic(hollow, new Set(Object.values(MAT).concat([lanternMat])));
let inHollow = false;
function setEnv(h) { // the playground by day / the hollow at night
  inHollow = h;
  hollow.visible = h; mainWorld.forEach(o => { o.visible = !h; }); if (typeof mirror !== 'undefined' && mirror) mirror.visible = !h;
  skyMesh.visible = !h;
  scene.background.set(h ? 0x05070c : 0x9fd3e6);
  scene.fog.color.set(h ? 0x070a10 : 0xa9d6e2); scene.fog.near = h ? 2.5 : 40; scene.fog.far = h ? 34 : 260;
  hemi.color.set(h ? 0x40506e : 0xdff3ff); hemi.groundColor.set(h ? 0x0a0a0a : 0x4a5a32); hemi.intensity = h ? 0.5 : 0.85;
  sun.color.set(h ? 0x9fb4ff : 0xfff1d6); sun.intensity = h ? 0.42 : 1.0;
}
function updateHollowFx(dt, t) {
  portals.forEach(p => { const m = p.material.map; if (m.center) { m.center.set(0.5, 0.5); m.rotation = -t * 0.9; } p.material.opacity = 0.82 + Math.sin(t * 3) * 0.12; });
  if (!inHollow) return;
  hollowEnv.flames.forEach((f, k) => { f.scale.set(1, 0.75 + 0.35 * Math.abs(Math.sin(t * (7 + k) + k)), 1); });
  if (hollowEnv.light) hollowEnv.light.intensity = 2.2 + Math.sin(t * 13) * 0.15 + Math.sin(t * 7.3) * 0.2;
}
// ---------- physics distance field ----------
const SD = { d: 0, n: V3(), surf: 'grass', col: null };
function sdScene(p, r) {
  const e = 0.05, h = terrainH(p.x, p.z);
  SD.n.set(-(terrainH(p.x + e, p.z) - terrainH(p.x - e, p.z)) / (2 * e), 1, -(terrainH(p.x, p.z + e) - terrainH(p.x, p.z - e)) / (2 * e)).normalize();
  SD.d = (p.y - h) * SD.n.y; SD.surf = 'grass'; SD.col = null;
  const cols = p.z > 200 ? colliders2 : colliders;
  for (let i = 0; i < cols.length; i++) {
    const b = cols[i];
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
    const hidden = [];
    for (const g of mirrorCull()) if (g.visible && g.children[0] && g.children[0].getWorldPosition(gV).distanceTo(mPos) > 18) { g.visible = false; hidden.push(g); }
    rend.render(sc, vcam);
    for (const g of hidden) g.visible = true;
    rend.xr.enabled = xrOn;
    rend.setRenderTarget(curRT);
    if (cam.viewport !== undefined) rend.state.viewport(cam.viewport);
    mesh.visible = true;
  };
  return mesh;
}
function mirrorCull() {
  const out = [];
  for (const b of bots) if (b.av) out.push(b.av.group);
  for (const c of corpses) out.push(c.av.group);
  for (const r of remotes.values()) out.push(r.av.group);
  return out;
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
    if (m.emissiveFactor && Math.max(...m.emissiveFactor) > 0) { // glowing eyes, lures, rings
      mat.emissive = new T.Color(m.emissiveFactor[0], m.emissiveFactor[1], m.emissiveFactor[2]);
      mat.emissiveIntensity = (m.extensions && m.extensions.KHR_materials_emissive_strength && m.extensions.KHR_materials_emissive_strength.emissiveStrength) || 1.6;
    }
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
  const parentOf = []; J.nodes.forEach((n, i) => (n.children || []).forEach(c => { parentOf[c] = i; }));
  const nodeW = [];
  const nw = i => nodeW[i] || (nodeW[i] = (() => { const n = J.nodes[i]; const m = new T.Matrix4().compose(V3().fromArray(n.translation || [0, 0, 0]), new T.Quaternion().fromArray(n.rotation || [0, 0, 0, 1]), V3().fromArray(n.scale || [1, 1, 1])); return parentOf[i] !== undefined ? nw(parentOf[i]).clone().multiply(m) : m; })());
  const jointNames = skin.joints.map(j => J.nodes[j].name || ''), jIdx = n => jointNames.indexOf(n), nodeIdx = n => J.nodes.findIndex(x => x.name === n);
  // GORA_Rig's finger bind matrices don't match its finger bones (they point the opposite way), which mangles the
  // fingers as soon as they're skinned. The bones themselves follow the finger meshes, so bind to the bones' rest pose.
  { const W = new T.Matrix4(), I = new T.Matrix4();
    skin.joints.forEach((j, k) => {
      I.fromArray(ibm, k * 16); W.copy(nw(j)).multiply(I);
      let err = 0; for (let e = 0; e < 16; e++) err = Math.max(err, Math.abs(W.elements[e] - (e % 5 === 0 ? 1 : 0)));
      if (err > 1e-3) nw(j).clone().invert().toArray(ibm, k * 16);
    }); }
  // 1) merge the small untextured face meshes (eyes, pupils, nostrils, mouth) into one vertex-coloured mesh: fewer draw calls per monkey
  const small = prims.filter(pr => !mats[pr.mat].map && pr.geo.index);
  if (small.length > 1 && mats.some(m => m.map)) { // (all-untextured meshes like the monsters keep their own materials)
    const pos = [], nor = [], si = [], sw = [], col = [], idx = []; let base = 0;
    small.forEach(pr => {
      const A = pr.geo.attributes, c = mats[pr.mat].color, I = pr.geo.index;
      for (let v = 0; v < A.position.count; v++) {
        pos.push(A.position.getX(v), A.position.getY(v), A.position.getZ(v));
        nor.push(A.normal.getX(v), A.normal.getY(v), A.normal.getZ(v));
        si.push(A.skinIndex.getX(v), A.skinIndex.getY(v), A.skinIndex.getZ(v), A.skinIndex.getW(v));
        sw.push(A.skinWeight.getX(v), A.skinWeight.getY(v), A.skinWeight.getZ(v), A.skinWeight.getW(v));
        col.push(c.r, c.g, c.b);
      }
      for (let t = 0; t < I.count; t++) idx.push(base + I.getX(t));
      base += A.position.count;
    });
    const g2 = new T.BufferGeometry();
    g2.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g2.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    g2.setAttribute('skinIndex', new T.Uint16BufferAttribute(si, 4)); g2.setAttribute('skinWeight', new T.Float32BufferAttribute(sw, 4));
    g2.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g2.setIndex(idx);
    const fm = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, skinning: true }); fm.name = 'FaceDetails';
    mats.push(fm);
    for (const pr of small) prims.splice(prims.indexOf(pr), 1);
    prims.push({ geo: g2, mat: mats.length - 1 });
  }
  // 2) a LowerBody bone: everything below the waist moves to it, so a torso can be torn in half
  const rootJ = Math.max(0, jIdx('Root')), LBJ = skin.joints.length, rootW = V3().setFromMatrixPosition(nw(skin.joints[rootJ]));
  const cutY = rootW.y - 0.21;
  prims.forEach(pr => {
    const P = pr.geo.attributes.position, SI = pr.geo.attributes.skinIndex;
    for (let v = 0; v < P.count; v++) {
      if (P.getY(v) >= cutY) continue;
      if (SI.getX(v) === rootJ) SI.setX(v, LBJ); if (SI.getY(v) === rootJ) SI.setY(v, LBJ);
      if (SI.getZ(v) === rootJ) SI.setZ(v, LBJ); if (SI.getW(v) === rootJ) SI.setW(v, LBJ);
    }
  });
  const lbBind = new T.Matrix4().makeTranslation(rootW.x, cutY, rootW.z);
  // 3) every part that can be ripped off, as a static mesh in the space of the bone it hangs from
  const extract = (set, frameM, triFilter) => {
    const inv = frameM.clone().invert(), nrm = new T.Matrix3().getNormalMatrix(inv), parts = [], cen = V3(); let cn = 0;
    prims.forEach(pr => {
      if (!pr.geo.index) return;
      const A = pr.geo.attributes, P = A.position, Jn = A.skinIndex, Wt = A.skinWeight, N = A.normal, UV = A.uv, CO = A.color, I = pr.geo.index;
      const wOf = v => (set.has(Jn.getX(v)) ? Wt.getX(v) : 0) + (set.has(Jn.getY(v)) ? Wt.getY(v) : 0) + (set.has(Jn.getZ(v)) ? Wt.getZ(v) : 0) + (set.has(Jn.getW(v)) ? Wt.getW(v) : 0);
      const map = new Int32Array(P.count).fill(-1), pos = [], nor = [], uv = [], col = [], idx = [], tc = V3();
      for (let t = 0; t < I.count; t += 3) {
        const a = I.getX(t), b = I.getX(t + 1), c = I.getX(t + 2);
        if (wOf(a) < 0.5 || wOf(b) < 0.5 || wOf(c) < 0.5) continue;
        if (triFilter) { tc.set((P.getX(a) + P.getX(b) + P.getX(c)) / 3, (P.getY(a) + P.getY(b) + P.getY(c)) / 3, (P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3); if (!triFilter(tc)) continue; }
        for (const v of [a, b, c]) {
          if (map[v] < 0) {
            map[v] = pos.length / 3;
            const q = V3().fromBufferAttribute(P, v).applyMatrix4(inv); pos.push(q.x, q.y, q.z); cen.add(q); cn++;
            if (N) { const nn = V3().fromBufferAttribute(N, v).applyMatrix3(nrm).normalize(); nor.push(nn.x, nn.y, nn.z); }
            if (UV) uv.push(UV.getX(v), UV.getY(v));
            if (CO) col.push(CO.getX(v), CO.getY(v), CO.getZ(v));
          }
          idx.push(map[v]);
        }
      }
      if (!idx.length) return;
      const g2 = new T.BufferGeometry();
      g2.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      if (nor.length) g2.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); else g2.computeVertexNormals();
      if (uv.length) g2.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      if (col.length) g2.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      g2.setIndex(idx);
      parts.push({ geo: g2, mat: pr.mat });
    });
    return { parts, center: cn ? cen.divideScalar(cn) : V3() };
  };
  const setOf = names => new Set(names.map(jIdx).filter(k => k >= 0)), M = n => nw(nodeIdx(n));
  const pieces = {};
  for (const key of ['R', 'L']) {
    const B = BN[key], pre = B.pre;
    pieces[key] = {
      upper: extract(setOf([B.up]), M(B.up)), lower: extract(setOf([B.lo]), M(B.lo)), hand: extract(setOf([B.hand]), M(B.hand)),
      finger: [['Thumb01', 'Thumb02', 'ThumbTip'], ['Index01', 'Index02', 'Index03', 'IndexTip'], ['Middle01', 'Middle02', 'Middle03', 'MiddleTip']]
        .map(f => extract(setOf(f.map(n => pre + n)), M(pre + f[0])))
    };
  }
  const headSet = setOf(['Head', 'Jaw', 'UpperLip', 'MouthCorner_L', 'MouthCorner_R', 'Brow_L', 'Brow_R', 'UpperLid_L', 'UpperLid_R']);
  const HM = M('Head'), hx = V3().setFromMatrixPosition(HM).x;
  pieces.headR = extract(headSet, HM, c => c.x >= hx);
  pieces.headL = extract(headSet, HM, c => c.x < hx);
  pieces.lowerTorso = extract(new Set([LBJ]), lbBind);
  // 4) extra (unskinned) meshes hanging off a bone, e.g. the Shredder's saw disc
  const extras = [];
  J.nodes.forEach((n, i) => {
    if (n.mesh === undefined || i === meshNode) return;
    const ps = J.meshes[n.mesh].primitives.map(p => {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(accessor(g, p.attributes.POSITION), 3));
      if (p.attributes.NORMAL !== undefined) geo.setAttribute('normal', new T.BufferAttribute(accessor(g, p.attributes.NORMAL), 3));
      if (p.indices !== undefined) geo.setIndex(new T.BufferAttribute(accessor(g, p.indices), 1));
      if (p.attributes.NORMAL === undefined) geo.computeVertexNormals();
      return { geo, mat: p.material ?? 0 };
    });
    const bb = new T.Box3(); ps.forEach(p => { p.geo.computeBoundingBox(); bb.union(p.geo.boundingBox); });
    const sz = bb.getSize(V3()), axis = sz.x <= sz.y && sz.x <= sz.z ? V3(1, 0, 0) : sz.y <= sz.z ? V3(0, 1, 0) : V3(0, 0, 1);
    extras.push({ node: i, name: n.name || '', prims: ps, axis, center: bb.getCenter(V3()) });
  });
  // 5) where the glowing lure sits (Angler), in the head bone's space
  let lure = null;
  { const li = mats.findIndex(m => /lure/i.test(m.name)); const hj = jIdx('Head');
    if (li >= 0 && hj >= 0) { const c = V3(); let k = 0; prims.forEach(pr => { if (pr.mat !== li) return; const P = pr.geo.attributes.position; for (let v = 0; v < P.count; v++) { c.x += P.getX(v); c.y += P.getY(v); c.z += P.getZ(v); k++; } });
      if (k) lure = c.divideScalar(k).sub(V3().setFromMatrixPosition(nw(skin.joints[hj]))); } }
  return { J, mats, prims, joints: skin.joints, ibm, meshNode, eye, eyes, mouth, pieces, lbIBM: lbBind.clone().invert(), cutY, rootY: rootW.y, extras, lure };
}

// ---------- avatar ----------
const BN = { // the +X arm chain is the avatar's right side (it faces -Z)
  R: { up: 'LeftUpperArm', lo: 'LeftLowerArm', hand: 'LeftHand', pre: 'Left' },
  L: { up: 'RightUpperArm', lo: 'RightLowerArm', hand: 'RightHand', pre: 'Right' }
};
function makeAvatar(TP, furHex, layer, flip) {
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
  const lb = new T.Bone(); lb.name = 'LowerBody';
  const rootNode = nodes[J.nodes.findIndex(n => n.name === 'Root')] || nodes[TP.joints[0]];
  rootNode.add(lb); lb.position.set(0, TP.cutY - TP.rootY, 0);
  const skel = new T.Skeleton([...TP.joints.map(i => nodes[i]), lb], [...TP.joints.map((_, k) => new T.Matrix4().fromArray(TP.ibm, k * 16)), TP.lbIBM.clone()]);
  const mats = TP.mats.map(m => m.clone());
  TP.prims.forEach(pr => {
    const m = new T.SkinnedMesh(pr.geo, mats[pr.mat]);
    m.frustumCulled = false;
    m.bind(skel, new T.Matrix4());
    if (layer) m.layers.set(layer);
    group.add(m);
  });
  const by = {}; nodes.forEach(b => { if (b) by[b.name] = b; });
  const extraNodes = [];
  (TP.extras || []).forEach(e => {
    const holder = nodes[e.node]; if (!holder) return;
    e.prims.forEach(pr => { const sm = mats[pr.mat].clone(); sm.skinning = false; const m = new T.Mesh(pr.geo, sm); if (layer) m.layers.set(layer); holder.add(m); });
    extraNodes.push({ node: holder, axis: e.axis, name: e.name, rest: holder.quaternion.clone(), center: e.center.clone() });
  });
  group.updateMatrixWorld(true);
  const wp = name => by[name].getWorldPosition(V3());
  const av = { group, by, fur: mats.filter(m => /fur/i.test(m.name)), yaw: 0, side: {}, face: {}, eyeOff: TP.eye.clone().sub(wp('Head')), headRel: by.Head.position.clone() };
  // GORA_Rig's hands are mirror images of their sides (the +X hand is shaped like a left hand). Your own first-person
  // body is turned around (flip) so each of your hands gets the correctly shaped one; the head still follows the headset.
  av.BN = flip ? { R: BN.L, L: BN.R } : BN; av.flip = !!flip;
  for (const key of ['R', 'L']) {
    const B = av.BN[key], sgn = key === 'R' ? 1 : -1;
    const pU = wp(B.up), pL = wp(B.lo), pH = wp(B.hand);
    const restU = pL.clone().sub(pU), restL = pH.clone().sub(pL);
    const pI = wp(B.pre + 'Index01'), pM = wp(B.pre + 'Middle01'), pT = wp(B.pre + 'Thumb01');
    const F = pI.clone().add(pM).multiplyScalar(0.5).sub(pH).normalize();                  // wrist -> knuckles
    const P = V3(0, 0, -1); P.sub(F.clone().multiplyScalar(F.dot(P))).normalize();         // palms face the front in the rest pose
    const Tb = pT.clone().sub(pH); Tb.sub(F.clone().multiplyScalar(F.dot(Tb))).sub(P.clone().multiplyScalar(P.dot(Tb))).normalize(); // thumb side
    // WebXR grip space: -Z runs up the handle toward the thumb, +X leaves the back of the right hand. Knuckles sit ~50 deg
    // below the handle axis, palms face each other.
    const Fg = V3(0, -0.766, -0.643), Pg = V3(-sgn, 0, 0);
    const Mr = new T.Matrix4().makeBasis(F, P, V3().crossVectors(F, P));
    const Mg = new T.Matrix4().makeBasis(Fg, Pg, V3().crossVectors(Fg, Pg));
    const C = new T.Quaternion().setFromRotationMatrix(Mg.multiply(Mr.transpose()));
    const fingers = [];
    const addF = (names, grp, maxA, thumb) => names.forEach((nm, k) => {
      const b = by[B.pre + nm]; if (!b || !b.children[0]) return;
      const dir = b.children[0].getWorldPosition(V3()).sub(b.getWorldPosition(V3())).normalize();
      const toward = thumb ? P.clone().multiplyScalar(0.8).addScaledVector(Tb, -0.6).normalize() : P;   // fingers fold into the palm, the thumb across it
      const ax = V3().crossVectors(dir, toward).normalize();
      fingers.push({ b, rest: b.quaternion.clone(), ax: ax.applyQuaternion(b.getWorldQuaternion(new T.Quaternion()).invert()), grp, max: maxA[k] });
    });
    addF(['Thumb01', 'Thumb02'], 0, [0.5, 0.7], true);
    addF(['Index01', 'Index02', 'Index03'], 1, [1.1, 1.15, 0.7]);
    addF(['Middle01', 'Middle02', 'Middle03'], 2, [1.15, 1.2, 0.75]);
    av.side[key] = { sgn, out: Math.sign(pU.x) || sgn, up: by[B.up], lo: by[B.lo], hand: by[B.hand], restU, restL, lenU: restU.length(), lenL: restL.length(), C,
      palmN: P, palm: pI.clone().add(pM).add(pH).multiplyScalar(1 / 3).sub(pH).addScaledVector(P, 0.022), fingers, curl: [0, 0, 0] };
  }
  ['Jaw', 'UpperLip', 'MouthCorner_L', 'MouthCorner_R', 'Brow_L', 'Brow_R', 'UpperLid_L', 'UpperLid_R'].forEach(n => { if (by[n]) av.face[n] = { b: by[n], rest: by[n].position.clone() }; });
  if (layer !== 5) av.tears = makeTears(group, layer); // first-person view has no face to cry on
  av.fparts = makeFaceParts(TP, by.Head, layer);
  av.layer = layer; av.lb = lb; av.color = furHex; av.caps = {}; av.scale = 1; av.TP = TP; av.extras = extraNodes;
  av.cut = { R: { upper: false, lower: false, hand: false, f: [false, false, false] }, L: { upper: false, lower: false, hand: false, f: [false, false, false] }, head: false, headHalf: false, torso: false };
  for (const key of ['R', 'L']) { const s = av.side[key]; s.f01 = ['Thumb01', 'Index01', 'Middle01'].map(n => by[av.BN[key].pre + n]); s.caps = { f: [] }; }
  av.sev = { get R() { return av.cut.R.hand; }, get L() { return av.cut.L.hand; } };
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
const qFlip = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI), qYaw = new T.Quaternion(), vAx = V3(), vA = V3(), vB = V3();
function poseAvatar(av, headP, headQ, hands, curls, ex, arm, dt) {
  tmpV.set(0, 0, -1).applyQuaternion(headQ);
  let dy = Math.atan2(-tmpV.x, -tmpV.z) - av.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  av.yaw += dy * Math.min(1, dt * (Math.abs(dy) > 0.9 ? 10 : 4));
  qYaw.setFromAxisAngle(Y, av.yaw);
  qRoot.copy(qYaw); if (av.flip) qRoot.multiply(qFlip);
  const root = av.by.Root, SC = av.scale;
  root.scale.setScalar(SC);
  tmpV2.copy(headP).sub(vE.copy(av.eyeOff).multiplyScalar(SC).applyQuaternion(headQ));
  root.position.copy(tmpV2).sub(tmpV3.copy(av.headRel).multiplyScalar(SC).applyQuaternion(qRoot));
  root.quaternion.copy(qRoot);
  av.by.Head.quaternion.copy(qInv.copy(qRoot).invert()).multiply(headQ);
  applyCutScales(av, arm);
  root.updateMatrixWorld(true);
  for (const key of ['R', 'L']) {
    const s = av.side[key], h = hands[key];
    if (av.cut[key].upper) continue;
    const Qh = qb.copy(h.q).multiply(s.C);
    vT.subVectors(h.p, vT.copy(s.palm).multiplyScalar(SC).applyQuaternion(Qh));
    s.up.getWorldPosition(vS);
    vDir.subVectors(vT, vS);
    const a = s.lenU * arm * SC, b = s.lenL * arm * SC;
    const d = clamp(vDir.length(), Math.abs(a - b) + 0.01, a + b - 0.002);
    vDir.normalize();
    const x = (a * a - b * b + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a * a - x * x));
    vPole.set(s.sgn * 0.9, -0.7, 0.55).applyQuaternion(qYaw);   // elbows out, down and back
    vPerp.copy(vPole).sub(tmpV.copy(vDir).multiplyScalar(vPole.dot(vDir))).normalize();
    vE.copy(vS).addScaledVector(vDir, x).addScaledVector(vPerp, hh);
    tmpV.copy(s.restU).normalize().applyQuaternion(qRoot);
    const Qu = qa.setFromUnitVectors(tmpV, tmpV2.subVectors(vE, vS).normalize()).multiply(qRoot);
    s.up.quaternion.copy(qInv.copy(qRoot).invert()).multiply(Qu);
    tmpV.copy(s.restL).normalize().applyQuaternion(Qu);
    tmpV2.copy(vS).addScaledVector(vDir, d).sub(vE).normalize();
    const Ql = tmpQ.setFromUnitVectors(tmpV, tmpV2).multiply(Qu);
    // forearm twist: roll the lower arm most of the way toward the hand's roll so the wrist doesn't pinch
    vAx.copy(tmpV2);
    vA.copy(s.palmN).applyQuaternion(Ql); vA.addScaledVector(vAx, -vA.dot(vAx));
    vB.copy(s.palmN).applyQuaternion(Qh); vB.addScaledVector(vAx, -vB.dot(vAx));
    if (vA.lengthSq() > 1e-6 && vB.lengthSq() > 1e-6) {
      const tw = Math.atan2(tmpV.crossVectors(vA, vB).dot(vAx), vA.dot(vB));
      Ql.premultiply(tmpQ2.setFromAxisAngle(vAx, tw * 0.75));
    }
    s.lo.quaternion.copy(qInv.copy(Qu).invert()).multiply(Ql);
    s.hand.quaternion.copy(qInv.copy(Ql).invert()).multiply(Qh);
    const c = curls[key];
    for (let i = 0; i < 3; i++) s.curl[i] += (0.12 + 0.88 * c[i] - s.curl[i]) * Math.min(1, dt * 18);   // a relaxed hand is never ruler-straight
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

// ---------- gore: wounds, blood, ripped-off pieces, ragdolls, corpses ----------
const rnd = (a, b) => a + Math.random() * (b - a);
let ENV = null; // sky reflections so blood and guts look wet
try { const pm = new T.PMREMGenerator(renderer), es = new T.Scene(); es.add(skyMesh.clone()); ENV = pm.fromScene(es, 0.04).texture; pm.dispose(); } catch (e) { ENV = null; }
if (ENV) { MAT.metal.envMap = ENV; MAT.metal.needsUpdate = true; }
const L22 = c => c.map(v => Math.pow(v, 2.2));
function fleshGeo() { // meat dome: muscle, clots, a little fat, fascia at the rim
  const g = new T.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position, col = [];
  const muscle = L22([0.55, 0.035, 0.04]), clot = L22([0.22, 0.008, 0.012]), fat = L22([0.86, 0.74, 0.52]), fascia = L22([0.6, 0.16, 0.16]);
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
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
function rimGeo() { // torn skin ring
  const g = new T.CylinderGeometry(1, 1, 1, 22, 2, true), p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i));
    if (y > 0.4) p.setY(i, y + Math.abs(Math.sin(a * 7)) * 0.35 + Math.abs(Math.sin(a * 13 + 1)) * 0.2);
    const t = y + 0.5;
    col.push(Math.pow(0.24 + 0.3 * t, 2.2), Math.pow(0.27 * (1 - t) + 0.02, 2.2), Math.pow(0.31 * (1 - t) + 0.02, 2.2));
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
function boneGeo() { // splintered bone
  const g = new T.CylinderGeometry(1, 1.1, 1, 10, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.45) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, 0.5 + Math.abs(Math.sin(a * 3 + 0.7)) * 0.45 + Math.abs(Math.sin(a * 5)) * 0.2); }
  g.translate(0, 0.5, 0); g.computeVertexNormals();
  return g;
}
function brainGeo() { // cut brain: folds of grey/pink matter
  const g = new T.SphereGeometry(1, 30, 14, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const f = Math.sin(x * 19 + Math.sin(z * 11) * 2) * Math.sin(z * 17 + Math.sin(x * 13) * 2);
    p.setXYZ(i, x * (1 + f * 0.05), y * (0.5 + 0.12 * f), z * (1 + f * 0.05));
    const c = f < -0.35 ? L22([0.45, 0.16, 0.17]) : Math.hypot(x, z) < 0.45 ? L22([0.9, 0.78, 0.74]) : L22([0.8, 0.55, 0.55]);
    col.push(c[0], c[1], c[2]);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
const tubeGeo = new T.CylinderGeometry(1, 0.75, 1, 7, 3); tubeGeo.translate(0, 0.5, 0);
const GORE_GEO = { flesh: fleshGeo(), rim: rimGeo(), bone: boneGeo(), tube: tubeGeo, blob: new T.SphereGeometry(1, 10, 6), disc: new T.CylinderGeometry(1, 1, 1, 10),
  brain: brainGeo(), ring: new T.CylinderGeometry(1, 1, 1, 14, 1, true), rib: new T.TorusGeometry(1, 0.05, 5, 14, Math.PI * 0.55), gut: new T.TorusGeometry(1, 0.36, 8, 16) };
const wet = (o) => Object.assign(o, ENV ? { envMap: ENV, envMapIntensity: 0.9 } : {});
const GORE = {
  flesh: new T.MeshStandardMaterial(wet({ vertexColors: true, roughness: 0.28, metalness: 0.05 })),
  rim: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: T.DoubleSide }),
  bone: new T.MeshStandardMaterial({ color: linCol('#e8dfcd'), roughness: 0.55 }),
  marrow: new T.MeshStandardMaterial({ color: linCol('#7a1c16'), roughness: 0.45 }),
  vessel: new T.MeshStandardMaterial(wet({ color: linCol('#7a0a22'), roughness: 0.15, metalness: 0.1 })),
  nerve: new T.MeshStandardMaterial({ color: linCol('#dccfa3'), roughness: 0.6 }),
  cart: new T.MeshStandardMaterial({ color: linCol('#e9d9d2'), roughness: 0.5, side: T.DoubleSide }),
  gut: new T.MeshStandardMaterial(wet({ color: linCol('#c98c88'), roughness: 0.18, metalness: 0.05 })),
  liver: new T.MeshStandardMaterial(wet({ color: linCol('#5c1414'), roughness: 0.25 })),
  brain: new T.MeshStandardMaterial(wet({ vertexColors: true, roughness: 0.3 })),
  blood: new T.MeshStandardMaterial(wet({ color: linCol('#a00000'), roughness: 0.05, metalness: 0.1, emissive: linCol('#2a0000') }))
};
// a cut surface. +Y points out of the wound. kind: limb | finger | neck | torso | brain
function makeGoreCap(R, layer, kind = 'limb') {
  const g = new T.Group();
  const add = (geo, mat, sx, sy, sz, x, y, z, rx = 0, rz = 0, ry = 0) => { const m = new T.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); if (layer) m.layers.set(layer); g.add(m); return m; };
  const beads = n => { for (let k = 0; k < n; k++) { const a = rnd(0, 6.28), d = rnd(0.2, 0.75); add(GORE_GEO.blob, GORE.blood, R * rnd(0.12, 0.22), R * 0.07, R * rnd(0.1, 0.2), Math.cos(a) * d * R, R * (0.33 - d * 0.2), Math.sin(a) * d * R); } };
  if (kind === 'brain') {
    add(GORE_GEO.ring, GORE.bone, R * 0.98, R * 0.16, R * 0.98, 0, R * 0.02, 0);
    add(GORE_GEO.brain, GORE.brain, R * 0.88, R * 0.6, R * 0.88, 0, 0, 0);
    beads(5);
    return g;
  }
  add(GORE_GEO.rim, GORE.rim, R * 1.03, R * 0.32, R * 1.03, 0, -R * 0.05, 0);
  add(GORE_GEO.flesh, GORE.flesh, R * 0.97, R * 0.38, R * 0.97, 0, 0, 0);
  if (kind === 'limb') {
    [[-0.32, 0.12, 0.17, 0.62], [0.3, -0.08, 0.13, 0.45]].forEach(([x, z, r, len]) => {
      add(GORE_GEO.bone, GORE.bone, R * r, R * len, R * r, R * x, R * 0.1, R * z, rnd(-0.15, 0.15), rnd(-0.2, 0.2));
      add(GORE_GEO.disc, GORE.marrow, R * r * 0.62, R * 0.05, R * r * 0.62, R * x, R * (0.1 + len * 0.86), R * z);
    });
    add(GORE_GEO.tube, GORE.vessel, R * 0.075, R * 0.42, R * 0.075, R * 0.08, R * 0.12, R * 0.45, 0.45, -0.2);
    add(GORE_GEO.tube, GORE.nerve, R * 0.045, R * 0.3, R * 0.045, -R * 0.12, R * 0.1, -R * 0.48, -0.4, 0.35);
  } else if (kind === 'finger') {
    add(GORE_GEO.bone, GORE.bone, R * 0.3, R * 0.55, R * 0.3, 0, R * 0.1, 0);
    add(GORE_GEO.disc, GORE.marrow, R * 0.18, R * 0.05, R * 0.18, 0, R * 0.55, 0);
  } else if (kind === 'neck') { // spine, cord, windpipe, gullet, carotids (front of the body is -Z)
    add(GORE_GEO.bone, GORE.bone, R * 0.3, R * 0.4, R * 0.3, 0, R * 0.05, R * 0.42);
    add(GORE_GEO.disc, GORE.nerve, R * 0.13, R * 0.06, R * 0.13, 0, R * 0.46, R * 0.42);
    add(GORE_GEO.ring, GORE.cart, R * 0.22, R * 0.45, R * 0.22, 0, R * 0.18, -R * 0.52);
    add(GORE_GEO.tube, GORE.gut, R * 0.12, R * 0.3, R * 0.12, R * 0.04, R * 0.05, -R * 0.12);
    add(GORE_GEO.tube, GORE.vessel, R * 0.08, R * 0.38, R * 0.08, R * 0.45, R * 0.05, -R * 0.25, 0.2, -0.25);
    add(GORE_GEO.tube, GORE.vessel, R * 0.08, R * 0.38, R * 0.08, -R * 0.45, R * 0.05, -R * 0.25, 0.2, 0.25);
  } else if (kind === 'torso') { // spine, ribs, spilling intestines, liver
    add(GORE_GEO.bone, GORE.bone, R * 0.12, R * 0.3, R * 0.12, 0, R * 0.05, R * 0.72);
    add(GORE_GEO.disc, GORE.nerve, R * 0.05, R * 0.04, R * 0.05, 0, R * 0.35, R * 0.72);
    for (let k = 0; k < 6; k++) add(GORE_GEO.rib, GORE.bone, R * 0.86, R * 0.86, R * 0.86, 0, R * (0.03 + k * 0.012), 0, Math.PI / 2, 0, -0.3 + k * 0.95);
    for (let k = 0; k < 9; k++) { const a = rnd(0, 6.28), d = rnd(0, 0.5); add(GORE_GEO.gut, GORE.gut, R * 0.12, R * 0.12, R * 0.12, Math.cos(a) * d * R, R * rnd(0.18, 0.38), Math.sin(a) * d * R - R * 0.15, rnd(0, 3), rnd(0, 3), rnd(0, 3)); }
    for (let k = 0; k < 3; k++) add(GORE_GEO.tube, GORE.gut, R * 0.065, R * rnd(0.7, 1.3), R * 0.065, R * rnd(-0.35, 0.35), R * 0.15, R * rnd(-0.45, 0.1), rnd(-0.5, 0.5), rnd(-0.5, 0.5));
    add(GORE_GEO.blob, GORE.liver, R * 0.26, R * 0.14, R * 0.2, -R * 0.32, R * 0.22, -R * 0.15);
  }
  beads(kind === 'torso' ? 9 : 5);
  return g;
}
function capOn(parent, pos, dir, R, kind, layer) {
  const cap = makeGoreCap(R, layer, kind);
  cap.position.copy(pos); cap.quaternion.setFromUnitVectors(Y, dir.clone().normalize());
  if (kind === 'torso') cap.scale.set(1.15, 1, 0.85);
  parent.add(cap);
  return cap;
}
const dirTo = v => v.clone().normalize();
function capFor(av, part, key, fi) { // wounds are only built the first time that part is cut
  const s = key ? av.side[key] : null, L = av.layer;
  switch (part) {
    case 'finger': return s.caps.f[fi] || (s.caps.f[fi] = capOn(s.hand, s.f01[fi].position, V3(0, 1, 0).applyQuaternion(s.f01[fi].quaternion), 0.012, 'finger', L));
    case 'hand': return s.caps.wrist || (s.caps.wrist = capOn(s.lo, s.hand.position, dirTo(s.hand.position), 0.052, 'limb', L));
    case 'lower': return s.caps.elbow || (s.caps.elbow = capOn(s.up, s.lo.position, dirTo(s.lo.position), 0.058, 'limb', L));
    case 'upper': return s.caps.shoulder || (s.caps.shoulder = capOn(av.by.Root, s.up.position, V3(s.out, -0.25, 0), 0.07, 'limb', L));
    case 'head': case 'headHalf': return av.caps.neck || (av.caps.neck = capOn(av.by.Root, av.by.Head.position, Y, 0.068, 'neck', L));
    case 'torso': return av.caps.torso || (av.caps.torso = capOn(av.by.Root, av.lb.position, V3(0, -1, 0), 0.2, 'torso', L));
  }
  return null;
}
function setCut(av, part, key, fi, on = true) {
  if (!av || !av.cut) return;
  const c = key ? av.cut[key] : av.cut;
  if (part === 'finger') { if (c.f[fi] === on) return; c.f[fi] = on; }
  else { if (!!c[part] === on) return; c[part] = on; }
  const cap = on ? capFor(av, part, key, fi) : (part === 'finger' ? av.side[key].caps.f[fi] : part === 'hand' ? av.side[key].caps.wrist : part === 'lower' ? av.side[key].caps.elbow : part === 'upper' ? av.side[key].caps.shoulder : part === 'torso' ? av.caps.torso : av.caps.neck);
  if (cap) cap.visible = on || (part.startsWith('head') && (av.cut.head || av.cut.headHalf));
}
function setSevered(av, key, on) { setCut(av, 'hand', key, 0, on); }
function capOf(av, part, key, fi) { return capFor(av, part, key, fi); }
function applyCutScales(av, arm) {
  for (const key of ['R', 'L']) {
    const s = av.side[key], c = av.cut[key];
    s.up.scale.setScalar(c.upper ? 1e-4 : arm);
    s.lo.scale.setScalar(c.lower ? 1e-4 : 1);
    s.hand.scale.setScalar(c.hand ? 1e-4 : 1 / arm);
    for (let i = 0; i < 3; i++) if (s.f01[i]) s.f01[i].scale.setScalar(c.f[i] ? 1e-4 : 1);
  }
  if (!av.headHidden) av.by.Head.scale.setScalar(av.cut.head || av.cut.headHalf ? 1e-4 : 1);
  if (av.lb) av.lb.scale.setScalar(av.cut.torso ? 1e-4 : 1);
}

// --- drops (instanced): blood, and the flask's glowing liquid ---
const gM = new T.Matrix4(), gQ = new T.Quaternion(), gS = V3(), gV = V3(), gV2 = V3(), gZero = new T.Matrix4().makeScale(0, 0, 0);
function makeDropPool(mat, n) {
  const mesh = new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), mat, n);
  mesh.frustumCulled = false;
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, gZero);
  scene.add(mesh);
  return { mesh, n, next: 0, any: false, list: Array.from({ length: n }, () => ({ alive: false, p: V3(), v: V3(), r: 0.005, age: 0 })) };
}
const BLOOD = makeDropPool(new T.MeshStandardMaterial(wet({ color: linCol('#b00000'), roughness: 0.06, metalness: 0.05, emissive: linCol('#300000') })), 600);
const LIQUID = makeDropPool(new T.MeshStandardMaterial({ color: linCol('#ff3030'), emissive: linCol('#ff1a1a'), emissiveIntensity: 0.9, roughness: 0.1 }), 160);
function spawnDrop(p, v, r, pool = BLOOD) {
  const d = pool.list[pool.next]; pool.next = (pool.next + 1) % pool.n;
  d.alive = true; d.p.copy(p); d.v.copy(v); d.r = r; d.age = 0;
}

// --- splatter decals: procedural textures, instanced ---
function splatTex(seed, kind) {
  let s = seed; const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d'), c = 128;
  x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineCap = 'round';
  const blob = (bx, by, r) => { x.beginPath(); x.arc(bx, by, Math.max(0.5, r), 0, Math.PI * 2); x.fill(); };
  if (kind === 'pool') {
    for (let k = 0; k < 44; k++) { const a = R() * 6.28, d = R() * 72; blob(c + Math.cos(a) * d, c + Math.sin(a) * d * 0.85, (14 + R() * 32) * (1 - d / 110)); }
    for (let k = 0; k < 12; k++) { const a = R() * 6.28, d = 80 + R() * 34; blob(c + Math.cos(a) * d, c + Math.sin(a) * d, 2 + R() * 7); }
  } else if (kind === 'drop' || kind === 'liquid') {
    blob(c, c, 34 + R() * 10);
    for (let k = 0; k < 14; k++) { const a = R() * 6.28, d = 40 + R() * 40; blob(c + Math.cos(a) * d, c + Math.sin(a) * d, 2 + R() * 6); }
    for (let k = 0; k < 9; k++) { const a = R() * 6.28; x.lineWidth = 3 + R() * 5; x.beginPath(); x.moveTo(c, c); x.lineTo(c + Math.cos(a) * (40 + R() * 16), c + Math.sin(a) * (40 + R() * 16)); x.stroke(); }
  } else {
    for (let k = 0; k < 16; k++) { const a = R() * 6.28, d = R() * 26; blob(c + Math.cos(a) * d, c + Math.sin(a) * d, 16 + R() * 22); }
    for (let k = 0; k < 16; k++) {
      const a = R() * 6.28, len = 50 + R() * 70, ex = c + Math.cos(a) * len, ey = c + Math.sin(a) * len;
      x.lineWidth = 3 + R() * 9; x.beginPath(); x.moveTo(c, c); x.lineTo(ex, ey); x.stroke(); blob(ex, ey, 2 + R() * 6);
    }
    for (let k = 0; k < 40; k++) { const a = R() * 6.28, d = 60 + R() * 62; blob(c + Math.cos(a) * d, c + Math.sin(a) * d, 1 + R() * 4); }
  }
  x.globalCompositeOperation = 'source-atop';
  const gr = x.createRadialGradient(c, c, 0, c, c, 128);
  gr.addColorStop(0, 'rgb(245,245,245)'); gr.addColorStop(0.7, 'rgb(255,255,255)'); gr.addColorStop(1, 'rgb(175,175,175)');
  x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding;
  return t;
}
// fresh blood is bright crimson; pools are darker and glossy
const SPLAT_KINDS = [['splat', 11, '#a00606'], ['splat', 23, '#a00606'], ['splat', 37, '#990404'], ['drop', 5, '#a80707'], ['drop', 9, '#a80707'], ['pool', 3, '#720000'], ['liquid', 13, '#ff3a3a']];
const SPLAT_N = 140;
const splatSets = SPLAT_KINDS.map(([kind, seed, col]) => {
  const mat = new T.MeshStandardMaterial(wet({ map: splatTex(seed * 7919, kind), color: linCol(col), roughness: 0.08, metalness: 0.05,
    emissive: kind === 'liquid' ? linCol('#ff2020') : linCol('#1a0000'), emissiveIntensity: kind === 'liquid' ? 0.8 : 1,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, alphaTest: 0.03 }));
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
function groundBelow(p, out) {
  out.copy(p);
  for (let k = 0; k < 30; k++) { sdScene(out, 0); if (SD.d <= 0.01) return SD.n; out.y -= Math.max(0.05, SD.d); }
  return null;
}

// --- bleeding ---
const emitters = [];
function inScene(o) { while (o.parent) { if (!o.visible) return false; o = o.parent; } return o === scene; }
function addBleed(obj, opt = {}) {
  if (!obj) return;
  emitters.push({ obj, t: 0, artery: !!opt.artery, strength: opt.strength || 1, life: opt.life || 1e9, nextDrip: rnd(0, 0.2), nextPulse: 0 });
  if (emitters.length > 60) emitters.shift();
}
const eP = V3(), eD = V3(), eQ = new T.Quaternion();
function bloodBurst(p, amount, up) {
  const n = Math.min(160, 12 + amount * 1.4);
  for (let k = 0; k < n; k++) spawnDrop(gV2.set(p.x + rnd(-0.08, 0.08), p.y + rnd(0.02, 0.15), p.z + rnd(-0.08, 0.08)),
    gV.set(rnd(-1, 1) * (1.2 + amount * 0.04), rnd(0.5, 1.6) * (up || 1) * (1 + amount * 0.03), rnd(-1, 1) * (1.2 + amount * 0.04)), rnd(0.003, 0.011));
  const n0 = groundBelow(p, gV2);
  if (n0 && gV2.distanceTo(p) < 2.5) splat('splat', gV2, n0, 0.25 + amount * 0.009, null);
}

// --- ripped-off pieces: static copies of the rig's own mesh with gore on the cut ---
const pieces = [];
const SPINE_SEG = 0.03;
function pieceMat(tm, color) {
  if (tm.vertexColors) return new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const m = new T.MeshStandardMaterial({ map: tm.map, color: tm.color.clone(), roughness: tm.roughness, metalness: tm.metalness });
  if (tm.emissive) { m.emissive = tm.emissive.clone(); m.emissiveIntensity = tm.emissiveIntensity; }
  if (/fur/i.test(tm.name)) { const c = new T.Color(color || '#888888'); c.convertSRGBToLinear(); m.color.copy(c).multiplyScalar(1.6); }
  return m;
}
const relM = new T.Matrix4();
function addPart(g, part, color, frame, bone) {
  if (!part) return;
  let pos = null, q = null, sc = null;
  if (bone && bone !== frame) { relM.copy(frame.matrixWorld).invert().multiply(bone.matrixWorld); pos = V3(); q = new T.Quaternion(); sc = V3(); relM.decompose(pos, q, sc); }
  part.parts.forEach(pt => {
    const m = new T.Mesh(pt.geo, pieceMat(addPart.tp.mats[pt.mat], color));
    if (pos) { m.position.copy(pos); m.quaternion.copy(q); m.scale.copy(sc); }
    g.add(m);
  });
}
function capLocal(g, frame, worldPos, worldDir, R, kind) { // a wound on a piece, given in world space
  const inv = new T.Matrix4().copy(frame.matrixWorld).invert(), p = worldPos.clone().applyMatrix4(inv);
  const fq = frame.getWorldQuaternion(new T.Quaternion()).invert(), d = worldDir.clone().applyQuaternion(fq).normalize();
  const cap = makeGoreCap(R, 0, kind); cap.position.copy(p); cap.quaternion.setFromUnitVectors(Y, d);
  if (kind === 'torso') cap.scale.set(1.15, 1, 0.85);
  g.add(cap);
  return cap;
}
const wpos = o => o.getWorldPosition(V3());
// builds a piece from the avatar's current pose (call before cutting). kind: finger | hand | lower | upper | head | headR | headL | torso
function buildPiece(av, kind, key, fi) {
  av.group.updateMatrixWorld(true);
  const s = key ? av.side[key] : null, c = key ? av.cut[key] : null, P = av.TP.pieces, col = av.color, g = new T.Group();
  addPart.tp = av.TP;
  let frame, part, caps = [];
  const fingersOn = (fr) => { for (let i = 0; i < 3; i++) if (!c.f[i]) addPart(g, P[key].finger[i], col, fr, s.f01[i]); };
  if (kind === 'finger') { frame = s.f01[fi]; part = P[key].finger[fi]; addPart(g, part, col, frame); caps.push(capLocal(g, frame, wpos(frame), wpos(s.hand).sub(wpos(frame)), 0.012, 'finger')); }
  else if (kind === 'hand') { frame = s.hand; part = P[key].hand; addPart(g, part, col, frame); fingersOn(frame); caps.push(capLocal(g, frame, wpos(frame), wpos(s.lo).sub(wpos(frame)), 0.052, 'limb')); }
  else if (kind === 'lower') {
    frame = s.lo; part = P[key].lower; addPart(g, part, col, frame);
    if (!c.hand) { addPart(g, P[key].hand, col, frame, s.hand); fingersOn(frame); } else caps.push(capLocal(g, frame, wpos(s.hand), wpos(s.hand).sub(wpos(frame)), 0.05, 'limb'));
    caps.push(capLocal(g, frame, wpos(frame), wpos(s.up).sub(wpos(frame)), 0.058, 'limb'));
  } else if (kind === 'upper') {
    frame = s.up; part = P[key].upper; addPart(g, part, col, frame);
    if (!c.lower) {
      addPart(g, P[key].lower, col, frame, s.lo);
      if (!c.hand) { addPart(g, P[key].hand, col, frame, s.hand); fingersOn(frame); } else caps.push(capLocal(g, frame, wpos(s.hand), wpos(s.hand).sub(wpos(s.lo)), 0.05, 'limb'));
    } else caps.push(capLocal(g, frame, wpos(s.lo), wpos(s.lo).sub(wpos(frame)), 0.056, 'limb'));
    caps.push(capLocal(g, frame, wpos(frame), wpos(av.by.Root).add(V3(0, 0.1, 0)).sub(wpos(frame)), 0.07, 'limb'));
  } else if (kind === 'head' || kind === 'headR' || kind === 'headL') {
    frame = av.by.Head; part = kind === 'headL' ? P.headL : P.headR;
    if (kind !== 'headL') addPart(g, P.headR, col, frame);
    if (kind !== 'headR') addPart(g, P.headL, col, frame);
    const hq = frame.getWorldQuaternion(new T.Quaternion()), hc = HEAD_C.clone().applyQuaternion(hq).add(wpos(frame));
    if (kind === 'head') caps.push(capLocal(g, frame, wpos(frame), V3(0, -1, 0).applyQuaternion(hq), 0.068, 'neck'));
    else caps.push(capLocal(g, frame, hc, V3(kind === 'headR' ? -1 : 1, 0, 0).applyQuaternion(hq), 0.125, 'brain'));
  } else if (kind === 'torso') {
    frame = av.lb; part = P.lowerTorso; addPart(g, part, col, frame);
    caps.push(capLocal(g, frame, wpos(frame), wpos(av.by.Root).sub(wpos(frame)), 0.2, 'torso'));
  }
  frame.updateWorldMatrix(true, false);
  const p = wpos(frame), q = frame.getWorldQuaternion(new T.Quaternion()), sc = av.scale;
  const center = part && part.center ? part.center.clone() : V3();
  if (kind === 'headR' || kind === 'headL') center.copy(HEAD_C).add(V3(kind === 'headR' ? 0.05 : -0.05, 0, 0));
  if (kind === 'head') center.copy(HEAD_C);
  const radius = ({ finger: 0.012, hand: 0.045, lower: 0.06, upper: 0.08, head: 0.14, headR: 0.1, headL: 0.1, torso: 0.2 }[kind] || 0.06) * sc;
  g.scale.setScalar(sc);
  return { g, p, q, center: center.multiplyScalar(sc), radius, caps, kind, spine: kind === 'head', sc };
}
function spawnPiece(b, vel) {
  const g = b.g; g.position.copy(b.p); g.quaternion.copy(b.q); scene.add(g);
  const o = { g, p: b.p.clone(), q: b.q.clone(), v: vel.clone(), w: V3(rnd(-6, 6), rnd(-6, 6), rnd(-6, 6)), t: 240, sleep: false, still: 0, c: b.center, r: b.radius, held: null, kind: b.kind, spine: null, sc: b.sc || 1 };
  b.caps.forEach(cap => addBleed(cap, { strength: b.kind === 'finger' ? 0.4 : 1.2, life: 90 }));
  if (b.spine) o.spine = makeSpine(o);
  pieces.push(o);
  if (pieces.length > 26) removePiece(pieces.find(x => !x.held) || pieces[0]);
  return o;
}
function removePiece(o) {
  if (!o) return;
  scene.remove(o.g);
  if (o.spine) o.spine.segs.forEach(m => scene.remove(m));
  for (const k in hands) if (hands[k].hold && hands[k].hold.piece === o) hands[k].hold = null;
  const i = pieces.indexOf(o); if (i >= 0) pieces.splice(i, 1);
}
// the spine dragged out with a ripped-off head: a dangling chain of vertebrae with the cord inside
const VERT_GEO = new T.CylinderGeometry(0.016, 0.017, 0.02, 10), DISC_GEO = new T.CylinderGeometry(0.0175, 0.0175, 0.006, 10), PROC_GEO = new T.BoxGeometry(0.008, 0.01, 0.024);
function makeSpine(o) {
  const n = 7, pts = [], prev = [], segs = [], sc = o.sc || 1;
  const a = V3(0, -0.005, 0.012).multiplyScalar(sc).applyQuaternion(o.q).add(o.p);
  for (let i = 0; i < n; i++) { const p = a.clone().add(V3(0, -i * SPINE_SEG * sc, 0)); pts.push(p); prev.push(p.clone()); }
  for (let i = 0; i < n - 1; i++) {
    const m = new T.Group();
    const v = new T.Mesh(VERT_GEO, GORE.bone); m.add(v);
    const d = new T.Mesh(DISC_GEO, i % 2 ? GORE.gut : GORE.cart); d.position.y = 0.013; m.add(d);
    const pr = new T.Mesh(PROC_GEO, GORE.bone); pr.position.set(0, 0, 0.02); m.add(pr);
    const cord = new T.Mesh(GORE_GEO.disc, GORE.nerve); cord.scale.set(0.006, SPINE_SEG, 0.006); cord.position.z = 0.008; m.add(cord);
    if (i % 2 === 0) { const b = new T.Mesh(GORE_GEO.blob, GORE.blood); b.scale.set(0.012, 0.006, 0.01); b.position.set(0.008, 0.005, -0.012); m.add(b); }
    m.scale.setScalar(sc); scene.add(m); segs.push(m);
  }
  const tipCap = makeGoreCap(0.02, 0, 'finger'); segs[segs.length - 1].add(tipCap); tipCap.position.y = -0.012; tipCap.rotation.x = Math.PI;
  addBleed(tipCap, { strength: 0.8, life: 60 });
  return { pts, prev, segs, anchor: V3(0, -0.005, 0.012).multiplyScalar(sc), sc };
}
function updateSpine(o, dt) {
  const s = o.spine, P = s.pts, O = s.prev;
  P[0].copy(s.anchor).applyQuaternion(o.q).add(o.p);
  for (let i = 1; i < P.length; i++) { gV.subVectors(P[i], O[i]).multiplyScalar(0.98); O[i].copy(P[i]); P[i].add(gV); P[i].y -= 9.8 * dt * dt; }
  for (let it = 0; it < 4; it++) for (let i = 1; i < P.length; i++) {
    gV.subVectors(P[i], P[i - 1]); const d = gV.length() || 1e-6;
    P[i].copy(P[i - 1]).addScaledVector(gV, SPINE_SEG * s.sc / d);
    sdScene(P[i], 0.014 * s.sc); if (SD.d < 0) P[i].addScaledVector(SD.n, -SD.d);
  }
  for (let i = 0; i < s.segs.length; i++) {
    const m = s.segs[i];
    m.position.addVectors(P[i], P[i + 1]).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(Y, gV.subVectors(P[i], P[i + 1]).normalize());
  }
}
const hC = V3(), hQ = new T.Quaternion(), hM = new T.Matrix4();
function updatePieces(dt) {
  for (let i = pieces.length - 1; i >= 0; i--) {
    const o = pieces[i];
    o.t -= dt;
    if (o.t <= 0 && !o.held) { removePiece(o); continue; }
    if (o.held) { // follows the hand that holds it
      const h = o.held;
      hM.compose(h.p, h.q, gS.set(1, 1, 1)).multiply(h.hold.off);
      hM.decompose(o.p, o.q, gS);
      o.v.copy(h.vel); o.sleep = false; o.still = 0;
    } else if (!o.sleep) {
      if (o.t < 3) o.p.y -= dt * 0.04;
      o.v.y -= 9.8 * dt;
      o.p.addScaledVector(o.v, dt);
      const wl = o.w.length();
      if (wl > 1e-4) o.q.premultiply(hQ.setFromAxisAngle(gV.copy(o.w).divideScalar(wl), wl * dt));
      hC.copy(o.c).applyQuaternion(o.q).add(o.p);
      sdScene(hC, o.r);
      if (SD.d < 0) {
        o.p.addScaledVector(SD.n, -SD.d);
        const vn = o.v.dot(SD.n);
        if (vn < 0) {
          o.v.addScaledVector(SD.n, -vn * 1.3);
          o.v.addScaledVector(gV.copy(o.v).sub(gV2.copy(SD.n).multiplyScalar(o.v.dot(SD.n))), -0.35);
          if (vn < -2) { playTap(SD.surf, hC, Math.min(0.6, -vn * 0.08)); splat('drop', gV2.copy(hC).addScaledVector(SD.n, -o.r), SD.n, 0.05 + o.r, null); }
        }
        o.w.multiplyScalar(0.8);
        if (o.v.lengthSq() < 0.01 && o.w.lengthSq() < 0.05) { o.still += dt; if (o.still > 0.6) o.sleep = true; } else o.still = 0;
      }
    }
    o.g.position.copy(o.p); o.g.quaternion.copy(o.q);
    if (o.spine) updateSpine(o, dt);
  }
}

// --- ragdoll: verlet particles. 0 bottom, 1 root, 2 chest, 3 head, 4 shoulderR, 5 elbowR, 6 wristR, 7 shoulderL, 8 elbowL, 9 wristL ---
const RD_R = [0.2, 0.19, 0.16, 0.14, 0.08, 0.06, 0.05, 0.08, 0.06, 0.05];
const TORSO_IDX = [0, 1, 2, 3, 4, 7], rvm = V3(), rdv = V3();
const RD_IM = [0.2, 0.2, 0.2, 0.25, 0.25, 1, 1.25, 0.25, 1, 1.25]; // inverse masses: the torso is far heavier than an arm
const HEAD_C = V3(0, 0.15, -0.03), HEAD_C_N = HEAD_C.clone().normalize();
function avatarParticles(av) {
  const root = av.by.Root; av.group.updateMatrixWorld(true);
  const rq = root.getWorldQuaternion(new T.Quaternion()), rp = root.getWorldPosition(V3());
  const hq = av.by.Head.getWorldQuaternion(new T.Quaternion());
  const wp = b => b.getWorldPosition(V3()), s = av.side, sc = av.scale;
  return [rp.clone().add(V3(0, -0.38 * sc, 0).applyQuaternion(rq)), rp.clone(), rp.clone().add(V3(0, 0.117 * sc, 0).applyQuaternion(rq)),
    wp(av.by.Head).add(HEAD_C.clone().multiplyScalar(sc).applyQuaternion(hq)), wp(s.R.up), wp(s.R.lo), wp(s.R.hand), wp(s.L.up), wp(s.L.lo), wp(s.L.hand)];
}
class Ragdoll {
  constructor(pts, vel, av, arm, bounce) {
    this.p = pts.map(v => v.clone());
    this.o = pts.map(v => v.clone().addScaledVector(vel, -1 / 144));
    this.e = bounce; this.sleep = false; this.still = 0; this.age = 0;
    this.dead = new Array(10).fill(false); this.pin = new Array(10).fill(null);
    this.peak = -1e9; this.onLand = null; this.surf = 'grass'; const sc = this.sc = av.scale || 1;
    this.c = [];
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) this.c.push([TORSO_IDX[i], TORSO_IDX[j], this.p[TORSO_IDX[i]].distanceTo(this.p[TORSO_IDX[j]])]);
    const sR = av.side.R, sL = av.side.L;
    this.c.push([4, 5, sR.lenU * arm * sc], [5, 6, sR.lenL * arm * sc], [7, 8, sL.lenU * arm * sc], [8, 9, sL.lenL * arm * sc]);
    this.min = [[2, 6, 0.2], [2, 9, 0.2], [0, 6, 0.24], [0, 9, 0.24], [3, 6, 0.17], [3, 9, 0.17], [1, 5, 0.15], [1, 8, 0.15]].map(([a, b, L]) => [a, b, L * sc]);
  }
  detach(i) { if (this.dead[i]) return; this.dead[i] = true; this.pin[i] = null; this.c = this.c.filter(([a, b]) => a !== i && b !== i); this.min = this.min.filter(([a, b]) => a !== i && b !== i); }
  wake() { this.sleep = false; this.still = 0; }
  kick(i, v) { this.o[i].addScaledVector(v, -1 / 144); this.wake(); }
  pinTo(i, pos, v) { if (this.dead[i]) return; this.pin[i] = this.pin[i] || { p: V3(), v: V3() }; this.pin[i].p.copy(pos); this.pin[i].v.copy(v); this.wake(); }
  unpin(i, v) { if (!this.pin[i]) return; this.pin[i] = null; this.o[i].copy(this.p[i]).addScaledVector(v, -1 / 144); this.peak = this.p[1].y; this.wake(); }
  held() { return this.pin.some(Boolean); }
  im(i) { return this.pin[i] ? 0 : RD_IM[i]; }
  solve(iters) {
    const P = this.p;
    for (let it = 0; it < iters; it++) {
      for (const [a, b, L] of this.c) {
        const wa = this.im(a), wb = this.im(b); if (wa + wb === 0) continue;
        gV.subVectors(P[b], P[a]); const d = gV.length() || 1e-6, k = (d - L) / d / (wa + wb);
        P[a].addScaledVector(gV, k * wa); P[b].addScaledVector(gV, -k * wb);
      }
      for (const [a, b, L] of this.min) {
        const wa = this.im(a), wb = this.im(b); if (wa + wb === 0) continue;
        gV.subVectors(P[b], P[a]); const d = gV.length() || 1e-6;
        if (d < L) { const k = (d - L) / d / (wa + wb); P[a].addScaledVector(gV, k * wa); P[b].addScaledVector(gV, -k * wb); }
      }
    }
  }
  step(dt) {
    if (this.sleep) return;
    this.age += dt;
    const n = 2, h = dt / n, P = this.p, O = this.o, D = this.dead;
    for (let s = 0; s < n; s++) {
      for (let i = 0; i < P.length; i++) {
        if (D[i]) continue;
        if (this.pin[i]) { O[i].copy(this.pin[i].p).addScaledVector(this.pin[i].v, -h); P[i].copy(this.pin[i].p); continue; }
        gV.subVectors(P[i], O[i]).multiplyScalar(0.996);
        O[i].copy(P[i]); P[i].add(gV); P[i].y -= 9.8 * h * h;
      }
      this.solve(8);
      let hitN = null, hitD = 0;
      for (let i = 0; i < P.length; i++) {
        if (D[i] || this.pin[i]) continue;
        sdScene(P[i], RD_R[i] * this.sc);
        if (SD.d >= 0) continue;
        if (TORSO_IDX.includes(i)) { if (SD.d < hitD) { hitD = SD.d; hitN = (hitN || V3()).copy(SD.n); this.surf = SD.surf; } continue; }
        gV.subVectors(P[i], O[i]);
        P[i].addScaledVector(SD.n, -SD.d);
        const vn = gV.dot(SD.n);
        if (vn < 0) {
          gV.addScaledVector(SD.n, -vn * (1 + this.e));
          const vn2 = gV.dot(SD.n); gV2.copy(gV).addScaledVector(SD.n, -vn2).multiplyScalar(0.8);
          gV.copy(SD.n).multiplyScalar(vn2).add(gV2);
        }
        O[i].subVectors(P[i], gV);
      }
      const free = TORSO_IDX.filter(i => !D[i] && !this.pin[i]);
      if (hitN && free.length) { // the torso is pushed out and bounces as one solid piece
        free.forEach(i => { P[i].addScaledVector(hitN, -hitD); O[i].addScaledVector(hitN, -hitD); });
        rvm.set(0, 0, 0); free.forEach(i => rvm.add(gV.subVectors(P[i], O[i]))); rvm.multiplyScalar(1 / free.length);
        const vn = rvm.dot(hitN);
        if (vn < 0) {
          rdv.copy(hitN).multiplyScalar(-vn * (1 + this.e));
          rdv.addScaledVector(gV.copy(rvm).addScaledVector(hitN, -vn), -0.25);
          free.forEach(i => O[i].sub(rdv));
          const speed = -vn / h;
          if (speed > 2.5) playTap(this.surf || 'grass', P[1], Math.min(0.8, speed * 0.07));
          if (this.onLand) this.onLand(this.peak - P[1].y, speed, P[1]);
        }
        this.peak = P[1].y;
      } else if (!this.held()) this.peak = Math.max(this.peak, P[1].y);
      else this.peak = P[1].y;
      this.solve(4);
    }
    let mx = 0; for (let i = 0; i < P.length; i++) if (!D[i]) mx = Math.max(mx, P[i].distanceToSquared(O[i]));
    if (mx < 0.0012 * 0.0012 && !this.held()) { this.still += dt; if (this.still > 1.2) this.sleep = true; } else this.still = 0;
  }
  flat() { const a = []; this.p.forEach(v => a.push(r3(v.x), r3(v.y), r3(v.z))); return a; }
}
function makeRagdollFor(av, vel, bounce) { // builds a ragdoll from the current pose, respecting missing parts
  const rd = new Ragdoll(avatarParticles(av), vel, av, 1, bounce);
  for (const [k, e, w] of [['R', 5, 6], ['L', 8, 9]]) { const c = av.cut[k]; if (c.upper) { rd.detach(e); rd.detach(w); } else if (c.lower) rd.detach(w); }
  if (av.cut.head || av.cut.headHalf) rd.detach(3);
  if (av.cut.torso) rd.detach(0);
  return rd;
}
const rX = V3(), rY = V3(), rZ = V3(), rB = new T.Matrix4(), rQ = new T.Quaternion(), rQi = new T.Quaternion(), rE = V3();
const LIMP = [0.3, 0.38, 0.45];
function poseFromParticles(av, P, arm, ex, dt, dead) {
  rX.subVectors(P[4], P[7]).normalize();
  rY.subVectors(P[2], dead && dead[0] ? P[1] : P[0]); rY.addScaledVector(rX, -rX.dot(rY)).normalize();
  rZ.crossVectors(rX, rY);
  rQ.setFromRotationMatrix(rB.makeBasis(rX, rY, rZ));
  const root = av.by.Root;
  root.position.copy(P[1]); root.quaternion.copy(rQ); root.scale.setScalar(av.scale);
  applyCutScales(av, arm);
  root.updateMatrixWorld(true);
  rQi.copy(rQ).invert();
  if (!(dead && dead[3])) {
    av.by.Head.getWorldPosition(gV);
    gV2.subVectors(P[3], gV).applyQuaternion(rQi).normalize();
    av.by.Head.quaternion.setFromUnitVectors(HEAD_C_N, gV2);
  }
  [['R', 5, 6], ['L', 8, 9]].forEach(([key, ie, ih]) => {
    if (dead && dead[ie]) return;
    const s = av.side[key];
    s.up.getWorldPosition(vS);
    tmpV.copy(s.restU).normalize().applyQuaternion(rQ);
    const Qu = qa.setFromUnitVectors(tmpV, tmpV2.subVectors(P[ie], vS).normalize()).multiply(rQ);
    s.up.quaternion.copy(rQi).multiply(Qu);
    if (dead && dead[ih]) return;
    rE.copy(s.restU).multiplyScalar(arm * av.scale).applyQuaternion(Qu).add(vS);
    tmpV.copy(s.restL).normalize().applyQuaternion(Qu);
    const Ql = tmpQ.setFromUnitVectors(tmpV, tmpV2.subVectors(P[ih], rE).normalize()).multiply(Qu);
    s.lo.quaternion.copy(qInv.copy(Qu).invert()).multiply(Ql);
    s.hand.quaternion.identity();
    for (const f of s.fingers) f.b.quaternion.copy(f.rest).multiply(tmpQ2.setFromAxisAngle(f.ax, f.max * LIMP[f.grp]));
  });
  poseFace(av, ex, dt);
}

// --- corpses: full ragdolls you can grab and throw; gone after 4 minutes ---
const corpses = [];
const DEAD_FACE = [0.35, -0.35, -0.35, 0.72, 0.8, -0.15, -0.15, 0, 0.35, 0.1, 0.1, 0, 0];
function spawnCorpse(color, pts, vel, sev, tp, scale) { // for players
  if (!TPL) return null;
  const av = makeAvatar(tp || TPL, color, 0); av.scale = scale || 1;
  scene.add(av.group);
  const rd = new Ragdoll(pts, vel, av, 1, 0.28);
  rd.kick(3, V3(rnd(-2, 2), rnd(0, 2), rnd(-2, 2)));
  for (const k of ['R', 'L']) if (sev && sev[k]) { setCut(av, 'hand', k); addBleed(capOf(av, 'hand', k), { strength: 0.8 }); }
  addBleed(av.nose, { strength: 0.35, life: 40 });
  poseFromParticles(av, rd.p, 1, DEAD_FACE, 0.016, rd.dead);
  return addCorpse(av, rd);
}
function addCorpse(av, rd) {
  rd.e = 0.28; rd.onLand = null;
  const c = { av, rd, t: 240, pool: false };
  corpses.push(c);
  if (corpses.length > 16) removeCorpse(corpses.find(x => !holdsOn(x)) || corpses[0]);
  return c;
}
function holdsOn(owner) { for (const k in hands) if (hands[k].hold && hands[k].hold.owner === owner) return true; return false; }
function removeCorpse(c) {
  if (!c) return;
  scene.remove(c.av.group);
  for (const k in hands) if (hands[k].hold && hands[k].hold.owner === c) hands[k].hold = null;
  const i = corpses.indexOf(c); if (i >= 0) corpses.splice(i, 1);
}
function updateCorpses(dt) {
  for (let i = corpses.length - 1; i >= 0; i--) {
    const c = corpses[i];
    c.t -= dt;
    if (c.t <= 0 && !holdsOn(c)) { removeCorpse(c); continue; }
    const near = camW.distanceTo(c.rd.p[1]) < 70;
    c.av.group.visible = near;
    if (!c.rd.sleep) { c.rd.step(dt); if (near) poseFromParticles(c.av, c.rd.p, 1, DEAD_FACE, dt, c.rd.dead); }
    if (!c.pool && (c.rd.sleep || c.rd.age > 3)) {
      c.pool = true;
      const n = groundBelow(c.rd.p[1], gV2);
      if (n) splat('pool', gV2, n, rnd(0.9, 1.3), null, 30);
    }
    if (c.t < 3) { c.av.group.position.y = -(3 - c.t) * 0.2; c.av.group.updateMatrixWorld(true); }
  }
}

// ---------- bots ----------
const BOT_NAMES = ['MANGO', 'PEBBLES', 'GRUMBLE', 'KONGLET', 'BRISKET', 'TUFTY', 'ZIPZAP', 'COCONUT', 'SILVERBACK', 'VINEY', 'BONKERS', 'MUDPIE', 'CHOMPS', 'NUGGET', 'PICKLE',
  'BUNGEE', 'WALNUT', 'SCRUFF', 'TOFFEE', 'BISCUIT', 'RUMBLE', 'GIZMO', 'POPCORN', 'SNOOT', 'BANJO', 'FIZZ', 'DOODLE', 'MOSSY', 'KIWI', 'CHUNK'];
const BOT_COLORS = ['#6b8a99', '#8a5a3c', '#3a3a3a', '#d8d0c4', '#7a4fa0', '#3f8f5a', '#b84a3a', '#d9a23a', '#4a6fa5', '#9a8a5a', '#6d6d6d', '#a05a7a'];
const ANGRY_FACE = [0.12, -0.55, -0.55, 0.35, 0.35, -0.9, -0.9, 0, -1, 0.3, 0.75, 0.15, 0];
const CALM_FACE = [0, 0.15, 0.15, 0.05, 0.05, 0, 0, 0, 0, 0, 0, 0, 0];
const bots = [];
const hDist = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
// fall tiers, a little under the round numbers so a drop from the '80 m' ledge onto a bump still counts as 80 m
const F20 = 19.5, F30 = 29, F50 = 48.5, F80 = 77.5;
function fallDamage(drop, speed) {
  const tier = drop >= F80 ? 100 : drop >= F50 ? 70 : drop >= F20 ? 30 : 0;
  return Math.max(tier, speed > 11 ? (speed - 11) * 5 : 0);
}
function handLossChance(drop) { return drop >= F80 ? 0.4 : drop >= F50 ? 0.2 : drop >= F30 ? 0.1 : 0; }
let botNameI = Math.floor(Math.random() * 30), botColI = 0;
function newBot(home) {
  return { name: BOT_NAMES[botNameI++ % BOT_NAMES.length], color: BOT_COLORS[botColI++ % BOT_COLORS.length], home, state: 'dead', respawnAt: 0,
    pos: V3(), vel: V3(), yaw: 0, wT: 0, target: V3(), hp: 100, angryUntil: 0, lastByMe: -1e9, rd: null, av: null, tag: null, gait: 0, air: 0, peak: 0,
    punch: { t: -1, k: 'R', cd: 0, hit: false }, blinkT: rnd(1, 4), blink: 0, hands: { R: { p: V3(), q: new T.Quaternion() }, L: { p: V3(), q: new T.Quaternion() } }, curl: { R: [0.4, 0.4, 0.4], L: [0.4, 0.4, 0.4] }, lift: { R: 0, L: 0 },
    scaredUntil: 0, jukeT: 0, jukeS: 1, cutCd: 0 };
}
function makeBots() {
  if (bots.length || !TPL) return;
  const add = home => bots.push(newBot(home));
  // 10 around the map
  for (let k = 0, tries = 0; k < 10 && tries < 400; tries++) {
    const a = Math.random() * Math.PI * 2, r = rnd(6, 24), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x - TOWER.x, z - TOWER.z) < 9 || Math.hypot(x, z - MIRROR_Z) < 4 || Math.hypot(x - ARENA.x, z - ARENA.z) < 10.5) continue;
    sdScene(tmpV.set(x, terrainH(x, z) + 0.6, z), 0.5); if (SD.d < 0) continue;
    add({ x, z, y: terrainH(x, z), r: 7, rect: null }); k++;
  }
  // 3 on every level of the tower
  LEDGES.forEach(L => {
    const rect = ledgeRect(L);
    for (let k = 0; k < 3; k++) add({ x: (rect.x0 + rect.x1) / 2 + rnd(-0.8, 0.8), z: (rect.z0 + rect.z1) / 2 + rnd(-0.8, 0.8), y: L.h, r: 0, rect });
  });
  // the boss: a giant that lives in the arena
  add({ x: ARENA.x, z: ARENA.z, y: 0.1, r: 4, rect: null });
  Object.assign(bots[bots.length - 1], { boss: true, sc: BOSS.sc, name: BOSS.name, color: BOSS.color, maxHp: BOSS.hp, slam: { t: -1, hit: false, next: 0 }, enraged: false, flinch: 0 });
  // the monsters of the Hollow
  for (const key of ['charcoal', 'angler', 'shredder']) {
    add({ x: HOL.x, z: HOL.z, y: 0, r: 40, rect: null, hollow: true });
    const M = MON[key]; Object.assign(bots[bots.length - 1], { mon: key, sc: M.sc, name: M.name, color: '#111111', maxHp: M.hp, atk: { t: -1, next: 0, hit: false }, hunt: 0, stun: 0, retreat: 0, lunge: 0, lungeCd: 0, lastHurt: -1e9 });
  }
  bots.forEach(spawnBot);
}
const BOSS = { name: 'BRUTUS', sc: 2.3, hp: 450, color: '#2b2626', respawn: 300 };
function makeBossBar(b) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding;
  const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  sp.scale.set(1.7, 0.425, 1);
  sp.userData.draw = () => {
    const x = cv.getContext('2d'), f = clamp(b.hp / b.maxHp, 0, 1); x.clearRect(0, 0, 512, 128);
    x.fillStyle = 'rgba(12,6,6,.8)'; x.fillRect(6, 6, 500, 116);
    x.fillStyle = b.enraged ? '#ff4a2a' : '#ffd8b0'; x.font = '900 40px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(b.name + (b.enraged ? ' · ENRAGED' : ' · BOSS'), 256, 40, 480);
    x.fillStyle = '#3a1210'; x.fillRect(24, 76, 464, 30);
    x.fillStyle = f > 0.4 ? '#d8261c' : '#ff6a1a'; x.fillRect(24, 76, 464 * f, 30);
    x.strokeStyle = '#000'; x.lineWidth = 3; x.strokeRect(24, 76, 464, 30);
    tex.needsUpdate = true;
  };
  return sp;
}
const shocks = [], SHOCK_GEO = new T.TorusGeometry(1, 0.045, 6, 48);
function shockwave(p) { // dust ring from the boss's ground slam
  const m = new T.Mesh(SHOCK_GEO, new T.MeshBasicMaterial({ color: 0xb59a72, transparent: true, opacity: 0.85, depthWrite: false }));
  m.rotation.x = Math.PI / 2; m.position.copy(p).y += 0.08; scene.add(m); shocks.push({ m, t: 0 });
}
function updateShocks(dt) {
  for (let i = shocks.length - 1; i >= 0; i--) {
    const s = shocks[i]; s.t += dt; const u = s.t / 0.55;
    if (u >= 1) { scene.remove(s.m); shocks.splice(i, 1); continue; }
    s.m.scale.set(0.4 + u * 4.6, 0.4 + u * 4.6, 1 + u * 2); s.m.material.opacity = 0.85 * (1 - u);
  }
}
function spawnBot(b) {
  if (b.mon) { setupMonster(b); return; }
  b.av = makeAvatar(TPL, b.color, 0); b.av.color = b.color;
  scene.add(b.av.group);
  if (b.boss) { // giant, glowing red eyes, health bar
    b.av.scale = b.sc;
    const hw = wpos(b.av.by.Head);
    b.eyeMat = b.eyeMat || new T.MeshBasicMaterial({ color: 0xff2a10 }); b.eyeMat.color.set(0xff2a10);
    for (const e of TPL.eyes) { const m = new T.Mesh(new T.SphereGeometry(Math.min(e.h.x, e.h.y) * 0.72, 12, 8), b.eyeMat); m.position.copy(e.c).sub(hw); m.position.z -= 0.004; b.av.by.Head.add(m); }
    b.hp = b.maxHp; b.enraged = false; b.slam.t = -1; b.slam.next = 0;
    if (!b.tag) { b.tag = makeBossBar(b); scene.add(b.tag); }
  }
  if (!b.tag) { b.tag = makeTag(); scene.add(b.tag); }
  b.tag.userData.draw(b.name, b.color); b.tag.visible = true; b.tagAngry = false;
  if (!b.boss) b.hp = 100;
  b.state = 'walk'; b.rd = null; b.angryUntil = 0; b.air = 0;
  b.pos.set(b.home.x, b.home.y + 0.05, b.home.z); b.vel.set(0, 0, 0); b.peak = b.pos.y;
  if (b.prey) { const sp = hollowSpot(CAMP_R + 9, camW, 15); b.pos.set(sp.x, hollowH(sp.x, sp.z) + 0.05, sp.z); b.peak = b.pos.y; }
  b.yaw = rnd(0, 6.28); b.target.copy(b.pos); b.wT = 0;
}
function angerBot(b, now) {
  b.angryUntil = now + 180; b.lastByMe = now;
  if (!b.tagAngry) { b.tagAngry = true; b.tag.userData.draw(b.name, '#e0302a'); }
}
function hurtBot(b, dmg, byMe, at, now, noAnger) {
  if (!b || b.state === 'dead') return;
  b.hp -= dmg;
  if (byMe) { b.lastByMe = now; if (!noAnger) angerBot(b, now); }
  if (b.boss) { if (!b.enraged && b.hp < b.maxHp * 0.4) b.enraged = true; b.tag.userData.draw(); }
  if (b.mon) { b.lastHurt = now; if (byMe) b.hunt = now + MON[b.mon].memory; if (dmg >= 8) b.stun = Math.max(b.stun, 0.35); }
  if (at && dmg >= 3) bloodBurst(at, dmg * 0.7);
  if (at && dmg >= 8) playTap('wound', at, Math.min(1, dmg / 30));
  if (b.hp <= 0) killBot(b, now);
}
function botToRagdoll(b, v) {
  if (b.state !== 'walk') return;
  b.rd = makeRagdollFor(b.av, v, 0.5);
  b.rd.peak = Math.max(b.peak, b.pos.y);
  b.rd.onLand = (drop, speed, at) => {
    const now = clock.elapsedTime, dmg = fallDamage(drop, speed);
    if (dmg <= 0) return;
    const credit = now - b.lastByMe < 15;
    if (Math.random() < handLossChance(drop)) { const k = ['R', 'L'].find(kk => !b.av.cut[kk].hand && !b.av.cut[kk].lower && !b.av.cut[kk].upper); if (k) ripOff(b, 'hand', k, 0, null, now, V3(rnd(-2, 2), rnd(2, 4), rnd(-2, 2))); }
    hurtBot(b, dmg, credit, at, now, true);
  };
  b.state = 'rag';
}
function killBot(b, now) {
  if (b.state === 'dead') return;
  if (b.state === 'walk') botToRagdoll(b, b.vel);
  const corpse = addCorpse(b.av, b.rd);
  for (const k in hands) if (hands[k].hold && hands[k].hold.owner === b) hands[k].hold.owner = corpse;
  if (b.mon) {
    if (now - b.lastByMe < 30) addTokens(5, '+5 Tokens  (' + b.name + ')');
    bloodBurst(b.rd.p[2], 160, 1.4); monsterDown(b);
    b.state = 'dead'; b.av = null; b.rd = null; b.tag.visible = false; b.respawnAt = now + 90;
    return;
  }
  if (b.boss) {
    if (now - b.lastByMe < 30) { addAmbers(10, 'BRUTUS DEFEATED!  +10 Ambers'); playTap('major', b.rd.p[3], 1); }
    bloodBurst(b.rd.p[2], 220, 1.6);
    if (b.eyeMat) b.eyeMat.color.set(0x2a0806);
    b.state = 'dead'; b.av = null; b.rd = null; b.tag.visible = false; b.respawnAt = now + BOSS.respawn;
    return;
  }
  if (now - b.lastByMe < 15) addTokens(3, '+3 Tokens  (' + b.name + ')');
  if (b.prey) { MM.kills++; const left = MM.prey.filter(o => o !== b && o.state !== 'dead').length; if (left) toast(left + ' monkey' + (left === 1 ? '' : 's') + ' left'); }
  b.state = 'dead'; b.av = null; b.rd = null; b.tag.visible = false; b.respawnAt = b.prey ? Infinity : now + 20;
}
const bHeadQ = new T.Quaternion(), bEuler = new T.Euler(0, 0, 0, 'YXZ'), bTmp = V3(), bTmp2 = V3();
function playerChest(out) { return out.copy(camW).addScaledVector(Y, -0.32); }
// ---------- monsters of the Hollow: Charcoal (stalker), Angler (lure ambush), Shredder (saw) ----------
const MON = {
  charcoal: { name: 'CHARCOAL', sc: 1.6, hp: 320, walk: 1.1, chase: 4.4, sense: 22, give: 34, memory: 6, reach: 1.45, atkT: 0.7, atkCd: 2.5 },
  angler: { name: 'ANGLER', sc: 1.55, hp: 280, walk: 0.8, chase: 3.0, sense: 9, give: 26, memory: 5, reach: 1.5, atkT: 0.5, atkCd: 2.2, lunge: 7.5 },
  shredder: { name: 'SHREDDER', sc: 1.6, hp: 360, walk: 1.0, chase: 3.5, sense: 18, give: 30, memory: 8, reach: 1.75, atkT: 0.6, atkCd: 1.6 }
};
const MTPL = {};
const anglerLight = new T.PointLight(0x30e8ff, 0, 7, 2); anglerLight.position.set(0, -500, 0); scene.add(anglerLight); // always in the scene so shaders don't recompile
const mTmp = V3(), mTmp2 = V3(), mQ = new T.Quaternion();
function hollowSpot(minFromCamp, awayFrom, minAway) {
  for (let i = 0; i < 40; i++) {
    const a = rnd(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 41, x = HOL.x + Math.cos(a) * r, z = HOL.z + Math.sin(a) * r;
    if (Math.hypot(x - CAMP.x, z - CAMP.z) < minFromCamp) continue;
    if (awayFrom && Math.hypot(x - awayFrom.x, z - awayFrom.z) < minAway) continue;
    sdScene(mTmp.set(x, hollowH(x, z) + 0.9, z), 0.6); if (SD.d < 0) continue;
    return { x, z };
  }
  return { x: HOL.x, z: HOL.z - 25 };
}
function setupMonster(b) { // called by spawnBot
  const tp = MTPL[b.mon]; if (!tp) { b.state = 'dead'; b.respawnAt = NOW_T + 2; return false; }
  b.av = makeAvatar(tp, '#111111', 0); b.av.color = '#1a1a1a'; b.av.scale = b.sc;
  scene.add(b.av.group);
  if (!b.tag) { b.tag = makeTag(); scene.add(b.tag); } b.tag.visible = false;
  const sp = hollowSpot(16, inHollow ? camW : null, 24);
  b.pos.set(sp.x, hollowH(sp.x, sp.z) + 0.05, sp.z); b.vel.set(0, 0, 0); b.peak = b.pos.y;
  b.hp = b.maxHp; b.state = 'walk'; b.rd = null; b.angryUntil = 0; b.air = 0; b.hunt = 0; b.stun = 0; b.retreat = 0; b.lunge = 0; b.lungeCd = 0;
  b.atk.t = -1; b.atk.next = 0; b.yaw = rnd(0, 6.28); b.target.copy(b.pos); b.wT = 0; b.sawA = 0;
  b.saw = b.av.extras.find(e => /saw/i.test(e.name)) || null;
  b.sawKey = b.saw ? (['R', 'L'].find(k => b.av.side[k].hand === b.saw.node.parent) || 'L') : null;   // which arm carries the saw
  if (b.mon === 'angler' && tp.lure) { b.av.by.Head.add(anglerLight); anglerLight.position.copy(tp.lure); anglerLight.intensity = 1.2; }
  return true;
}
function monsterDown(b) { // dead or gone: tidy lights and sounds
  if (b.mon === 'angler') { scene.attach(anglerLight); anglerLight.position.set(0, -500, 0); anglerLight.intensity = 0; }
  if (b.buzz && !b.buzz.dead) try { b.buzz.g.gain.setTargetAtTime(0, actx.currentTime, 0.1); } catch (e) {}
}
function sawSound(b, level, at) { // synthesized saw whine, only for the Shredder
  try {
    if (!b.buzz) {
      const o = actx.createOscillator(), o2 = actx.createOscillator(), f = actx.createBiquadFilter(), g = actx.createGain(), p = actx.createPanner();
      o.type = 'sawtooth'; o2.type = 'square'; f.type = 'bandpass'; f.Q.value = 0.9; g.gain.value = 0;
      p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 1.5; p.rolloffFactor = 1.4;
      o.connect(f); o2.connect(f); f.connect(g); g.connect(p); p.connect(sfxGain); o.start(); o2.start();
      b.buzz = { o, o2, f, g, p };
    }
    const z = b.buzz, t = actx.currentTime; if (z.dead) return;
    z.o.frequency.setTargetAtTime(55 + level * 95, t, 0.12); z.o2.frequency.setTargetAtTime(111 + level * 187, t, 0.12); z.f.frequency.setTargetAtTime(450 + level * 1500, t, 0.12);
    z.g.gain.setTargetAtTime(level * 0.15, t, 0.15);
    if (z.p.positionX) { z.p.positionX.value = at.x; z.p.positionY.value = at.y; z.p.positionZ.value = at.z; } else z.p.setPosition(at.x, at.y, at.z);
  } catch (e) { b.buzz = { dead: true }; }
}
function monsterHits(b, M, now) { // the attack lands
  const away = V3(camW.x - b.pos.x, 0, camW.z - b.pos.z); if (away.lengthSq() < 1e-4) away.set(0, 0, 1); away.normalize();
  const alive = ['R', 'L'].filter(k => !life.sev[k]);
  if (b.mon === 'charcoal') { // grabs you and tears you apart
    if (alive.length) severLocal(alive[Math.floor(Math.random() * alive.length)]);
    bloodBurst(camW.clone().addScaledVector(Y, -0.2), 140, 1.2);
    toast('CHARCOAL got you');
    hurtPlayer(999, away.multiplyScalar(2).add(V3(0, 1.5, 0)), null, camW.clone());
  } else if (b.mon === 'shredder') { // saw swipe: deep cuts, may take a hand
    if (alive.length && Math.random() < 0.45) severLocal(alive[Math.floor(Math.random() * alive.length)]);
    hurtPlayer(32, away.multiplyScalar(4).add(V3(0, 2, 0)), null, camW.clone());
  } else { // bite, then it backs off into the dark
    hurtPlayer(42, away.multiplyScalar(5).add(V3(0, 3, 0)), null, camW.clone());
    b.retreat = now + 2.4;
  }
}
// ---------- BE THE MONSTER: you become Charcoal / Angler / Shredder and hunt monkey bots in the Hollow ----------
const MONSTERS = {
  charcoal: { name: 'Charcoal', price: 0, color: '#d8d8d8', lines: ['Pitch black and silent. Monkeys notice you', 'much later (stealth) and you jump further.'] },
  angler: { name: 'Angler', price: 20, color: '#4ae0ff', lines: ['Press A for SONAR: see where everyone is,', 'through walls and fog, for 6 s (14 s cooldown).'] },
  shredder: { name: 'Shredder', price: 40, color: '#ff7a3a', lines: ['Saw arm: hold the right trigger to spin it up,', 'then touch monkeys to slice off limbs and heads.'] }
};
const MM_KEYS = ['charcoal', 'angler', 'shredder'], MM_SCALE = 1.45, PREY_N = 10, MM_DUR = 180;
const MM = { on: false, key: 'charcoal', t: 0, prey: [], kills: 0, endAt: 0, revealUntil: 0, revealCd: 0, rev: 0, sawA: 0, buzz: null, markers: [] };
const ownsMonster = k => k === 'charcoal' || !!(E.mons && E.mons[k]);
function buyMonster(k) {
  const M = MONSTERS[k]; if (!M) return;
  if (ownsMonster(k)) { E.monSel = k; saveEco(); toast(M.name + ' selected'); return; }
  if (E.amb < M.price) { toast('You need ◆ ' + M.price + ' Ambers for ' + M.name); return; }
  E.amb -= M.price; E.mons[k] = true; E.monSel = k; saveEco(); toast('Unlocked ' + M.name + '!');
}
function setPlayerBody(tp, scale) { // swap your own arms + mirror body (monster or monkey)
  scene.remove(me.fp.group, me.mir.group);
  me.fp = makeAvatar(tp, S.color, 5, true); me.fp.by.Head.scale.setScalar(0.001); me.fp.headHidden = true; me.fp.scale = scale;
  me.mir = makeAvatar(tp, S.color, 3); me.mir.scale = scale;
  scene.add(me.fp.group, me.mir.group);
}
function startMonsterMode() {
  if (MM.on) return;
  const key = E.monSel && ownsMonster(E.monSel) ? E.monSel : 'charcoal', tp = MTPL[key];
  if (!tp) { toast('The monsters are still loading, try again in a moment'); return; }
  if (uiOpen) toggleSettings();
  releaseAll();
  MM.on = true; MM.key = key; MM.t = 0; MM.kills = 0; MM.endAt = 0; MM.revealUntil = 0; MM.revealCd = 0; MM.rev = 0;
  life.hp = 100; life.state = 'alive'; life.rd = null; life.hurt = 0; life.strengthUntil = 0;
  for (const k of ['R', 'L']) life.sev[k] = false;
  setPlayerBody(tp, MM_SCALE);
  for (const b of bots) if (b.mon) { // the Hollow's own monsters step aside while you hunt
    if (b.av) { scene.remove(b.av.group); monsterDown(b); }
    b.av = null; b.rd = null; b.state = 'dead'; b.respawnAt = Infinity; if (b.tag) b.tag.visible = false;
  }
  for (let i = 0; i < PREY_N; i++) { const b = newBot({ x: HOL.x, z: HOL.z, y: 0, r: 40, rect: null, hollow: true }); b.prey = true; bots.push(b); MM.prey.push(b); spawnBot(b); }
  life.home = 'hollow'; respawn(); life.peak = rig.position.y; wasAnchored = false;
  rig.updateMatrixWorld(true); camera.getWorldPosition(camW); setEnv(true);
  if (key === 'angler') { camera.add(anglerLight); anglerLight.position.set(0, 0.35, -0.3); anglerLight.intensity = 1.3; }
  drawWrist(); uiDirty = true;
  toast('YOU ARE ' + MONSTERS[key].name.toUpperCase() + ': rip all ' + PREY_N + ' monkeys apart in 3:00');
}
function endMonsterMode(msg) {
  if (!MM.on) return;
  releaseAll();
  MM.on = false;
  for (const b of MM.prey) { if (b.av && b.state !== 'dead') scene.remove(b.av.group); if (b.tag) scene.remove(b.tag); const i = bots.indexOf(b); if (i >= 0) bots.splice(i, 1); }
  MM.prey.length = 0;
  for (const b of bots) if (b.mon) b.respawnAt = NOW_T + 3;
  MM.markers.forEach(m => { m.visible = false; });
  if (anglerLight.parent === camera) { scene.attach(anglerLight); anglerLight.position.set(0, -500, 0); anglerLight.intensity = 0; }
  if (MM.buzz && !MM.buzz.dead) try { MM.buzz.g.gain.setTargetAtTime(0, actx.currentTime, 0.1); } catch (e) {}
  setPlayerBody(TPL, 1);
  life.home = 'main'; respawnAlive();
  drawWrist(); uiDirty = true;
  toast(msg || 'Back to the playground');
}
function markerSprite() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(220,255,255,1)'); g.addColorStop(0.35, 'rgba(60,230,255,0.9)'); g.addColorStop(1, 'rgba(0,120,200,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); x.strokeStyle = 'rgba(160,250,255,0.9)'; x.lineWidth = 3; x.beginPath(); x.arc(32, 32, 20, 0, 7); x.stroke();
  const tex = new T.CanvasTexture(cv); tex.encoding = T.sRGBEncoding;
  const s = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  s.renderOrder = 990; s.layers.set(5); s.visible = false; scene.add(s); return s;
}
const mmV = V3(), mmV2 = V3();
function updateMonsterMode(dt, now) {
  if (!MM.on) return;
  MM.t += dt;
  const alive = MM.prey.filter(b => b.state !== 'dead').length;
  if (!MM.endAt && alive === 0) { MM.endAt = now + 5; toast('ALL ' + PREY_N + ' MONKEYS RIPPED APART! You win'); }
  else if (!MM.endAt && MM.t >= MM_DUR) { MM.endAt = now + 5; toast("TIME'S UP: " + alive + ' monkey' + (alive === 1 ? '' : 's') + ' escaped'); }
  if (MM.endAt && now > MM.endAt) { endMonsterMode(); return; }
  // Angler: sonar
  const want = [];
  if (MM.key === 'angler') {
    if (pressed(hands.R, 4) && now > MM.revealCd && life.state === 'alive') { MM.revealUntil = now + 6; MM.revealCd = now + 14; haptic(hands.R, 0.7, 150); haptic(hands.L, 0.7, 150); toast('SONAR: everyone revealed'); }
    if (now < MM.revealUntil) {
      for (const b of bots) if (b.state !== 'dead' && b.av && inHollowAt(b.state === 'rag' ? b.rd.p[1].z : b.pos.z)) want.push(b.state === 'rag' ? b.rd.p[3] : mmV.copy(b.pos).add(V3(0, 1.25 * (b.sc || 1), 0)).clone());
      for (const [, r] of remotes) if (r.av.group.visible && r.cur.init && inHollowAt(r.cur.h.z)) want.push(r.cur.h.clone().add(V3(0, 0.35, 0)));
    }
    anglerLight.intensity = 1.2 + Math.sin(now * 2.3) * 0.2;
  }
  while (MM.markers.length < want.length) MM.markers.push(markerSprite());
  MM.markers.forEach((m, i) => {
    if (i >= want.length) { m.visible = false; return; }
    const d = want[i].distanceTo(camW), k = 0.18 + d * 0.035, fade = Math.min(1, (MM.revealUntil - now) / 1.2);
    m.position.copy(want[i]); m.scale.set(k, k, 1); m.material.opacity = 0.35 + 0.65 * fade * (0.75 + 0.25 * Math.sin(now * 9)); m.visible = true;
  });
  // Shredder: the saw on your right hand
  if (MM.key === 'shredder') {
    const trig = hands.R.src && hands.R.src.gamepad ? (hands.R.src.gamepad.buttons[0] ? hands.R.src.gamepad.buttons[0].value || (hands.R.src.gamepad.buttons[0].pressed ? 1 : 0) : 0) : 0;
    MM.rev += (trig - MM.rev) * Math.min(1, dt * (trig > MM.rev ? 3 : 1.5));
    MM.sawA = (MM.sawA + MM.rev * 70 * dt) % (Math.PI * 2);
    let sawW = null;
    for (const av of [me.fp, me.mir]) for (const e of av.extras) if (/saw/i.test(e.name)) {
      e.node.quaternion.copy(e.rest).multiply(tmpQ2.setFromAxisAngle(e.axis, MM.sawA));
      if (av === me.fp) { av.group.updateMatrixWorld(true); sawW = e.node.localToWorld(mmV2.copy(e.center)); }
    }
    if (sawW) {
      sawSound(MM, life.state === 'alive' ? 0.15 + MM.rev * 0.85 : 0, sawW);
      if (MM.rev > 0.5 && life.state === 'alive') sawCut(sawW, now);
    }
  }
}
function sawCut(p, now) { // a spinning saw slices whatever it touches
  const R = 0.12 * MM_SCALE * 0.6;
  for (const b of bots) {
    if (b.state === 'dead' || !b.av || b.boss || b.mon || (b.cutCd || 0) > now) continue;
    if (p.distanceTo(b.state === 'rag' ? b.rd.p[1] : b.pos) > 3) continue;
    let best = null, bd = 1e9;
    for (const gp of grabPoints(b.av, b.rd)) { const d = p.distanceTo(gp.pos) - gp.r - R; if (d < 0 && d < bd) { bd = d; best = gp; } }
    if (!best) continue;
    b.cutCd = now + 0.28;
    const kick = V3().subVectors(best.pos, p).setY(0.5).normalize().multiplyScalar(2.5);
    if (b.state === 'walk') botToRagdoll(b, kick);
    angerBot(b, now);
    if (best.part === 'chest') { hurtBot(b, 40, true, best.pos, now); bloodBurst(best.pos, 50, 1.3); playTap('wound', best.pos, 1); }
    else ripOff(b, best.part === 'belly' ? 'torso' : best.part, best.key, best.fi, null, now, kick);
    haptic(hands.R, 1, 90);
    MM.rev *= 0.8;   // the blade bogs down for a moment
    return;
  }
}
function drawMonsterTab(x, hv) {
  x.textAlign = 'left';
  x.fillStyle = '#ff5a4a'; x.font = '900 46px system-ui'; x.fillText('BE THE MONSTER', 60, 248);
  x.fillStyle = '#c9d6cf'; x.font = '25px system-ui'; x.fillText('Hunt ' + PREY_N + ' monkey bots in the Hollow. You have Strength the whole time.', 60, 290);
  MM_KEYS.forEach((k, i) => {
    const M = MONSTERS[k], y = 320 + i * 196, own = ownsMonster(k), sel = (E.monSel || 'charcoal') === k;
    rr(x, 60, y, 904, 180, 22); x.fillStyle = sel ? '#2a1a14' : '#161c1a'; x.fill(); x.lineWidth = 3; x.strokeStyle = sel ? M.color : '#2d3f37'; x.stroke();
    x.fillStyle = M.color; x.font = 'bold 42px system-ui'; x.fillText(M.name, 90, y + 50);
    x.fillStyle = '#dfe8e3'; x.font = '24px system-ui'; M.lines.forEach((t, j) => x.fillText(t, 90, y + 96 + j * 32));
    const label = sel && own ? 'SELECTED' : own ? 'SELECT' : 'BUY ◆ ' + M.price;
    rr(x, 700, y + 24, 240, 70, 18); x.fillStyle = sel && own ? '#3a5a3a' : hv('mon:' + k) ? (own ? '#3d6b55' : '#8a5a1a') : (own ? '#22412f' : '#6a4410'); x.fill();
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = 'bold 30px system-ui'; x.fillText(label, 820, y + 60); x.textAlign = 'left';
  });
  const on = MM.on;
  rr(x, 60, 920, 904, 110, 26); x.fillStyle = hv(on ? 'mmStop' : 'mmStart') ? (on ? '#6a2a24' : '#8a2a22') : (on ? '#4a1f1a' : '#6a1f19'); x.fill();
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = 'bold 40px system-ui';
  x.fillText(on ? 'STOP (back to the playground)' : 'START as ' + MONSTERS[ownsMonster(E.monSel) ? E.monSel : 'charcoal'].name, 512, 975); x.textAlign = 'left';
  x.fillStyle = '#8fa89d'; x.font = '24px system-ui';
  x.fillText('◆ ' + E.amb + ' Ambers.  Kills give 3 Tokens each.  Monkeys flee and juke you.', 60, 1072);
  x.fillText('Or walk into the red BE THE MONSTER portal at spawn.', 60, 1108);
}
function monHit(px, py) {
  for (let i = 0; i < 3; i++) { const y = 320 + i * 196; if (py > y && py < y + 180 && px > 60 && px < 964) return { id: 'mon:' + MM_KEYS[i] }; }
  if (py > 920 && py < 1030 && px > 60 && px < 964) return { id: MM.on ? 'mmStop' : 'mmStart' };
  return null;
}

function updateMonster(b, dt, now, near, playerOk) {
  const M = MON[b.mon], sc = b.sc;
  b.tag.visible = false;
  const pl = playerOk && inHollow;
  const dCam = hDist(b.pos, camW), safe = hDist(camW, CAMP) < CAMP_R + 0.3;
  if (now - b.lastHurt > 10 && b.hp < b.maxHp) b.hp = Math.min(b.maxHp, b.hp + 6 * dt);
  if (pl && !safe && (dCam < M.sense || (now < b.angryUntil && dCam < M.give))) b.hunt = now + M.memory;
  const hunting = pl && !safe && now < b.hunt && dCam < M.give;
  b.stun = Math.max(0, b.stun - dt);
  const attacking = b.atk.t >= 0;
  let speed = M.walk, stop = 0.4, watch = false;
  const wander = () => { const p = hollowSpot(CAMP_R + 5); b.target.set(p.x, b.pos.y, p.z); };
  if (b.stun > 0 || attacking) b.target.copy(b.pos);
  else if (now < b.retreat) { b.target.set(b.pos.x - (camW.x - b.pos.x) * 3, b.pos.y, b.pos.z - (camW.z - b.pos.z) * 3); speed = M.chase * 0.8; }
  else if (hunting) {
    b.target.set(camW.x, b.pos.y, camW.z); speed = M.chase; stop = M.reach * 0.6;
    if (b.mon === 'angler' && dCam < 7 && now > b.lungeCd) { b.lunge = now + 0.75; b.lungeCd = now + 6; }
    if (now < b.lunge) speed = M.lunge;
  } else if (pl && safe && dCam < 18) { // waits right outside the firelight, watching you
    mTmp.set(b.pos.x - CAMP.x, 0, b.pos.z - CAMP.z); if (mTmp.lengthSq() < 1e-3) mTmp.set(0, 0, -1); mTmp.normalize();
    b.target.set(CAMP.x + mTmp.x * (CAMP_R + 2.2), b.pos.y, CAMP.z + mTmp.z * (CAMP_R + 2.2)); speed = M.walk * 1.4; watch = true;
  } else if (now > b.wT) { b.wT = now + (b.mon === 'angler' ? rnd(14, 26) : rnd(5, 11)); wander(); }
  bTmp.subVectors(b.target, b.pos); bTmp.y = 0;
  const dist = bTmp.length();
  if (dist > stop) bTmp.multiplyScalar(speed / dist); else bTmp.set(0, 0, 0);
  const k = Math.min(1, dt * (now < b.lunge ? 10 : 4));
  b.vel.x += (bTmp.x - b.vel.x) * k; b.vel.z += (bTmp.z - b.vel.z) * k;
  b.vel.y -= 9.8 * dt;
  b.pos.addScaledVector(b.vel, dt);
  let grounded = false;
  for (let it = 0; it < 2; it++) {
    sdScene(bTmp2.copy(b.pos).add(V3(0, 0.14 * sc, 0)), 0.14 * sc);
    if (SD.d < 0) { b.pos.addScaledVector(SD.n, -SD.d); const vn = b.vel.dot(SD.n); if (vn < 0) b.vel.addScaledVector(SD.n, -vn); if (SD.n.y > 0.5) grounded = true; }
    sdScene(bTmp2.copy(b.pos).add(V3(0, 0.6 * sc, 0)), 0.22 * sc);
    if (SD.d < 0) { b.pos.addScaledVector(SD.n, -SD.d); const vn = b.vel.dot(SD.n); if (vn < 0) b.vel.addScaledVector(SD.n, -vn); }
  }
  { const dc = hDist(b.pos, CAMP); if (dc < CAMP_R + 1) { const f = (CAMP_R + 1) / Math.max(dc, 0.01); b.pos.x = CAMP.x + (b.pos.x - CAMP.x) * f; b.pos.z = CAMP.z + (b.pos.z - CAMP.z) * f; } } // the firelight keeps them out
  if (grounded) { b.air = 0; b.peak = b.pos.y; } else b.air += dt;
  if (b.pos.y < -20 || !inHollowAt(b.pos.z)) { b.hp = 0; killBot(b, now); return; }
  if (b.air > 0.45) { botToRagdoll(b, b.vel); return; }
  const hv = Math.hypot(b.vel.x, b.vel.z);
  if (hunting || watch || attacking) { const ty = Math.atan2(-(camW.x - b.pos.x), -(camW.z - b.pos.z)); let d = ty - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); b.yaw += d * Math.min(1, dt * 7); }
  else if (hv > 0.2) { const ty = Math.atan2(-b.vel.x, -b.vel.z); let d = ty - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); b.yaw += d * Math.min(1, dt * 4); }
  // attack
  if (hunting && !attacking && b.stun <= 0 && now > b.atk.next && dCam < M.reach && camW.y < b.pos.y + 2.6 * sc) { b.atk.t = 0; b.atk.hit = false; }
  const u = b.atk.t >= 0 ? b.atk.t / M.atkT : -1, e = u >= 0 ? Math.sin(Math.min(1, u) * Math.PI) : 0;
  if (u >= 0) {
    if (!b.atk.hit && u > 0.5) { b.atk.hit = true; if (playerOk && !safe && hDist(b.pos, camW) < M.reach + 0.4) monsterHits(b, M, now); }
    b.atk.t += dt; if (b.atk.t > M.atkT) { b.atk.t = -1; b.atk.next = now + M.atkCd; }
  }
  // pose
  const qy = mQ.setFromAxisAngle(Y, b.yaw), fwd = mTmp2.set(0, 0, -1).applyQuaternion(qy);
  const headP = bTmp2.copy(b.pos).add(V3(0, (0.93 + Math.sin(b.gait * 2) * 0.02 * Math.min(1, hv)) * sc, 0));
  if (b.mon === 'angler' && u >= 0) headP.addScaledVector(fwd, 0.4 * sc * e);   // the bite: whole head lunges
  if (b.mon === 'charcoal' && hunting) headP.y -= 0.12 * sc;                     // hunched, head low when it hunts
  const pitch = hunting || watch ? clamp(Math.atan2(camW.y - headP.y, Math.max(0.3, Math.hypot(camW.x - headP.x, camW.z - headP.z))) * 0.8, -0.7, 0.5) : (b.mon === 'angler' ? 0.25 : 0);
  bHeadQ.setFromEuler(bEuler.set(pitch, b.yaw, b.mon === 'charcoal' && watch ? 0.25 : 0));
  b.gait += hv / sc * dt * 4.2;
  const close = hunting ? smooth(6, 2, dCam) : 0;
  for (const key of ['R', 'L']) {
    const sg = key === 'R' ? 1 : -1, ph = b.gait + (key === 'R' ? 0 : Math.PI), amp = Math.min(1, hv / sc);
    const lift = Math.max(0, Math.sin(ph)) * 0.18 * amp;
    const hp = b.hands[key].p.set(sg * 0.34 * sc, (0.06 + lift) * sc, (-0.1 - Math.cos(ph) * 0.26 * amp) * sc).applyQuaternion(qy).add(b.pos);
    if (near && hv > 0.8 && b.lift[key] > 0.02 && lift <= 0.02 && dCam < 22) playTap('grass', hp, b.mon === 'charcoal' ? 0.12 : 0.3);
    b.lift[key] = lift;
    b.hands[key].q.copy(qy).multiply(tmpQ.setFromEuler(bEuler.set(-0.9, 0, 0)));
    const sawArm = b.sawKey === key;
    let curl = sawArm ? 0.9 : 0.45;
    if (close > 0 && !sawArm) { hp.lerp(mTmp.copy(camW).addScaledVector(fwd, -0.3).add(V3(sg * 0.35, -0.25, 0).applyQuaternion(qy)), close * 0.45); curl = 0.15; } // claws reach for you
    if (u >= 0) {
      if (b.mon === 'charcoal') { hp.lerp(mTmp.copy(camW).add(V3(sg * 0.18, -0.15, 0).applyQuaternion(qy)), e); curl = u > 0.5 ? 1 : 0.1; }
      else if (sawArm) { const sw = clamp(u * 1.3, 0, 1), sx = key === 'R' ? 1 : -1; hp.copy(b.pos).add(V3(sx * (0.9 - 1.8 * sw) * sc * 0.5, (1.25 - sw * 0.5) * sc, -0.7 * sc).applyQuaternion(qy)); }
    }
    b.curl[key][0] = b.curl[key][1] = b.curl[key][2] = curl;
  }
  if (near) {
    const f = ANGRY_FACE.slice(); const bl = b.blink > 0.5 ? 1 : b.blink * 2;
    f[3] += (1 - f[3]) * bl; f[4] += (1 - f[4]) * bl;
    f[0] = u >= 0 ? 0.2 + 0.8 * e : hunting ? 0.45 : watch ? 0.2 : 0.05;
    poseAvatar(b.av, headP, bHeadQ, b.hands, b.curl, f, 1, dt);
  }
  if (b.saw) { const spin = hunting || u >= 0 ? 46 : 9; b.sawA = (b.sawA + spin * dt) % (Math.PI * 2); b.saw.node.quaternion.copy(b.saw.rest).multiply(tmpQ2.setFromAxisAngle(b.saw.axis, b.sawA)); if (near) sawSound(b, hunting || u >= 0 ? 1 : 0.25, b.hands[b.sawKey || 'R'].p); else sawSound(b, 0, b.pos); }
  if (b.mon === 'angler') anglerLight.intensity = 1.1 + Math.sin(now * 2.3) * 0.25 + Math.sin(now * 11) * 0.08;
  b.tag.position.copy(headP);
}

function updateBots(dt, now) {
  const playerOk = life.state === 'alive';
  updateShocks(dt);
  for (const b of bots) {
    if (b.state === 'dead') { if (now >= b.respawnAt && TPL) spawnBot(b); continue; }
    const sc = b.sc || 1;
    const near = camW.distanceTo(b.state === 'rag' ? b.rd.p[1] : b.pos) < (b.boss ? 110 : 70);
    b.av.group.visible = near; b.tag.visible = near;
    const angry = now < b.angryUntil;
    if (!angry && b.tagAngry) { b.tagAngry = false; b.tag.userData.draw(b.name, b.color); }
    b.blinkT -= dt; if (b.blinkT < 0) { b.blink = 1; b.blinkT = rnd(2.5, 6); } b.blink = Math.max(0, b.blink - dt * 7);
    if (b.state === 'rag') {
      b.rd.step(dt);
      if (b.state !== 'rag') continue; // died from the landing
      if (near) poseFromParticles(b.av, b.rd.p, 1, angry ? ANGRY_FACE : PAIN_FACE, dt, b.rd.dead);
      b.tag.position.copy(b.rd.p[b.rd.dead[3] ? 2 : 3]).y += 0.32 * sc;
      if (!b.rd.held() && (b.rd.sleep || b.rd.still > 0.5) && b.state === 'rag') { // get back up
        const n = groundBelow(b.rd.p[1], bTmp);
        b.pos.copy(n ? bTmp : b.rd.p[1]); b.vel.set(0, 0, 0); b.rd = null; b.state = 'walk'; b.air = 0; b.peak = b.pos.y;
        if (b.home.rect && Math.abs(b.pos.y - b.home.y) > 2) b.home = { x: b.pos.x, z: b.pos.z, y: b.pos.y, r: 6, rect: null }; // fell off: new home below
      }
      continue;
    }
    if (b.mon) { updateMonster(b, dt, now, near, playerOk); continue; }
    // --- walking AI --- (the boss guards its arena: it hunts you inside it and won't follow you far out)
    const home = b.home, fromHome = Math.hypot(b.pos.x - home.x, b.pos.z - home.z);
    const chase = !b.prey && playerOk && (b.boss ? (angry || Math.hypot(camW.x - home.x, camW.z - home.z) < 11) && Math.hypot(camW.x - home.x, camW.z - home.z) < 20 : angry);
    // prey (monster mode): notice the monster, then run and juke
    if (b.prey && MM.on && playerOk && hDist(b.pos, camW) < (MM.key === 'charcoal' ? 8 : 15)) b.scaredUntil = now + 4;
    const fleeing = b.prey && MM.on && now < b.scaredUntil;
    const slamming = b.boss && b.slam.t >= 0;
    if (slamming) b.target.copy(b.pos);
    else if (chase) b.target.set(camW.x, b.pos.y, camW.z);
    else if (fleeing) {
      if (now > b.jukeT) { b.jukeT = now + rnd(0.6, 1.5); b.jukeS = Math.random() < 0.5 ? -1 : 1; }
      const ax = b.pos.x - camW.x, az = b.pos.z - camW.z, al = Math.hypot(ax, az) || 1;
      let tx = b.pos.x + ax / al * 8 - az / al * 4 * b.jukeS, tz = b.pos.z + az / al * 8 + ax / al * 4 * b.jukeS;
      const fr = Math.hypot(tx - HOL.x, tz - HOL.z); if (fr > 40) { tx = HOL.x + (tx - HOL.x) * 40 / fr; tz = HOL.z + (tz - HOL.z) * 40 / fr; }   // don't run into the hills
      b.target.set(tx, b.pos.y, tz);
    }
    else if (b.boss && fromHome > 3) b.target.set(home.x, b.pos.y, home.z);
    else if (now > b.wT) {
      b.wT = now + rnd(3, 7);
      if (home.rect) { const R = home.rect; b.target.set(rnd(R.x0, R.x1), b.pos.y, rnd(R.z0, R.z1)); }
      else { const a = rnd(0, 6.28), r = rnd(0, home.r); b.target.set(home.x + Math.cos(a) * r, b.pos.y, home.z + Math.sin(a) * r); }
    }
    bTmp.subVectors(b.target, b.pos); bTmp.y = 0;
    const dist = bTmp.length();
    const speed = b.boss ? (chase ? (b.enraged ? 4.1 : 3.2) : 1.3) : fleeing ? 3.6 : (chase ? 3.0 : 1.0), stop = chase ? (b.boss ? 1.3 : 0.75) : 0.3;
    if (dist > stop) bTmp.multiplyScalar(speed / dist); else bTmp.set(0, 0, 0);
    const k = Math.min(1, dt * (b.boss ? 3 : 6));
    b.vel.x += (bTmp.x - b.vel.x) * k; b.vel.z += (bTmp.z - b.vel.z) * k;
    b.vel.y -= 9.8 * dt;
    b.pos.addScaledVector(b.vel, dt);
    let grounded = false;
    for (let it = 0; it < 2; it++) {
      sdScene(bTmp2.copy(b.pos).add(V3(0, 0.14 * sc, 0)), 0.14 * sc);
      if (SD.d < 0) { b.pos.addScaledVector(SD.n, -SD.d); const vn = b.vel.dot(SD.n); if (vn < 0) b.vel.addScaledVector(SD.n, -vn); if (SD.n.y > 0.5) grounded = true; }
      sdScene(bTmp2.copy(b.pos).add(V3(0, 0.6 * sc, 0)), 0.22 * sc);
      if (SD.d < 0) { b.pos.addScaledVector(SD.n, -SD.d); const vn = b.vel.dot(SD.n); if (vn < 0) b.vel.addScaledVector(SD.n, -vn); }
    }
    if (grounded) { b.air = 0; b.peak = b.pos.y; } else b.air += dt;
    if (b.pos.y < -20) { b.hp = 0; killBot(b, now); continue; }
    if (b.air > 0.35) { botToRagdoll(b, b.vel); continue; } // walked off something: falls as a ragdoll
    const hv = Math.hypot(b.vel.x, b.vel.z);
    if (chase) { const ty = Math.atan2(-(camW.x - b.pos.x), -(camW.z - b.pos.z)); let d = ty - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); b.yaw += d * Math.min(1, dt * (b.boss ? 4 : 12)); }
    else if (hv > 0.2) { const ty = Math.atan2(-b.vel.x, -b.vel.z); let d = ty - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); b.yaw += d * Math.min(1, dt * 5); }
    const sl = slamming ? b.slam.t / 1.0 : -1, rear = sl >= 0 ? (sl < 0.55 ? smooth(0, 0.55, sl) : sl < 0.7 ? 1 - (sl - 0.55) / 0.15 : 0) : 0;
    const headP = bTmp2.copy(b.pos).add(V3(0, (0.93 + Math.sin(b.gait * 2) * 0.015 * Math.min(1, hv) + rear * 0.12) * sc, 0));
    const pitch = chase ? clamp(Math.atan2(camW.y - headP.y, Math.hypot(camW.x - headP.x, camW.z - headP.z)) * 0.7, -0.6, 0.6) : 0;
    bHeadQ.setFromEuler(bEuler.set(pitch, b.yaw, 0));
    // hands: knuckle-walk gait, a punch, or (boss) a two-handed ground slam
    b.gait += hv / sc * dt * 4.2;
    b.punch.cd -= dt;
    const pc = playerChest(tmpV3), dHead = headP.distanceTo(camW), dH = hDist(b.pos, camW);
    const inReach = b.boss ? dH < 1.9 && camW.y < b.pos.y + 3.4 : dHead < 1.15;
    if (chase && !slamming && b.punch.t < 0 && b.punch.cd <= 0 && inReach) {
      const ks = ['R', 'L'].filter(kk => !b.av.cut[kk].hand && !b.av.cut[kk].lower && !b.av.cut[kk].upper);
      if (ks.length) { b.punch.t = 0; b.punch.k = ks[Math.floor(Math.random() * ks.length)]; b.punch.hit = false; }
    }
    if (b.boss && chase && !slamming && b.punch.t < 0 && now > b.slam.next && dH < 5.5) { b.slam.t = 0; b.slam.hit = false; }
    const qy = tmpQ2.setFromAxisAngle(Y, b.yaw);
    for (const key of ['R', 'L']) {
      const sg = key === 'R' ? 1 : -1, ph = b.gait + (key === 'R' ? 0 : Math.PI), amp = Math.min(1, hv / sc);
      const lift = Math.max(0, Math.sin(ph)) * 0.16 * amp;
      const hp = b.hands[key].p.set(sg * 0.34 * sc, (0.06 + lift) * sc, (-0.1 - Math.cos(ph) * 0.26 * amp) * sc).applyQuaternion(qy).add(b.pos);
      if (near && hv > 0.6 && b.lift[key] > 0.02 && lift <= 0.02 && camW.distanceTo(b.pos) < (b.boss ? 25 : 10)) playTap(b.boss ? 'stone' : 'grass', hp, b.boss ? 0.35 : 0.08);
      b.lift[key] = lift;
      b.hands[key].q.copy(qy).multiply(tmpQ.setFromEuler(bEuler.set(-0.9, 0, 0)));
      b.curl[key][0] = b.curl[key][1] = b.curl[key][2] = 0.45;
      if (slamming) { // both fists up over the head, then down into the ground in front
        const base = hp.clone();
        const up = bTmp.set(sg * 0.3 * sc, 1.25 * sc, -0.15 * sc).applyQuaternion(qy).add(b.pos);
        const down = gV.set(sg * 0.32 * sc, 0.06 * sc, -0.62 * sc).applyQuaternion(qy).add(b.pos);
        if (sl < 0.55) hp.lerp(up, smooth(0, 0.55, sl)); else if (sl < 0.7) hp.copy(up).lerp(down, (sl - 0.55) / 0.15); else hp.copy(down).lerp(base, smooth(0.8, 1, sl));
        b.curl[key][0] = b.curl[key][1] = b.curl[key][2] = 1;
      } else if (b.punch.t >= 0 && b.punch.k === key) { // swing at your head / chest
        const u = b.punch.t / (b.boss ? 0.5 : 0.42), e = Math.sin(Math.min(1, u) * Math.PI);
        hp.lerp(b.boss || dHead < 0.8 ? camW : pc, e * 0.95);
        b.curl[key][0] = b.curl[key][1] = b.curl[key][2] = 1;
        if (!b.punch.hit && u > 0.45) {
          b.punch.hit = true;
          const rr = b.boss ? 0.65 : 0.4;
          if (hp.distanceTo(camW) < rr || hp.distanceTo(pc) < rr) {
            if (b.boss) hurtPlayer(Math.round(rnd(18, 26)), V3().subVectors(camW, b.pos).setY(0).normalize().multiplyScalar(5.5).add(V3(0, 3, 0)), null, hp);
            else hurtPlayer(Math.round(rnd(8, 14)), V3().subVectors(camW, b.pos).setY(0).normalize().multiplyScalar(2.5).add(V3(0, 1.2, 0)), null, hp);
          }
        }
      }
    }
    if (slamming) {
      if (!b.slam.hit && sl >= 0.68) { // impact
        b.slam.hit = true;
        const at = V3(0, 0, -0.62 * sc).applyQuaternion(qy).add(b.pos); at.y = b.pos.y;
        shockwave(at); playTap('stone', at, 1); playTap('metal', at, 0.35);
        haptic(hands.R, 0.8, 120); haptic(hands.L, 0.8, 120);
        const d = hDist(at, camW);
        if (playerOk && d < 4.5 && camW.y - at.y < 1.9) {
          const f = 1 - d / 4.5, dir = V3(camW.x - at.x, 0, camW.z - at.z); if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1); dir.normalize();
          hurtPlayer(Math.round(8 + 20 * f), dir.multiplyScalar(3 + 5 * f).add(V3(0, 4, 0)), null, camW.clone());
        }
        for (const o of bots) if (o !== b && o.state === 'walk' && hDist(o.pos, at) < 4.5) { // knocks other monkeys flying too
          const dd = V3(o.pos.x - at.x, 0, o.pos.z - at.z).normalize().multiplyScalar(4).add(V3(0, 4, 0)); botToRagdoll(o, dd); hurtBot(o, 10, false, null, now);
        }
      }
      b.slam.t += dt;
      if (b.slam.t > 1.0) { b.slam.t = -1; b.slam.next = now + (b.enraged ? rnd(3.5, 5.5) : rnd(6, 9)); }
    }
    if (b.punch.t >= 0) { b.punch.t += dt; if (b.punch.t > (b.boss ? 0.5 : 0.42)) { b.punch.t = -1; b.punch.cd = b.boss ? (b.enraged ? rnd(0.5, 0.9) : rnd(0.8, 1.4)) : rnd(0.45, 0.9); } }
    if (near) {
      const f = (fleeing ? EXPRS[5].v : chase || angry ? ANGRY_FACE : CALM_FACE).slice(); const bl = b.blink > 0.5 ? 1 : b.blink * 2;
      f[3] += (1 - f[3]) * bl; f[4] += (1 - f[4]) * bl;
      if (slamming) f[0] = 0.6 * rear;   // roars as it rears up
      poseAvatar(b.av, headP, bHeadQ, b.hands, b.curl, f, 1, dt);
    }
    b.tag.position.copy(headP).y += (b.boss ? 0.42 : 0.35) * sc;
  }
}

// ---------- economy: Ambers and Tokens ----------
const AMBER_CAP = 1500, TOKEN_CAP = 5000;
const E = { amb: 0, tok: 0, daily: '', perm: false, temp: 0 };
try { Object.assign(E, JSON.parse(localStorage.getItem('goraEconomy') || '{}')); } catch (e) {}
if (!E.mons || typeof E.mons !== 'object') E.mons = {}; if (!E.monSel) E.monSel = 'charcoal';
E.amb = clamp(Math.floor(+E.amb || 0), 0, AMBER_CAP); E.tok = clamp(Math.floor(+E.tok || 0), 0, TOKEN_CAP); E.temp = Math.max(0, Math.floor(+E.temp || 0)); E.perm = !!E.perm;
function saveEco() { try { localStorage.setItem('goraEconomy', JSON.stringify(E)); } catch (e) {} uiDirty = true; drawWrist(); }
function addAmbers(n, why) { const b = E.amb; E.amb = clamp(E.amb + n, 0, AMBER_CAP); if (why) toast(E.amb > b ? why : 'Ambers are full (' + AMBER_CAP + ')'); saveEco(); }
function addTokens(n, why) { const b = E.tok; E.tok = clamp(E.tok + n, 0, TOKEN_CAP); if (why) toast(E.tok > b ? why : 'Tokens are full (' + TOKEN_CAP + ')'); saveEco(); }
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
function dailyCheck() { if (E.daily !== todayStr()) { E.daily = todayStr(); addAmbers(10, '+10 Ambers  (daily reward)'); } }
function convertTokens(all) {
  const can = Math.min(Math.floor(E.tok / 20), AMBER_CAP - E.amb), n = all ? can : Math.min(1, can);
  if (n <= 0) { toast(E.tok < 20 ? 'Need 20 Tokens' : 'Ambers are full'); return; }
  E.tok -= n * 20; E.amb += n; saveEco(); toast('+' + n + ' Amber' + (n > 1 ? 's' : '') + '  (-' + n * 20 + ' Tokens)');
}
function buyFlask(perm) {
  if (perm) {
    if (E.perm) return toast('You already own it');
    if (E.amb < 100) return toast('Need 100 Ambers');
    E.amb -= 100; E.perm = true; saveEco(); toast('Strength Flask is yours forever'); flaskReady();
  } else {
    if (E.amb < 20) return toast('Need 20 Ambers');
    E.amb -= 20; E.temp += 1; saveEco(); toast('Bought a 1-use Strength Flask'); flaskReady();
  }
}
// toasts: short messages floating in front of you
const toastPanel = textPlane(0.5, 0.08, 640, 100, (x, w, h, t) => {
  x.clearRect(0, 0, w, h); if (!t) return;
  rr(x, 8, 8, w - 16, h - 16, 26); x.fillStyle = 'rgba(14,22,18,.88)'; x.fill();
  x.fillStyle = /STRENGTH/.test(t) ? '#ff5b4a' : '#ffd37a'; x.font = 'bold 40px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, w / 2, h / 2 + 2, w - 40);
});
toastPanel.layers.set(5); toastPanel.material.depthTest = false; toastPanel.renderOrder = 997; toastPanel.position.set(0, -0.14, -0.6); toastPanel.visible = false;
camera.add(toastPanel);
const toasts = []; let toastT = 0;
function toast(t) { toasts.push(t); }
function updateToasts(dt) {
  toastT -= dt;
  if (toastT <= 0) {
    if (toasts.length) { toastPanel.userData.redraw(toasts.shift()); toastPanel.visible = true; toastT = 2.4; }
    else toastPanel.visible = false;
  }
}

// ---------- strength flask (Flask.glb: FlaskGlass, RedNeonLiquid, RemovableCork) ----------
const FL = { g: new T.Group(), glass: null, liquid: null, cork: null, ok: false, inHand: null, corkHand: null, corked: true, level: 0, drunk: 0, refillAt: 0, gulpT: 0, splashT: 0, top: 0.141, h: 0.16, loose: [] };
const FLASK_SCALE = 0.151;
async function loadFlask() {
  try {
    const g = parseGLB(await (await fetch(ASSETS.flask)).arrayBuffer()), J = g.json;
    const geoOf = mi => {
      const p = J.meshes[mi].primitives[0], A = p.attributes, geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(accessor(g, A.POSITION), 3));
      if (A.COLOR_0 !== undefined) { const c = accessor(g, A.COLOR_0), n = J.accessors[A.COLOR_0].type === 'VEC4' ? 4 : 3, rgb = new Float32Array(c.length / n * 3); for (let i = 0, j = 0; i < c.length; i += n) { rgb[j++] = Math.pow(c[i], 2.2); rgb[j++] = Math.pow(c[i + 1], 2.2); rgb[j++] = Math.pow(c[i + 2], 2.2); } geo.setAttribute('color', new T.BufferAttribute(rgb, 3)); }
      if (p.indices !== undefined) geo.setIndex(new T.BufferAttribute(accessor(g, p.indices), 1));
      geo.rotateX(-Math.PI / 2); geo.scale(FLASK_SCALE, FLASK_SCALE, FLASK_SCALE); geo.computeVertexNormals();
      return geo;
    };
    const mesh = name => J.nodes.find(n => n.name === name);
    const gi = mesh('FlaskGlass'), li = mesh('RedNeonLiquid'), ci = mesh('RemovableCork');
    if (!gi || !li || !ci) throw new Error('flask parts missing');
    FL.glass = new T.Mesh(geoOf(gi.mesh), new T.MeshStandardMaterial(wet({ vertexColors: true, transparent: true, opacity: 0.42, roughness: 0.04, metalness: 0.1, depthWrite: false, side: T.DoubleSide })));
    const lg = geoOf(li.mesh); lg.computeBoundingBox(); const ly = lg.boundingBox.min.y; lg.translate(0, -ly, 0);
    FL.liquid = new T.Mesh(lg, new T.MeshStandardMaterial({ vertexColors: true, emissive: linCol('#ff1a1a'), emissiveIntensity: 0.9, roughness: 0.2, transparent: true, opacity: 0.92 }));
    FL.liquid.position.y = ly; FL.liquid.renderOrder = 1; FL.glass.renderOrder = 2;
    const cg = geoOf(ci.mesh); cg.computeBoundingBox();
    FL.cork = new T.Mesh(cg, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    FL.top = cg.boundingBox.min.y; FL.h = cg.boundingBox.max.y;
    FL.g.add(FL.liquid, FL.glass, FL.cork);
    scene.add(FL.g); FL.g.visible = false; FL.ok = true;
  } catch (e) { FL.ok = false; }
}
const hasFlask = () => E.perm || E.temp > 0;
function flaskReady() { if (FL.level <= 0 && hasFlask()) { FL.level = 1; FL.drunk = 0; FL.corked = true; if (FL.cork.parent !== FL.g) FL.g.add(FL.cork); FL.cork.position.set(0, 0, 0); FL.cork.quaternion.identity(); } }
const FLASK_GRIP = new T.Matrix4().compose(V3(0, 0, 0.07), new T.Quaternion().setFromUnitVectors(Y, V3(0, 0, -1)), V3(1, 1, 1));
const flM = new T.Matrix4(), flP = V3(), flQ = new T.Quaternion();
function flaskHolster() { // on the front of your chest
  const root = me.fp.by.Root; root.updateWorldMatrix(true, false);
  flQ.setFromAxisAngle(Y, me.fp.yaw);   // your facing (the first-person body itself is turned around)
  flP.set(-0.1, 0.06, -0.2).applyQuaternion(flQ).add(root.getWorldPosition(gV));
  flQ.multiply(tmpQ.setFromEuler(new T.Euler(0.15, 0, 0.12)));
}
function updateFlask(dt, now) {
  if (!FL.ok) return;
  const show = !MM.on && life.state !== 'dead' && (hasFlask() || FL.level > 0 || !!FL.inHand);
  FL.g.visible = show;
  if (!show) { if (FL.inHand) { FL.inHand.hold = null; FL.inHand = null; } return; }
  if (FL.level <= 0 && now >= FL.refillAt && !FL.inHand) flaskReady();
  if (FL.inHand) { flM.compose(FL.inHand.p, FL.inHand.q, gS.set(1, 1, 1)).multiply(FLASK_GRIP); flM.decompose(FL.g.position, FL.g.quaternion, gS); }
  else { flaskHolster(); FL.g.position.copy(flP); FL.g.quaternion.copy(flQ); }
  FL.g.updateMatrixWorld(true);
  FL.liquid.scale.y = Math.max(0.001, FL.level); FL.liquid.visible = FL.level > 0.003;
  // cork: held by the other hand, pops out once pulled ~4 cm
  if (FL.corkHand && FL.cork.parent === FL.g) {
    const seat = FL.g.localToWorld(V3(0, FL.top, 0)), d = FL.corkHand.p.distanceTo(seat);
    FL.cork.position.y = Math.min(0.02, d * 0.4);
    if (d > 0.045) {
      FL.corked = false; scene.attach(FL.cork); playTap('wood', seat, 0.5);
      FL.corkHand.hold = { kind: 'cork', off: new T.Matrix4().makeTranslation(0, -(FL.top + FL.h) / 2, -0.02) };
    }
  }
  if (FL.cork.parent === scene) {
    if (FL.corkHand) { flM.compose(FL.corkHand.p, FL.corkHand.q, gS.set(1, 1, 1)).multiply(FL.corkHand.hold.off); flM.decompose(FL.cork.position, FL.cork.quaternion, gS); }
  }
  // drinking / spilling
  if (FL.inHand && !FL.corked && FL.level > 0) {
    const up = V3(0, 1, 0).applyQuaternion(FL.g.quaternion), tilt = clamp((0.3 - up.y) / 0.8, 0, 1);
    if (tilt > 0) {
      const amt = Math.min(FL.level, tilt * 0.5 * (0.35 + 0.65 * FL.level) * dt);
      FL.level -= amt;
      const spout = FL.g.localToWorld(V3(0, FL.top + 0.005, 0)), s = scaleNow();
      camera.getWorldQuaternion(tmpQ);
      const mouth = V3(0, -0.075 * s, -0.06 * s).applyQuaternion(tmpQ).add(camW);
      if (spout.distanceTo(mouth) < 0.13 * s + 0.03) {
        FL.drunk += amt;
        FL.gulpT -= dt; if (FL.gulpT <= 0) { FL.gulpT = 0.55; playTap('gulp', camW, 0.9); }
      } else { // pours out and splashes
        const n = Math.ceil(amt * 260);
        for (let k = 0; k < n; k++) spawnDrop(spout, V3(rnd(-0.2, 0.2), 0, rnd(-0.2, 0.2)).addScaledVector(up, 0.6), rnd(0.003, 0.006), LIQUID);
      }
      if (FL.level <= 0.0005) finishFlask(now);
    }
  }
}
function finishFlask(now) {
  FL.level = 0;
  if (FL.drunk >= 0.85) { life.strengthUntil = now + 300; toast('STRENGTH! You can rip people apart (5:00)'); }
  else toast('Too much spilled. No Strength this time');
  if (!E.perm) { E.temp = Math.max(0, E.temp - 1); saveEco(); }
  FL.refillAt = now + (E.perm ? 20 : 1.5);
}
const strong = now => MM.on || now < (life.strengthUntil || 0);   // monsters always have Strength

// ---------- grabbing, throwing, punching, ripping ----------
const GRIP_ON = 0.75, GRIP_OFF = 0.35;
function gripValue(h) { const gp = h.src && h.src.gamepad, b = gp && gp.buttons[1]; return b ? (b.value || (b.pressed ? 1 : 0)) : 0; }
function bodyOwners() { // everything with a ragdoll or a body you can grab
  const out = [];
  for (const b of bots) if (b.state !== 'dead' && !b.boss && !b.mon && b.av && b.av.group.visible) out.push({ owner: b, av: b.av, rd: b.state === 'rag' ? b.rd : null, bot: b });
  for (const c of corpses) if (c.av.group.visible) out.push({ owner: c, av: c.av, rd: c.rd, bot: null });
  return out;
}
function grabPoints(av, rd) {
  av.group.updateMatrixWorld(true);
  const pts = [], cut = av.cut, sc = av.scale;
  const add = (pos, part, key, fi, pin, r) => { if (rd && rd.dead[pin]) return; pts.push({ pos, part, key, fi, pin, r: r * sc }); };
  for (const [key, ps, pe, pw] of [['R', 4, 5, 6], ['L', 7, 8, 9]]) {
    const s = av.side[key], c = cut[key];
    if (c.upper) continue;
    const up = wpos(s.up), lo = wpos(s.lo), hd = wpos(s.hand);
    add(up, 'upper', key, 0, ps, 0.12); add(up.clone().lerp(lo, 0.5), 'upper', key, 0, pe, 0.11);
    if (c.lower) continue;
    add(lo.clone().lerp(hd, 0.5), 'lower', key, 0, pw, 0.1);
    if (c.hand) continue;
    add(hd.clone().add(V3().copy(s.palm).multiplyScalar(sc).applyQuaternion(s.hand.getWorldQuaternion(new T.Quaternion()))), 'hand', key, 0, pw, 0.09);
    for (let i = 0; i < 3; i++) if (!c.f[i] && s.f01[i] && s.f01[i].children[0]) add(wpos(s.f01[i]).lerp(wpos(s.f01[i].children[0]), 0.8), 'finger', key, i, pw, 0.045);
  }
  if (!cut.head && !cut.headHalf) add(wpos(av.by.Head).add(HEAD_C.clone().multiplyScalar(sc).applyQuaternion(av.by.Head.getWorldQuaternion(new T.Quaternion()))), 'head', null, 0, 3, 0.15);
  const rq = av.by.Root.getWorldQuaternion(new T.Quaternion()), rp = wpos(av.by.Root);
  add(rp.clone().add(V3(0, 0.08 * sc, 0).applyQuaternion(rq)), 'chest', null, 0, 2, 0.2);
  if (!cut.torso) add(rp.clone().add(V3(0, -0.32 * sc, 0).applyQuaternion(rq)), 'belly', null, 0, 0, 0.2);
  return pts;
}
const ripPair = { base: 0, rd: null };
const gContact = V3();
function tryGrab(h, now) {
  const other = h === hands.R ? hands.L : hands.R;
  // a hand resting on the ground also grabs what's right under its palm (a bot's hand on the floor, a dropped head)
  const contact = h.anchored ? gContact.copy(h.p).addScaledVector(h.anchorN, -0.045) : null;
  const dist = p => contact ? Math.min(h.p.distanceTo(p), contact.distanceTo(p)) : h.p.distanceTo(p);
  // flask on your chest / in your other hand
  if (FL.ok && FL.g.visible && !FL.inHand && dist(FL.g.localToWorld(V3(0, 0.075, 0))) < 0.14) { FL.inHand = h; h.hold = { kind: 'flask' }; return; }
  if (FL.ok && FL.inHand === other && FL.corked && FL.cork.parent === FL.g && h.p.distanceTo(FL.g.localToWorld(V3(0, (FL.top + FL.h) / 2, 0))) < 0.08) { FL.corkHand = h; h.hold = { kind: 'corkPull' }; return; }
  // loose pieces
  let best = null, bd = 1e9;
  for (const o of pieces) { if (o.held) continue; const d = dist(hC.copy(o.c).applyQuaternion(o.q).add(o.p)) / (o.r + 0.06) - 1; if (d < 0.25 && d < bd) { bd = d; best = { piece: o }; } }
  // bodies (bots, corpses)
  for (const B of bodyOwners()) {
    const ref = B.rd ? B.rd.p[1] : B.bot.pos;
    if (h.p.distanceTo(ref) > 2.5) continue;
    for (const gp of grabPoints(B.av, B.rd)) { const d = dist(gp.pos) / gp.r - 1; if (d < 0.25 && d < bd) { bd = d; best = { B, gp }; } } // nearest relative to the part's size, so fingers win when you're on them
  }
  if (!best) return;
  if (best.piece) {
    const o = best.piece; o.held = h; o.sleep = false;
    h.hold = { kind: 'piece', piece: o, off: new T.Matrix4().compose(h.p, h.q, V3(1, 1, 1)).invert().multiply(new T.Matrix4().compose(o.p, o.q, V3(1, 1, 1))) };
    return;
  }
  const { B, gp } = best;
  if (B.bot) { if (B.bot.state === 'walk') botToRagdoll(B.bot, V3()); angerBot(B.bot, now); }
  const rd = B.bot ? B.bot.rd : B.rd;
  if (!rd) return;
  h.hold = { kind: 'body', owner: B.bot || B.owner, rd, pin: gp.pin, part: gp.part, key: gp.key, fi: gp.fi, off: V3().subVectors(rd.p[gp.pin], h.p) };
  rd.pinTo(gp.pin, h.p.clone().add(h.hold.off), h.vel);
  if (other.hold && other.hold.kind === 'body' && other.hold.rd === rd) { ripPair.base = h.p.distanceTo(other.p); ripPair.rd = rd; }
}
function releaseHold(h, now) {
  const H = h.hold; if (!H) return;
  if (H.kind === 'flask') { if (FL.corkHand && FL.cork.parent === FL.g) { FL.corkHand.hold = null; FL.corkHand = null; FL.cork.position.set(0, 0, 0); } FL.inHand = null; }
  else if (H.kind === 'corkPull') { FL.corkHand = null; FL.cork.position.set(0, 0, 0); }
  else if (H.kind === 'cork') { // drop the cork; it becomes a tiny loose piece
    FL.corkHand = null; scene.remove(FL.cork);
    const g = new T.Group(), m = FL.cork.clone(); m.position.set(0, 0, 0); m.quaternion.identity(); g.add(m);
    spawnPiece({ g, p: FL.cork.position.clone(), q: FL.cork.quaternion.clone(), center: V3(0, (FL.top + FL.h) / 2, 0), radius: 0.012, caps: [], kind: 'cork' }, h.vel).t = 30;
  }
  else if (H.kind === 'piece') { H.piece.held = null; H.piece.v.copy(h.vel).multiplyScalar(1.2); H.piece.w.set(rnd(-5, 5), rnd(-5, 5), rnd(-5, 5)); }
  else if (H.kind === 'body') { // throw
    H.rd.unpin(H.pin, gV.copy(h.vel).multiplyScalar(1.25));
    if (H.owner && H.owner.home) H.owner.lastByMe = now;
  }
  h.hold = null;
  if (ripPair.rd) ripPair.rd = null;
}
const RIP_SPEED = { finger: 2.0, hand: 2.6, lower: 3.0, upper: 3.4, head: 4.2 };
const RIP_DMG = { finger: 5, hand: 15, lower: 22, upper: 30, head: 999, headR: 999, headL: 999, torso: 999 };
// rip a part off a bot or corpse. hand (optional) keeps hold of the piece
function ripOff(owner, kind, key, fi, h, now, vel) {
  const av = owner.av; if (!av) return null;
  const c = key ? av.cut[key] : null;
  if (kind === 'finger' && (c.f[fi] || c.hand || c.lower || c.upper)) return null;
  if (kind === 'hand' && (c.hand || c.lower || c.upper)) return null;
  if (kind === 'lower' && (c.lower || c.upper)) return null;
  if (kind === 'upper' && c.upper) return null;
  if ((kind === 'head' || kind === 'headR' || kind === 'headL') && (av.cut.head || av.cut.headHalf)) return null;
  if (kind === 'torso' && av.cut.torso) return null;
  const at = h ? h.p.clone() : wpos(kind === 'head' ? av.by.Head : key ? av.side[key].hand : av.by.Root);
  const v = vel || (h ? h.vel.clone() : V3());
  const made = [];
  const take = (k2, hh) => { const p = spawnPiece(buildPiece(av, k2, key, fi), v); if (hh) { if (hh.hold && hh.hold.kind === 'body') hh.hold.rd.unpin(hh.hold.pin, V3()); p.held = hh; hh.hold = { kind: 'piece', piece: p, off: new T.Matrix4().compose(hh.p, hh.q, V3(1, 1, 1)).invert().multiply(new T.Matrix4().compose(p.p, p.q, V3(1, 1, 1))) }; } made.push(p); return p; };
  if (kind === 'headSplit') {
    const hq = av.by.Head.getWorldQuaternion(new T.Quaternion()), xr = V3(1, 0, 0).applyQuaternion(hq);
    const hr = h && h.p.clone().sub(wpos(av.by.Head)).dot(xr) > 0 ? h : (h === hands.R ? hands.L : hands.R);
    take('headR', hr); take('headL', hr === hands.R ? hands.L : hands.R);
    setCut(av, 'headHalf');
  } else {
    take(kind, h);
    setCut(av, kind === 'head' ? 'head' : kind, key, fi);
  }
  const theRd = owner.rd;
  if (theRd) {
    if (kind === 'lower' || kind === 'upper') theRd.detach(key === 'R' ? 6 : 9);
    if (kind === 'upper') theRd.detach(key === 'R' ? 5 : 8);
    if (kind === 'head' || kind === 'headSplit') theRd.detach(3);
    if (kind === 'torso') theRd.detach(0);
  }
  const part = kind === 'headSplit' ? 'headHalf' : kind;
  addBleed(capOf(av, part, key, fi), { artery: kind !== 'finger', strength: kind === 'finger' ? 0.5 : 1.3 });
  bloodBurst(at, kind === 'finger' ? 6 : kind === 'hand' ? 25 : 60);
  playTap(/head|torso/.test(kind) ? 'major' : 'limb', at, 1);
  if (owner.home) hurtBot(owner, RIP_DMG[kind === 'headSplit' ? 'head' : kind], true, null, now);
  return made;
}
function updateHands(dt, now) {
  for (const k of ['R', 'L']) {
    const h = hands[k];
    h.vel.lerp(gV.subVectors(h.p, h.lastP).divideScalar(Math.max(dt, 0.005)), 0.5);
    h.lastP.copy(h.p);
    h.punchCd -= dt;
    if (!h.grip) continue;
    const g = gripValue(h);
    if (!h.hold && g > GRIP_ON && !h.gripWas && life.state === 'alive') tryGrab(h, now);
    else if (h.hold && g < GRIP_OFF) releaseHold(h, now);
    h.gripWas = g > GRIP_ON;
    if (h.hold) h.curl = [1, 1, 1];
    const H = h.hold;
    if (H && H.kind === 'body') {
      if (H.rd.dead[H.pin]) { h.hold = null; continue; }
      H.rd.pinTo(H.pin, gV.copy(h.p).add(H.off), h.vel);
      // one-hand yank rips a limb or the head (with Strength)
      if (strong(now) && RIP_SPEED[H.part]) {
        const body = H.rd.p[2], away = gV2.subVectors(H.rd.p[H.pin], body).normalize(), sp = h.vel.dot(away);
        if (sp > RIP_SPEED[H.part]) ripOff(H.owner, H.part, H.key, H.fi, h, now);
      }
    } else if (!H) { // punches
      const sp = h.vel.length();
      if (sp > 3.0 && h.punchCd <= 0) punchWith(h, sp, now);
    }
  }
  // two hands on the same body pulling apart (with Strength)
  const a = hands.R.hold, b = hands.L.hold;
  if (a && b && a.kind === 'body' && b.kind === 'body' && a.rd === b.rd && strong(now)) {
    if (ripPair.rd !== a.rd) { ripPair.rd = a.rd; ripPair.base = hands.R.p.distanceTo(hands.L.p); }
    if (hands.R.p.distanceTo(hands.L.p) - ripPair.base > 0.22) {
      const owner = a.owner, limb = p => ['finger', 'hand', 'lower', 'upper'].includes(p);
      if (a.part === 'head' && b.part === 'head') ripOff(owner, 'headSplit', null, 0, hands.R, now);          // head torn in half
      else if (a.part === 'head' || b.part === 'head') ripOff(owner, 'head', null, 0, a.part === 'head' ? hands.R : hands.L, now); // head off, spine and all
      else if ((a.part === 'belly' && !limb(b.part)) || (b.part === 'belly' && !limb(a.part))) ripOff(owner, 'torso', null, 0, a.part === 'belly' ? hands.R : hands.L, now); // torso in half
      else if (limb(a.part)) ripOff(owner, a.part, a.key, a.fi, hands.R, now);
      else if (limb(b.part)) ripOff(owner, b.part, b.key, b.fi, hands.L, now);
      ripPair.rd = null;
    }
  }
}
function punchWith(h, sp, now) {
  const dmg = clamp((sp - 2.5) * 6, 3, 28) * (MM.on ? 1.6 : 1);   // monster punches hit harder
  // bots
  for (const b of bots) {
    if (b.state === 'dead' || !b.av.group.visible) continue;
    const sc = b.sc || 1;
    const pts = b.state === 'rag' ? [[b.rd.p[3], 0.15, 3], [b.rd.p[2], 0.24, 2], [b.rd.p[0], 0.22, 0]] :
      [[wpos(b.av.by.Head).add(V3().copy(HEAD_C).multiplyScalar(sc)), 0.15, 3], [wpos(b.av.by.Root).add(V3(0, 0.05 * sc, 0)), 0.26, 2], [wpos(b.av.by.Root).add(V3(0, -0.3 * sc, 0)), 0.24, 0]];
    for (const [pt, r, idx] of pts) {
      if (b.state === 'rag' && b.rd.dead[idx]) continue;
      if (h.p.distanceTo(pt) > r * sc) continue;
      h.punchCd = 0.32;
      hurtBot(b, dmg, true, pt.clone(), now);
      const kb = gV.copy(h.vel).multiplyScalar(0.5); if (kb.length() > 5) kb.setLength(5); // knockback, capped
      if (b.boss || b.mon) { b.vel.addScaledVector(kb, b.boss ? 0.12 : 0.3); b.flinch = 0.25; }          // far too heavy to knock over
      else if (b.state === 'walk') { b.vel.add(kb); if (dmg >= 16) botToRagdoll(b, kb); }
      else if (b.state === 'rag') b.rd.kick(idx, kb);
      haptic(h, Math.min(1, dmg / 20), 60);
      return;
    }
  }
  // corpses get knocked around
  for (const c of corpses) {
    for (const idx of [3, 2, 0]) {
      if (c.rd.dead[idx] || h.p.distanceTo(c.rd.p[idx]) > (idx === 3 ? 0.15 : 0.24)) continue;
      h.punchCd = 0.32; const kb = gV.copy(h.vel).multiplyScalar(0.6); if (kb.length() > 6) kb.setLength(6); c.rd.kick(idx, kb); bloodBurst(c.rd.p[idx], 4); playTap('wound', c.rd.p[idx], 0.3); haptic(h, 0.5, 40);
      return;
    }
  }
  // other players
  for (const [id, r] of remotes) {
    if (!r.av.group.visible || !r.st || r.st.dd) continue;
    const head = r.cur.h, chest = gV2.copy(r.cur.h).addScaledVector(Y, -0.32);
    if (h.p.distanceTo(head) < 0.16 || h.p.distanceTo(chest) < 0.26) {
      h.punchCd = 0.4;
      netSend({ t: 'punch', to: id, d: Math.round(dmg), v: [h.vel.x * 0.5, h.vel.y * 0.5 + 1, h.vel.z * 0.5].map(r3), p: [h.p.x, h.p.y, h.p.z].map(r3) });
      bloodBurst(h.p, dmg * 0.6); playTap('wound', h.p, Math.min(1, dmg / 30)); haptic(h, 0.8, 60);
      return;
    }
  }
}
function haptic(h, v, ms) { const ha = h.src && h.src.gamepad && h.src.gamepad.hapticActuators && h.src.gamepad.hapticActuators[0]; if (ha && ha.pulse) ha.pulse(v, ms); }

// --- per-frame gore update ---
function updateDrops(pool, dt, onHit) {
  let any = false;
  for (let i = 0; i < pool.n; i++) {
    const d = pool.list[i];
    if (!d.alive) continue;
    any = true; d.age += dt;
    d.v.y -= 9.8 * dt; d.v.multiplyScalar(1 - 0.35 * dt);
    const sp = d.v.length(), steps = Math.min(3, Math.ceil(sp * dt / 0.06) || 1);
    let hit = false;
    for (let k = 0; k < steps && !hit; k++) {
      d.p.addScaledVector(d.v, dt / steps);
      sdScene(d.p, d.r);
      if (SD.d < 0) { hit = true; d.p.addScaledVector(SD.n, -SD.d - d.r); onHit(d, sp); }
    }
    if (hit || d.age > 6 || d.p.y < -30) { d.alive = false; pool.mesh.setMatrixAt(i, gZero); continue; }
    gQ.setFromUnitVectors(Y, gV.copy(d.v).divideScalar(sp || 1));
    gS.set(d.r, d.r * (1 + Math.min(3, sp * 0.22)), d.r);
    pool.mesh.setMatrixAt(i, gM.compose(d.p, gQ, gS));
  }
  if (any || pool.any) pool.mesh.instanceMatrix.needsUpdate = true;
  pool.any = any;
}
function updateGore(dt) {
  for (let i = emitters.length - 1; i >= 0; i--) {
    const e = emitters[i];
    e.t += dt;
    if (e.t > e.life || !inScene(e.obj)) { emitters.splice(i, 1); continue; }
    e.obj.getWorldPosition(eP); e.obj.getWorldQuaternion(eQ);
    eD.set(0, 1, 0).applyQuaternion(eQ);
    if (e.artery && e.t < 6) {
      e.nextPulse -= dt;
      if (e.nextPulse <= 0) {
        e.nextPulse = rnd(0.72, 0.85);
        const k = 1 - e.t / 6, n = Math.round(rnd(6, 11) * k + 2);
        for (let j = 0; j < n; j++) spawnDrop(gV2.copy(eP).addScaledVector(eD, 0.03), gV.copy(eD).multiplyScalar(rnd(1.6, 3.4) * k + 0.3).add(tmpV.set(rnd(-0.4, 0.4), rnd(-0.2, 0.4), rnd(-0.4, 0.4))), rnd(0.003, 0.007));
      }
    }
    e.nextDrip -= dt;
    if (e.nextDrip <= 0) {
      e.nextDrip = (0.12 + Math.min(2.2, e.t * 0.035)) * rnd(0.6, 1.4) / e.strength;
      spawnDrop(gV2.copy(eP).addScaledVector(eD, 0.02).add(tmpV.set(rnd(-0.012, 0.012), -0.01, rnd(-0.012, 0.012))), tmpV.set(rnd(-0.05, 0.05), -0.05, rnd(-0.05, 0.05)), rnd(0.0045, 0.0085));
    }
  }
  updateDrops(BLOOD, dt, (d, sp) => {
    const vt = gV.copy(d.v).addScaledVector(SD.n, -d.v.dot(SD.n)), size = d.r * (6 + sp * 1.4);
    splat(size < 0.045 ? 'drop' : 'splat', d.p, SD.n, size, vt);
    if (sp > 4 && Math.random() < 0.5) for (let j = 0; j < 2; j++) spawnDrop(gV2.copy(d.p).addScaledVector(SD.n, 0.01), tmpV.copy(SD.n).multiplyScalar(rnd(0.5, 1.2)).addScaledVector(vt, 0.3).add(eD.set(rnd(-0.4, 0.4), 0, rnd(-0.4, 0.4))), d.r * 0.5);
  });
  updateDrops(LIQUID, dt, (d, sp) => {
    splat('liquid', d.p, SD.n, d.r * (5 + sp), gV.copy(d.v).addScaledVector(SD.n, -d.v.dot(SD.n)));
    if (clock.elapsedTime - (FL.splashT || 0) > 0.22) { FL.splashT = clock.elapsedTime; playTap('splash', d.p, 0.7); }
  });
  for (const set of splatSets) {
    for (let i = 0; i < SPLAT_N; i++) {
      const o = set.list[i];
      if (!o.target) continue;
      if (o.grow && o.age < o.grow) { o.age += dt; o.size = o.target * (0.12 + 0.88 * Math.min(1, Math.sqrt(o.age / o.grow))); set.dirty = true; }
      if (set.dirty) set.m.setMatrixAt(i, gM.compose(o.p, o.q, gS.set(o.size * o.sx, o.size, 1)));
    }
    if (set.dirty) { set.m.instanceMatrix.needsUpdate = true; set.dirty = false; }
  }
  updatePieces(dt);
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
const mkHand = () => ({ p: V3(), q: new T.Quaternion(), grip: null, ray: null, src: null, anchored: false, anchor: V3(), anchorN: V3(0, 1, 0), lastTap: 0, prev: V3(), curl: [0, 0, 0], btn: {},
  vel: V3(), lastP: V3(), punchCd: 0, hold: null, gripWas: false });
const hands = { R: mkHand(), L: mkHand() };
const vel = V3(), velHist = [], prevRig = V3();
let wasAnchored = false;
const me = { fp: null, mir: null };
const life = { hp: 100, state: 'alive', t: 0, lastHurt: -1e9, rd: null, peak: 0, airVy: 0, sev: { R: false, L: false }, hurt: 0, strengthUntil: 0, lastHitBy: null, home: 'main' };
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

const wrist = textPlane(0.16, 0.125, 256, 200, (x, w, h) => {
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
  x.fillStyle = '#ffb347'; x.font = 'bold 17px system-ui';
  if (MM.on && MM.key === 'angler') { const cd = MM.revealCd - NOW_T; x.fillStyle = '#4ae0ff'; x.fillText(cd > 0 ? 'SONAR recharging ' + Math.ceil(cd) + 's' : 'SONAR ready: press A', 12, 145); }
  else if (MM.on && MM.key === 'shredder') { x.fillStyle = '#ff7a3a'; x.fillText('SAW: hold right trigger', 12, 145); }
  else x.fillText('◆ ' + E.amb + ' Ambers   ● ' + E.tok + ' Tokens', 12, 145);
  const st = (life.strengthUntil || 0) - NOW_T;
  if (MM.on) {
    const left = MM.prey.filter(b => b.state !== 'dead').length, tl = Math.max(0, MM_DUR - MM.t);
    x.fillStyle = MONSTERS[MM.key].color; x.font = 'bold 17px system-ui';
    x.fillText(MONSTERS[MM.key].name.toUpperCase() + '  ' + left + '/' + PREY_N + ' left  ' + Math.floor(tl / 60) + ':' + String(Math.floor(tl % 60)).padStart(2, '0'), 12, 164);
  } else if (st > 0) { x.fillStyle = '#ff4a3a'; x.font = 'bold 17px system-ui'; x.fillText('STRENGTH ' + Math.floor(st / 60) + ':' + String(Math.floor(st % 60)).padStart(2, '0'), 12, 164); }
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

const scaleNow = () => BASE_SCALE * S.height * (MM.on ? MM_SCALE : 1);   // monsters are bigger
const armVis = () => clamp(S.arm * scaleNow() * 0.9, 0.45, 1.6); // avatar arms sized to your real reach in game metres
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
  const s = scaleNow(), P = life.home === 'hollow' ? { x: CAMP.x, z: CAMP.z - 1.6 } : SPAWN;   // die in the Hollow: back at the campfire
  rig.position.set(P.x - camera.position.x * s, terrainH(P.x, P.z) + STAND_H - camera.position.y * s, P.z - camera.position.z * s);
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
let portalCd = 0;
function usePortal(to) { // walk or reach into a portal: The Hollow <-> the playground
  if (NOW_T < portalCd) return; portalCd = NOW_T + 2.5;
  if (to === 'monster') { startMonsterMode(); return; }
  if (MM.on && to === 'main') { endMonsterMode(); return; }
  releaseAll();
  life.home = to;
  respawn(); life.peak = rig.position.y; wasAnchored = false;
  rig.updateMatrixWorld(true); camera.getWorldPosition(camW);
  setEnv(inHollowAt(camW.z));
  playTap('metal', camW, 0.5); haptic(hands.R, 0.5, 120); haptic(hands.L, 0.5, 120);
  toast(to === 'hollow' ? 'THE HOLLOW: stay in the firelight' : 'Back to the playground');
}
function teleportTo(L) { // teleport pads at the tower base
  const s = scaleNow(), d = L.d || [0, -1], yaw = Math.atan2(-d[0], -d[1]);
  rig.rotation.set(0, yaw, 0);
  const cl = V3(camera.position.x * s, 0, camera.position.z * s).applyAxisAngle(Y, yaw);
  const tx = TOWER.x + (L.d ? d[0] * LEDGE_OUT : 0), tz = TOWER.z + (L.d ? d[1] * LEDGE_OUT : 0);
  rig.position.set(tx - cl.x, L.h + STAND_H - camera.position.y * s, tz - cl.z);
  vel.set(0, 0, 0); velHist.length = 0; wasAnchored = false;
  hands.R.anchored = hands.L.anchored = false;
  life.peak = rig.position.y;
  playTap('metal', V3(tx, L.h, tz), 0.6);
}
function landImpact(drop, now) {
  const dmg = drop >= F80 ? 100 : drop >= F50 ? 70 : 30;
  const chance = handLossChance(drop);
  rig.updateMatrixWorld(true); camera.getWorldPosition(camW);
  const at = V3(camW.x, camW.y - 0.3, camW.z), impact = V3(vel.x, -life.airVy, vel.z);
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
  me.mir.color = S.color;
  spawnPiece(buildPiece(me.mir, 'hand', k, 0), V3(rnd(-2.5, 2.5), rnd(2, 4.5), rnd(-2.5, 2.5)));
  me.mir.side[k].hand.getWorldPosition(tmpV3);
  if (hands[k].hold) releaseHold(hands[k], clock.elapsedTime);
  setSevered(me.fp, k, true); setSevered(me.mir, k, true); life.sev[k] = true;
  addBleed(capOf(me.fp, 'hand', k), { artery: true, strength: 1.2 });
  playTap('limb', tmpV3, 1);
}
function releaseAll() { for (const k of ['R', 'L']) if (hands[k].hold) releaseHold(hands[k], clock.elapsedTime); }
// damage from punches (bots and players)
function hurtPlayer(dmg, push, byId, at) {
  if (life.state !== 'alive' && life.state !== 'ragdoll') return;
  const now = clock.elapsedTime;
  life.hp = Math.max(0, life.hp - dmg); life.lastHurt = now; life.hurt = Math.min(1, life.hurt + 0.25 + dmg / 60);
  if (byId) life.lastHitBy = { id: byId, t: now };
  const p = at ? at.clone() : playerChest(V3());
  bloodBurst(p, dmg * 0.8); playTap('wound', p, Math.min(1, dmg / 25));
  haptic(hands.R, 0.6, 80); haptic(hands.L, 0.6, 80);
  if (push && life.state === 'alive') { vel.add(push); hands.R.anchored = hands.L.anchored = false; wasAnchored = false; velHist.length = 0; }
  drawWrist();
  if (life.hp <= 0) { rig.updateMatrixWorld(true); camera.getWorldPosition(camW); die(V3(camW.x, camW.y - 0.3, camW.z), push || V3()); }
}
function knockdown(sec, impact, dmg) { // bouncy ragdoll; your view rides along with the head
  const v = V3(impact.x * 0.5 + rnd(-1.5, 1.5), Math.min(7, Math.abs(impact.y) * 0.35), impact.z * 0.5 + rnd(-1.5, 1.5));
  life.rd = new Ragdoll(avatarParticles(me.mir), v, me.mir, S.arm, 0.78);
  life.rd.kick(3, V3(rnd(-3, 3), rnd(0, 2), rnd(-3, 3)));
  life.rd.kick(6, V3(rnd(-4, 4), rnd(0, 4), rnd(-4, 4)));
  life.rd.kick(9, V3(rnd(-4, 4), rnd(0, 4), rnd(-4, 4)));
  life.state = 'ragdoll'; life.t = sec;
  hands.R.anchored = hands.L.anchored = false;
  releaseAll();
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
  releaseAll();
  if (life.lastHitBy && clock.elapsedTime - life.lastHitBy.t < 15) netSend({ t: 'kill', to: life.lastHitBy.id }); // whoever hit you gets the kill
  life.lastHitBy = null; life.strengthUntil = 0;
  playTap('major', at, 1);
  bloodBurst(at, 160, 1.4);
  const pts = avatarParticles(me.mir), v = V3(impact.x * 0.3, Math.min(3, Math.abs(impact.y) * 0.12), impact.z * 0.3);
  spawnCorpse(S.color, pts, v, life.sev, MM.on ? MTPL[MM.key] : null, MM.on ? MM_SCALE : 1);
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
  if (inHollowAt(camW.z) !== inHollow) setEnv(inHollowAt(camW.z));
  handleButtons(dt);
  if (life.state === 'dead') { life.t -= dt; if (life.t <= 0) respawnAlive(); return; }
  if (life.state === 'ragdoll') { ragdollTick(dt); return; }
  const offsets = V3(); let nOff = 0;
  for (const k of ['R', 'L']) {
    const h = hands[k];
    if (!h.grip) continue;
    if (h.hold) { h.anchored = false; continue; }
    handTarget(h, gripW);
    sdScene(gripW, 0.045);
    if (h.anchored) {
      if (SD.d > 0.03 || gripW.distanceTo(h.anchor) > 0.6) h.anchored = false;
      else { offsets.add(tmpV.subVectors(h.anchor, gripW)); nOff++; }
    } else if (SD.d < 0) {
      if (SD.col && SD.col.pad) { teleportTo(SD.col.pad); return; }
      if (SD.col && SD.col.portal) { usePortal(SD.col.portal); return; }
      h.anchored = true;
      h.anchor.copy(gripW).addScaledVector(SD.n, -SD.d); h.anchorN.copy(SD.n);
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
  if (nOff) { rig.position.addScaledVector(offsets, 1 / nOff); vel.set(0, 0, 0); hitBody = bodyCollide(dt); }
  else {
    if (wasAnchored && velHist.length) {
      const avg = V3(); velHist.forEach(v => avg.add(v)); avg.divideScalar(velHist.length).multiplyScalar(JUMP_MULT * (MM.on && MM.key === 'charcoal' ? 1.15 : 1));
      const cap = MAX_JUMP * scaleNow() / BASE_SCALE;
      if (avg.length() > cap) avg.setLength(cap);
      vel.copy(avg);
    }
    vel.y -= 9.8 * dt;
    vel.multiplyScalar(1 - 0.15 * dt);
    const n = Math.min(6, Math.max(1, Math.ceil(vel.length() * dt / 0.12))); // sub-steps so fast falls can't tunnel
    for (let k = 0; k < n; k++) {
      life.airVy = vel.y;
      rig.position.addScaledVector(vel, dt / n);
      if (bodyCollide(dt)) { hitBody = true; break; }
    }
  }
  wasAnchored = nOff > 0;
  const step = V3().subVectors(rig.position, prevRig).divideScalar(Math.max(dt, 0.005));
  if (nOff) { velHist.push(step); if (velHist.length > 6) velHist.shift(); } else velHist.length = 0;
  // fall damage: measured from the highest point since you last touched anything
  if (!(nOff || hitBody)) life.peak = Math.max(life.peak, rig.position.y);
  else {
    const drop = life.peak - rig.position.y;
    if (drop >= F20 && life.airVy < -8) { landImpact(drop, now); return; }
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
  updateHands(dt, now);
}
let snapReady = true;
const JUMP_MULT = 1.35, MAX_JUMP = 9.5;
function turn(a, drop) {
  camera.getWorldPosition(tmpV);
  rig.position.sub(tmpV).applyAxisAngle(Y, a).add(tmpV);
  rig.rotation.y += a;
  if (drop) for (const k in hands) hands[k].anchored = false;
}
function bodyCollide(dt = 0) {
  // Gorilla Tag body: there are no feet. A ball at your head and one at your chest; your hands hold you up,
  // so standing with your arms down puts your hands on the floor.
  rig.updateMatrixWorld(true);
  camera.getWorldPosition(tmpV3);
  const sc = scaleNow() / BASE_SCALE;
  let hit = false, ground = false;
  for (const [dy, r] of [[0, 0.11 * sc], [-0.27 * sc, 0.13 * sc]]) {
    for (let it = 0; it < 3; it++) {
      tmpV.set(tmpV3.x, tmpV3.y + dy, tmpV3.z);
      sdScene(tmpV, r);
      if (SD.d >= 0) break;
      if (SD.col && SD.col.portal) { usePortal(SD.col.portal); return true; }
      rig.position.addScaledVector(SD.n, -SD.d); tmpV3.addScaledVector(SD.n, -SD.d);
      const vn = vel.dot(SD.n); if (vn < 0) vel.addScaledVector(SD.n, -vn);
      if (SD.n.y > 0.55) ground = true;
      hit = true;
    }
  }
  if (ground && dt) { const f = Math.max(0, 1 - 7 * dt); vel.x *= f; vel.z *= f; } // grippy: you don't skate after landing
  if (rig.position.y < -40) { respawn(); life.peak = rig.position.y; }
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
  { t: 'slider', k: 'height', label: 'Height', min: 0.6, max: 1.4, fmt: pct },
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
  [['general', 'General', 60], ['faces', 'Expressions', 288], ['shop', 'Shop', 516], ['monster', 'Monster', 744]].forEach(([id, label, X]) => {
    rr(x, X, 128, 220, 66, 18);
    x.fillStyle = uiTab === id ? (id === 'monster' ? '#ff6a4a' : '#7fd36b') : (hv('tab:' + id) ? '#3d6b55' : id === 'monster' ? '#4a1f19' : '#22412f'); x.fill();
    x.fillStyle = uiTab === id ? '#0b1a0e' : '#fff'; x.font = 'bold 30px system-ui'; x.textAlign = 'center'; x.fillText(label, X + 110, 162);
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
  } else if (uiTab === 'shop') {
    drawShop(x, hv);
  } else if (uiTab === 'monster') {
    drawMonsterTab(x, hv);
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
function drawFlaskIcon(x, cx, cy, s) {
  x.save(); x.translate(cx, cy); x.scale(s, s);
  x.fillStyle = 'rgba(185,220,235,.35)'; x.strokeStyle = '#cfe6ef'; x.lineWidth = 3;
  x.beginPath(); x.moveTo(-12, -60); x.lineTo(12, -60); x.lineTo(12, -30); x.quadraticCurveTo(48, -10, 46, 30); x.quadraticCurveTo(44, 62, 0, 62); x.quadraticCurveTo(-44, 62, -46, 30); x.quadraticCurveTo(-48, -10, -12, -30); x.closePath(); x.fill(); x.stroke();
  x.fillStyle = '#ff2a2a'; x.beginPath(); x.moveTo(-40, 10); x.quadraticCurveTo(0, 0, 40, 10); x.quadraticCurveTo(42, 56, 0, 56); x.quadraticCurveTo(-42, 56, -40, 10); x.fill();
  x.fillStyle = '#76512f'; x.fillRect(-14, -74, 28, 18);
  x.restore();
}
function drawShop(x, hv) {
  const now = NOW_T;
  x.textAlign = 'left';
  rr(x, 60, 215, 434, 104, 22); x.fillStyle = '#2a1f0e'; x.fill();
  rr(x, 530, 215, 434, 104, 22); x.fillStyle = '#152230'; x.fill();
  x.fillStyle = '#ffb347'; x.font = 'bold 44px system-ui'; x.fillText('◆ ' + E.amb, 86, 262);
  x.font = '24px system-ui'; x.fillStyle = '#d9b98a'; x.fillText('Ambers  (max ' + AMBER_CAP.toLocaleString() + ')', 88, 300);
  x.fillStyle = '#8fd0ff'; x.font = 'bold 44px system-ui'; x.fillText('● ' + E.tok, 556, 262);
  x.font = '24px system-ui'; x.fillStyle = '#9fb9cf'; x.fillText('Tokens  (max ' + TOKEN_CAP.toLocaleString() + ')', 558, 300);
  x.fillStyle = '#e9f2ec'; x.font = 'bold 30px system-ui'; x.fillText('Daily reward: +10 Ambers', 60, 360);
  x.fillStyle = '#8fa89d'; x.font = '26px system-ui';
  const mid = new Date(); mid.setHours(24, 0, 0, 0); const left = Math.max(0, mid - new Date());
  x.fillText(E.daily === todayStr() ? 'Claimed today · next in ' + Math.floor(left / 3.6e6) + 'h ' + Math.floor(left % 3.6e6 / 6e4) + 'm' : 'Arrives when you play', 60, 396);
  x.fillStyle = '#e9f2ec'; x.font = 'bold 30px system-ui'; x.fillText('20 Tokens = 1 Amber', 60, 456);
  [['convert1', 'Convert 20', 470], ['convertAll', 'Convert all', 720]].forEach(([id, label, X]) => {
    rr(x, X, 424, 240, 64, 18); x.fillStyle = hv(id) ? '#3d6b55' : '#22412f'; x.fill();
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = 'bold 28px system-ui'; x.fillText(label, X + 120, 457); x.textAlign = 'left';
  });
  rr(x, 60, 516, 904, 440, 26); x.fillStyle = '#1d1414'; x.fill(); x.lineWidth = 3; x.strokeStyle = '#5a2a24'; x.stroke();
  drawFlaskIcon(x, 150, 640, 1.25);
  x.fillStyle = '#ff6a5a'; x.font = 'bold 44px system-ui'; x.fillText('Strength Flask', 250, 580);
  x.fillStyle = '#e6d6d2'; x.font = '25px system-ui';
  ['While grabbing someone you can rip off fingers,', 'hands, lower and upper arms, tear the torso or', 'head in half, and rip the head off. Lasts 5 min.', 'Grab it off your chest, pull the cork with your', 'other hand, then drink it all (spills don\'t count).']
    .forEach((t, i) => x.fillText(t, 250, 626 + i * 34));
  const own = E.perm ? 'You own it forever' : E.temp ? E.temp + ' single-use flask' + (E.temp > 1 ? 's' : '') : 'You have no flask';
  x.fillStyle = '#ffd37a'; x.font = 'bold 26px system-ui'; x.fillText(own, 250, 806);
  [['buyTemp', '1 use · ◆ 20', 90], ['buyPerm', E.perm ? 'Owned' : 'Forever · ◆ 100', 520]].forEach(([id, label, X]) => {
    rr(x, X, 840, 410, 84, 22); x.fillStyle = id === 'buyPerm' && E.perm ? '#2f3a33' : hv(id) ? '#8a2a22' : '#6a1f19'; x.fill();
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = 'bold 32px system-ui'; x.fillText(label, X + 205, 884); x.textAlign = 'left';
  });
  const st = (life.strengthUntil || 0) - now;
  x.fillStyle = st > 0 ? '#ff5b4a' : '#8fa89d'; x.font = 'bold 28px system-ui';
  x.fillText(st > 0 ? 'Strength active: ' + Math.floor(st / 60) + ':' + String(Math.floor(st % 60)).padStart(2, '0') + ' left' : 'Strength: off', 60, 1002);
  x.fillStyle = '#8fa89d'; x.font = '25px system-ui';
  x.fillText('Earn Tokens: 1 per bot you kill, 2 per player you kill.', 60, 1046);
  x.fillText('Bots are angry for 3 minutes after you punch or grab them.', 60, 1084);
}
function shopHit(px, py) {
  if (py > 424 && py < 488) { if (px > 470 && px < 710) return { id: 'convert1' }; if (px > 720 && px < 960) return { id: 'convertAll' }; }
  if (py > 840 && py < 924) { if (px > 90 && px < 500) return { id: 'buyTemp' }; if (px > 520 && px < 930) return { id: 'buyPerm' }; }
  return null;
}
function uiHit(px, py) {
  if (px > 834 && px < 964 && py > 36 && py < 108) return { id: 'close' };
  if (py > 128 && py < 194 && px > 60 && px < 964) return { id: 'tab:' + ['general', 'faces', 'shop', 'monster'][clamp(Math.floor((px - 60) / 228), 0, 3)] };
  if (uiTab === 'shop') return shopHit(px, py);
  if (uiTab === 'monster') return monHit(px, py);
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
  if (typeof hit.id === 'string' && hit.id.startsWith('tab:')) { uiTab = hit.id.slice(4); uiDirty = true; return; }
  if (hit.id === 'convert1') return convertTokens(false);
  if (hit.id === 'convertAll') return convertTokens(true);
  if (hit.id === 'buyTemp') return buyFlask(false);
  if (hit.id === 'buyPerm') return buyFlask(true);
  if (typeof hit.id === 'string' && hit.id.startsWith('mon:')) { buyMonster(hit.id.slice(4)); uiDirty = true; return; }
  if (hit.id === 'mmStart') return startMonsterMode();
  if (hit.id === 'mmStop') return endMonsterMode();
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
  if (k === 'color' && me.fp) { setFur(me.fp, S.color); setFur(me.mir, S.color); me.fp.color = me.mir.color = S.color; }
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
    const mk = typeof d.mk === 'string' && MTPL[d.mk] ? d.mk : '';
    if ((r.mk || '') !== mk) { // they became a monster (or went back to being a monkey)
      scene.remove(r.av.group); r.av = makeAvatar(mk ? MTPL[mk] : TPL, col, 0); r.av.scale = mk ? MM_SCALE : 1; scene.add(r.av.group); r.mk = mk; r.color = null;
    }
    if (r.name !== nm || r.color !== col) { r.name = nm; r.color = col; r.tag.userData.draw(nm, col); setFur(r.av, col); }
  } else if (d.t === 'hurt') {
    const p = arr3(d.p); if (!p) return;
    const r = remotes.get(d.id), dmg = clamp(+d.d || 0, 0, 100);
    bloodBurst(p, dmg); playTap('wound', p, 0.9);
    if (r && (d.h === 'R' || d.h === 'L') && !r.av.sev[d.h]) {
      r.av.color = r.color; spawnPiece(buildPiece(r.av, 'hand', d.h, 0), V3(rnd(-2.5, 2.5), rnd(2, 4.5), rnd(-2.5, 2.5)));
      setSevered(r.av, d.h, true); addBleed(capOf(r.av, 'hand', d.h), { artery: true, strength: 1.2 }); playTap('limb', p, 1);
    }
    if (r && dmg >= 70 && dmg < 100) addBleed(r.av.nose, { strength: 0.6, life: 20 });
  } else if (d.t === 'punch') {
    if (d.to !== Net.id) return;
    const v = arr3(d.v) || V3(); if (v.length() > 6) v.setLength(6);
    hurtPlayer(clamp(Math.round(+d.d || 0), 0, 30), v, d.id, arr3(d.p));
  } else if (d.t === 'kill') {
    if (d.to !== Net.id) return;
    const r = remotes.get(d.id);
    addTokens(2, '+2 Tokens  (killed ' + (r && r.name ? r.name : 'a player') + ')');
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
  netSend({ t: 's', n: S.name, c: S.color, a: r3(armVis() / me.mir.scale), mk: MM.on ? MM.key : '', h: p7(tmpV, tmpQ), r: p7(hands.R.p, hands.R.q), l: p7(hands.L.p, hands.L.q),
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
    c.arm = clamp(+s.a || 1, 0.45, 1.6);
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
loadFlask();
(async () => {
  try {
    setLoad('Loading your rig…');
    const buf = await fetchProgress(ASSETS.rig, v => { PROG.rig = v * 0.9; setLoad('Loading your rig… ' + Math.round(v * 100) + '%'); }, 2300000);
    const tpl = await buildTemplate(parseGLB(buf));
    me.fp = makeAvatar(tpl, S.color, 5, true);   // what you see: arms + body, head hidden
    me.fp.by.Head.scale.setScalar(0.001); me.fp.headHidden = true;
    me.mir = makeAvatar(tpl, S.color, 3);  // full body, only shown in the mirror
    scene.add(me.fp.group, me.mir.group);
    TPL = tpl; PROG.rig = 1;               // only mark ready once both avatars exist
    (async () => { // the Hollow's monsters load in the background while you play
      for (const k of Object.keys(ASSETS.monsters)) {
        try { const r = await fetch(ASSETS.monsters[k]); if (!r.ok) throw new Error(r.status); MTPL[k] = await buildTemplate(parseGLB(await r.arrayBuffer())); }
        catch (e) { console.warn('monster', k, e); }
      }
    })();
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
    me.fp.headHidden = true;
    respawnAlive();
    makeBots(); dailyCheck(); flaskReady();
  }
}

if (/debug/.test(location.search)) window.__gora = { life, landImpact, teleportTo, LEDGES, corpses, pieces, emitters, BLOOD, LIQUID, splatSets, remotes, me, rig, vel, S, bots, hands, E, FL, ripOff, tryGrab, releaseHold, buyFlask, convertTokens, addTokens, hurtBot, killBot, botToRagdoll, updateFlask, finishFlask, strong, hurtPlayer, terrainH, ARENA, shocks, colliders, colliders2, releaseAll, punchWith, CAMP, MTPL, usePortal, MM, buyMonster, startMonsterMode, endMonsterMode, env: () => ({ inHollow, fogFar: scene.fog.far }) };
// ---------- main loop ----------
const clock = new T.Clock();
let wristT = 0;
renderer.setAnimationLoop((time, frame) => {
  const dt = Math.min(0.05, clock.getDelta()), now = clock.elapsedTime;
  NOW_T = now;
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
    poseAvatar(me.fp, hp, hq, hands, cur, expr, armVis() / me.fp.scale, dt);
    poseAvatar(me.mir, hp, hq, hands, cur, expr, armVis() / me.mir.scale, dt);
  } else if (life.state === 'ragdoll') {
    poseFromParticles(me.fp, life.rd.p, S.arm, PAIN_FACE, dt);
    poseFromParticles(me.mir, life.rd.p, S.arm, PAIN_FACE, dt);
  }
  updateBots(dt, now);
  updateMonsterMode(dt, now);
  updateHollowFx(dt, now);
  updateGore(dt);
  updateFlask(dt, now);
  updateToasts(dt);
  updateOverlay(dt);
  updateUI();
  if (strong(now) || uiOpen) { wristT -= dt; if (wristT <= 0) { wristT = 1; drawWrist(); if (uiOpen && (uiTab === 'shop' || uiTab === 'monster')) uiDirty = true; } }
  netTick(dt);
  updateRemotes(dt);
  updateListener();
  renderer.render(scene, camera);
});
}
})();
