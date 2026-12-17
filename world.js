/* ============================================================================
   Matthew Vandenberg, scroll-world (real-time Three.js edition)
   One continuous camera flight through a miniature neon "tech-noir" world.
   Scroll scrubs the camera along a spline: desk → server hall → services
   district → workshop → ServiceNow atrium → Rutgers quad → rooftop finale.
   Desktop explores with the cursor (hover cards, torch, parallax, bloom);
   touch gets a guided tour (the spotlight card names whatever you are passing,
   drag sideways to look around). Only the product logos in logos/ are loaded.
   ========================================================================== */
import * as THREE from 'three';
import { EffectComposer } from './lib/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './lib/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './lib/postprocessing/OutputPass.js';

/* ----------------------------------------------------------- palette / copy */
/* Three signal colours on true black, plus scarlet for Rutgers only. Anything
   more colourful is a product logo. Keep it that way: near-identical shades
   next to each other read as banding on OLED screens. */
const C = {
  bg: 0x000000, ink: 0xf4f4f5,
  mint: 0x4ade80,   // alive, running, primary accent
  ice: 0x7dd3fc,    // secondary accent
  amber: 0xffb454,  // asleep, warm windows, workshop
  red: 0xf87171,    // campus only
  deep: 0x08090a, wall: 0x191b1d, prop: 0x2e3235, trim: 0x5b6166,
};

const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;

const SECTIONS = [
  { id: 'hero', label: 'Hi', weight: 1.4, linger: 0.25, accent: '#4ade80',
    eyebrow: 'Hi, I’m', title: 'Matthew Vandenberg.',
    body: 'Software engineer at ServiceNow, technology & automation aficionado.',
    tags: ['Engineer', 'Homelabber', 'Maker'],
    focus: coarse ? [5.9, 3.9, -14] : [4.2, 3.7, -14], fs: 1 },
  { id: 'rack', label: 'Homelab', weight: 1.8, linger: 0.45, accent: '#4ade80',
    eyebrow: 'The homelab', title: 'It starts in the rack, aka a small Dell Optiplex.',
    body: 'A Proxmox host running my whole digital life: 20 VMs and containers, all self-hosted. Hover a cabinet.',
    tags: ['Proxmox', '20+ services', 'Self-hosted'],
    link: { href: 'https://homepage.mattvandenberg.com', label: 'Watch it all run live ↗' } },
  { id: 'services', label: 'Services', weight: 1.9, linger: 0.5, accent: '#7dd3fc',
    eyebrow: 'Always running', title: 'A city of services.',
    body: 'Home Assistant, Jellyfin, a modded Minecraft server, the *arr stack, Pocket ID, Uptime Kuma, Mealie, a family tree, and more.',
    tags: ['Home Assistant', 'Jellyfin', 'Minecraft'] },
  { id: 'workshop', label: 'Projects', weight: 1.6, linger: 0.4, accent: '#ffb454',
    eyebrow: 'Built by hand', title: 'The workshop never sleeps.',
    body: 'From an apartment visitor board to an automated music queue system, a dozen projects and counting.',
    tags: ['Racing Dashboard', 'Astrophotography', 'Partyfy'],
    focus: [-1.2, 2.4, -200], fs: 0.6 },
  { id: 'work', label: 'Work', weight: 1.3, linger: 0.25, accent: '#7dd3fc',
    eyebrow: 'Work', title: 'Engineering at ServiceNow.',
    body: 'Platform Security: crypto operations for one of the world’s largest cloud platforms.',
    tags: ['Platform Security', 'Java', 'JavaScript'] },
  { id: 'campus', label: 'Education', weight: 1.3, linger: 0.25, accent: '#f87171',
    eyebrow: 'Education', title: 'Forged at Rutgers.',
    body: 'Computer science, Hack4Impact frontend engineering director, and a habit of shipping.',
    tags: ['Rutgers', 'Hack4Impact'],
    focus: [-16, 18, -351], fs: 0.4 },
  { id: 'finale', label: 'Say hi', weight: 1.8, linger: 0.45, accent: '#4ade80',
    eyebrow: 'Say hi', title: 'Let’s build something.',
    body: 'The lab door is always open. Catch one of the satellites orbiting the beacon.',
    tags: [],
    focus: [0, 30.5, -400], fs: 0.9 },
];

/* ------------------------------------------------------------------- setup */
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = () => coarse || innerWidth <= 860;

if (coarse) {
  SECTIONS[1].body = 'A Proxmox host running my whole digital life: 20 VMs and containers, all self-hosted. Keep scrolling to meet them.';
  SECTIONS[6].body = 'The lab door is always open. Tap a badge to reach me.';
}

const canvas = document.getElementById('gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: isMobile(), powerPreference: 'high-performance' });
} catch (e) { staticFallback(); throw e; }
let dpr = Math.min(devicePixelRatio, 2);   // lowered at runtime if frames run long
renderer.setPixelRatio(dpr);
function viewSize() {
  const r = canvas.getBoundingClientRect();
  return { w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)) };
}

// iOS: no CSS unit reliably spans the viewport through the URL-bar collapse
// (apple.com sizes its full-bleed units from JS too). Pin the canvas to the
// tallest viewport seen, it extends under the bar / home indicator, so the
// bottom edge never shows. Re-checked every frame; buffer syncs after settle.
let settleT = 0, vpHwm = 0;
function scheduleBufferSync() { clearTimeout(settleT); settleT = setTimeout(applyResize, 300); }
function fitCanvasHeight() {
  const h = Math.max(innerHeight, window.visualViewport ? visualViewport.height : 0);
  if (h <= vpHwm) return;
  vpHwm = h;
  canvas.style.height = `calc(max(100lvh, ${h}px) + env(safe-area-inset-bottom, 0px))`;
  scheduleBufferSync();
}
if (coarse) fitCanvasHeight();
// Portrait: pick the vertical FOV that keeps a ~58° horizontal field (a fixed
// vertical FOV reads hugely zoomed-in at phone aspect ratios), clamped to 96.
const fovFor = (w, h) => {
  const a = w / h;
  if (a >= 0.9) return 62;
  const v = 2 * Math.atan(Math.tan((29 * Math.PI) / 180) / a) * (180 / Math.PI);
  return Math.min(96, Math.max(70, v));
};
let { w: VW, h: VH } = viewSize();
renderer.setSize(VW, VH, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color(C.bg);
scene.fog = new THREE.Fog(C.bg, 8, 120);

const camera = new THREE.PerspectiveCamera(fovFor(VW, VH), VW / VH, 0.1, 900);
// Portrait: the copy owns the bottom of the screen, so slide the picture up
// and keep each room's showpiece above the text.
function frameView() {
  if (VW / VH < 0.9) camera.setViewOffset(VW, VH, 0, Math.round(VH * 0.11), VW, VH);
  else camera.clearViewOffset();
}
frameView();

scene.add(new THREE.AmbientLight(0xd4dfe2, 1.9));
const sun = new THREE.DirectionalLight(0xeaf6ff, 1.3);
sun.position.set(0.4, 1, 0.25);
scene.add(sun);
const headlight = new THREE.PointLight(0xe6f4ee, 42, 30, 1.6);
scene.add(headlight);

let composer = null;
if (!isMobile()) {
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(VW * dpr, VH * dpr,
    { type: THREE.HalfFloatType, samples: 4 }));
  composer.setPixelRatio(dpr); composer.setSize(VW, VH);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(VW, VH), 0.42, 0.4, 0.8));
  // Dither the final 8-bit write (triangular noise, about one step) so dark
  // gradients never resolve into visible bands.
  const out = new OutputPass();
  out.material.fragmentShader = out.material.fragmentShader.replace(/}\s*$/, `
    float n1 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float n2 = fract(52.9829189 * fract(dot(gl_FragCoord.yx + 47.0, vec2(0.06711056, 0.00583715))));
    gl_FragColor.rgb += (n1 + n2 - 1.0) / 255.0;
  }`);
  composer.addPass(out);
}

/* ----------------------------------------------------------------- helpers */
const lam = (color, opt = {}) => new THREE.MeshLambertMaterial({ color, dithering: !composer, ...opt });
const glow = (color, intensity = 1) =>
  new THREE.MeshLambertMaterial({ color: 0x111111, emissive: color, emissiveIntensity: intensity, dithering: !composer });

function box(w, h, d, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (parent) parent.add(m);
  return m;
}

/* Flickering light-point clouds (LEDs, windows, string lights, stars, city).
   Twinkle runs on the GPU; ignores fog on purpose so distant lights read. */
const ledUniforms = { uTime: { value: 0 }, uPx: { value: VH } };
const ledMaterial = new THREE.ShaderMaterial({
  uniforms: ledUniforms,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `
    attribute float aPhase; attribute float aSize; attribute vec3 aColor;
    varying vec3 vColor; varying float vPhase; varying float vNear;
    uniform float uTime; uniform float uPx;
    void main(){
      vColor = aColor; vPhase = aPhase;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      float tw = 0.72 + 0.28 * sin(uTime * (1.0 + fract(aPhase * 7.31) * 3.0) + aPhase * 6.2831);
      float dist = max(1.0, -mv.z);
      gl_PointSize = min(aSize * uPx * 0.0016 * tw * (300.0 / dist), aSize * 22.0);
      vNear = smoothstep(1.2, 4.0, dist);
      gl_Position = projectionMatrix * mv;
      // pull the depth toward the eye so a wall behind never slices the dot
      vec4 near = projectionMatrix * vec4(mv.xy, mv.z + min(0.5, dist * 0.1), 1.0);
      gl_Position.z = near.z / near.w * gl_Position.w;
    }`,
  fragmentShader: `
    varying vec3 vColor; varying float vPhase; varying float vNear;
    uniform float uTime;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.12, d) * vNear;
      float b = 0.8 + 0.2 * sin(uTime * 2.0 + vPhase * 40.0);
      gl_FragColor = vec4(vColor * b, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

function lights(pts, parent) { // pts: [{p:[x,y,z], c:0x..., s:size}]
  const n = pts.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3),
        ph = new Float32Array(n), sz = new Float32Array(n);
  const tc = new THREE.Color();
  pts.forEach((q, i) => {
    pos.set(q.p, i * 3);
    tc.set(q.c); col.set([tc.r, tc.g, tc.b], i * 3);
    ph[i] = Math.random(); sz[i] = q.s;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  const p = new THREE.Points(g, ledMaterial);
  if (parent) parent.add(p);
  return p;
}

function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
/* weighted light palettes */
const MIX_RACK = [C.mint, C.mint, C.mint, C.mint, C.ice];
const MIX_CITY = [C.mint, C.mint, C.amber, C.amber, C.ice];
const MIX_FEST = [C.amber, C.amber, C.mint];

function scopeTexture() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 96;
  const cx = cv.getContext('2d');
  cx.fillStyle = '#06110a'; cx.fillRect(0, 0, 128, 96);
  cx.strokeStyle = '#4ade80'; cx.lineWidth = 2.5; cx.beginPath();
  for (let x = 0; x <= 128; x++) cx.lineTo(x, 48 + Math.sin(x / 9) * 26);
  cx.stroke();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/* ------------------------------------------------------------ hotspots ---- */
const hotspots = [];   // { mesh, edges, info:{title, body, accent, href}, room }
const rayTargets = [];
let currentRoom = null;  // set while building rooms
function hot(parent, pos, size, info) {
  const acc = info.accent || C.mint;
  const m = new THREE.Mesh(new THREE.BoxGeometry(...size),
    new THREE.MeshBasicMaterial({ color: acc, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending }));
  m.position.set(...pos);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry),
    new THREE.LineBasicMaterial({ color: acc, transparent: true, opacity: 0.85 }));
  edges.visible = false; m.add(edges);
  parent.add(m);
  const h = { mesh: m, edges, info, room: currentRoom };
  m.userData.h = h;
  hotspots.push(h); rayTargets.push(m);
  return h;
}

/* Room shell: floor + side walls + ceiling + far wall with a centered doorway. */
function shell(g, w, h, d, { door = true, doorGlow = true, doorAcc = C.mint, ceil = true } = {}) {
  const wall = lam(C.wall), floor = lam(C.wall), hw = w / 2;
  box(w, 0.3, d, floor, 0, -0.15, -d / 2, g);
  box(0.3, h, d, wall, -hw, h / 2, -d / 2, g);
  box(0.3, h, d, wall, hw, h / 2, -d / 2, g);
  if (ceil) box(w, 0.3, d, lam(C.wall), 0, h + 0.15, -d / 2, g);
  if (door) {
    const dw = 4, dh = 5.4, side = (w - dw) / 2;
    box(side, h, 0.3, wall, -(dw / 2 + side / 2), h / 2, -d, g);
    box(side, h, 0.3, wall, dw / 2 + side / 2, h / 2, -d, g);
    box(dw, h - dh, 0.3, wall, 0, dh + (h - dh) / 2, -d, g);
    if (doorGlow) {
      box(0.18, dh, 0.35, glow(doorAcc, 1.0), -dw / 2, dh / 2, -d, g);
      box(0.18, dh, 0.35, glow(doorAcc, 1.0), dw / 2, dh / 2, -d, g);
      box(dw, 0.18, 0.35, glow(doorAcc, 1.0), 0, dh, -d, g);
    }
  } else {
    box(w, h, 0.3, wall, 0, h / 2, -d, g);
  }
  return g;
}

/* Short glowing corridor between rooms, tinted with the NEXT scene's accent. */
function corridor(zStart, len = 8, acc = C.mint) {
  const g = new THREE.Group(); g.position.z = zStart;
  shell(g, 6, 6.2, len, { doorGlow: false, door: true });
  box(0.14, 0.06, len, glow(acc, 1.1), -2.4, 0.05, -len / 2, g);
  box(0.14, 0.06, len, glow(acc, 1.1), 2.4, 0.05, -len / 2, g);
  scene.add(g);
  return g;
}

/* ------------------------------------------------------------ scene: rooms */
const rooms = []; // {group, zmin, zmax, margin}
function room(zmin, zmax, build, margin = 60) {
  const g = new THREE.Group();
  currentRoom = g;
  build(g);
  currentRoom = null;
  scene.add(g);
  rooms.push({ group: g, zmin, zmax, margin });
  return g;
}

/* The fleet: [name, logo in logos/ or an emoji, description, running, Proxmox id].
   Every entry is a real guest and gets a cabinet. `running` is only the starting
   value, live/status.json takes over within seconds. */
const FLEET = [
  ['Home Assistant', 'home-assistant', 'VM: runs the whole smart home, lights to locks.', 1, 101],
  ['ubuntu-docker', 'docker', 'VM: Portainer and a fleet of containers.', 1, 108],
  ['arr-stack', 'sonarr', 'VM: the *arr suite, an automated media pipeline.', 1, 118],
  ['Jellyfin', 'jellyfin', 'LXC: self-hosted streaming, my own Netflix.', 1, 111],
  ['Minecraft', 'minecraft', 'LXC: a modded world that stays up even when I log off.', 1, 100],
  ['Uptime Kuma', 'uptime-kuma', 'LXC: watches everything else on this wall.', 1, 110],
  ['Homepage', 'homepage', 'LXC: the lab’s dashboard and front door.', 1, 112],
  ['webserver', 'apache', 'LXC: may literally be serving you this page right now.', 1, 106],
  ['Pocket ID', 'pocket-id', 'LXC: passkey single sign-on for the whole lab.', 1, 117],
  ['Mealie', 'mealie', 'LXC: recipes, self-hosted.', 1, 121],
  ['Gramps Web', 'gramps', 'LXC: the family tree, open to the whole family.', 1, 115],
  ['Training calendar', 'radicale', 'LXC: workouts on a self-hosted calendar, synced to my phone.', 1, 113],
  ['Neolink', 'reolink', 'LXC: translates the cameras into something Home Assistant understands.', 1, 122],
  ['SMB', 'samba-server', 'LXC: network file shares.', 1, 102],
  ['visitor-board', '👋🏻', 'LXC: a little guestbook display.', 1, 120],
  ['lubuntu', 'lubuntu-linux', 'VM: a spare desktop living in the rack.', 1, 116],
  ['ubuntu', 'ubuntu-linux', 'LXC: general-purpose sandbox.', 1, 126],
];
// sleepers get woven between the running cabinets
const SLEEPERS = [
  ['Jumbotron', '🏟️', 'LXC: scoreboard frontend.', 0, 107],
  ['GitHub runner', 'github-light', 'LXC: CI on demand.', 0, 123],
  ['Windows 11 lab', 'windows-11', 'VM: hibernates when idle, wakes when I remote in.', 0, 130],
];
SLEEPERS.forEach((slp, k) => FLEET.splice(3 + k * 4, 0, slp));

/* ------------------------------------------------------- logos and signs -- */
const VER = new URL(import.meta.url).search;   // deploy version, so logos never go stale
const isEmoji = (icon) => !/^[a-z0-9-]+$/.test(icon);
const iconHTML = (icon) => !icon ? '' : isEmoji(icon)
  ? `<span class="ico">${icon}</span>` : `<img class="ico" src="logos/${icon}.webp${VER}" alt="" />`;
const iconCache = {};
function withIcon(icon, draw) {
  const img = iconCache[icon] ||= Object.assign(new Image(), { src: `logos/${icon}.webp${VER}` });
  if (img.complete && img.naturalWidth) draw(img);
  else img.addEventListener('load', () => draw(img), { once: true });
}
function canvasTex(w, h) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { cx: cv.getContext('2d'), t };
}
function drawIcon(cx, t, icon, x, y, size, on = 1) {
  const paint = (put) => {
    cx.save(); cx.globalAlpha = on ? 1 : 0.4; put(); cx.restore(); t.needsUpdate = true;
  };
  if (isEmoji(icon)) paint(() => {
    cx.font = `${size * 0.8}px system-ui, sans-serif`; cx.fillStyle = '#fff';
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillText(icon, x + size / 2, y + size / 2);
  });
  else withIcon(icon, (img) => paint(() => cx.drawImage(img, x, y, size, size)));
}
/* Hanging sign: logo over name. Mint edge means running, amber means asleep. */
function sign(parent, name, icon, on, x, y, z, w, id) {
  const { cx, t } = canvasTex(256, 320);
  const paint = (on) => {
    const acc = on ? '#4ade80' : '#ffb454';
    cx.clearRect(0, 0, 256, 320);
    cx.beginPath();
    if (cx.roundRect) cx.roundRect(5, 5, 246, 310, 26); else cx.rect(5, 5, 246, 310);
    cx.fillStyle = '#050606'; cx.fill();
    cx.lineWidth = 5; cx.strokeStyle = acc; cx.stroke();
    let px = 34;
    do cx.font = `600 ${px}px Inter, system-ui, sans-serif`; while (cx.measureText(name).width > 218 && --px > 18);
    cx.fillStyle = on ? '#f4f4f5' : acc; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillText(name, 128, 268);
    drawIcon(cx, t, icon, 48, 46, 160, on);
    t.needsUpdate = true;
  };
  paint(on);
  if (id) onFleetChange.push((changed) => { if (changed.has(id)) paint(changed.get(id)); });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 1.25),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, color: 0xc8c8c8 }));
  m.position.set(x, y, z); parent.add(m);
  return m;
}

/* ------------------------------------------------------------- live stats --
   The Proxmox host writes live/status.json every 5 seconds (server/ in the
   repo). It is one static file, so every visitor sees the same numbers and no
   request ever reaches Proxmox. No file, or an old one: the site simply shows
   no numbers. Shape: { t, host: {cpu, mem, max, up}, g: {id: [on, cpu%, MB, maxMB]} } */
const onFleetChange = [];      // called with Map(id -> running) when a guest flips
const meters = [];
let live = null, liveAt = -1e9, liveDrawn = 0;
const pctText = (v) => (v < 9.95 ? v.toFixed(1) : Math.round(v)) + '%';
const memText = (mb) => mb < 1000 ? `${Math.round(mb)} MB` : `${(mb / 1024).toFixed(2)} GB`;
const capText = (mb) => mb < 1000 ? `${mb} MB` : `${Math.round(mb / 1024)} GB`;

/* Plate under a sign: CPU and RAM bars that glide to each new reading. */
function meter(parent, id, x, y, z, w) {
  const { cx, t } = canvasTex(256, 104);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 104 / 256),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, color: 0xc8c8c8 }));
  m.position.set(x, y, z); m.visible = false; parent.add(m);
  const room = currentRoom, from = [0, 0], now = [0, 0];
  meters.push({
    room,
    next() { from[0] = now[0]; from[1] = now[1]; },
    draw(k) {                   // k: 0 to 1 through the glide
      const g = live?.g[id];
      m.visible = !!(g && g[0]);
      if (!m.visible) return;
      now[0] = from[0] + (g[1] - from[0]) * k; now[1] = from[1] + (g[2] - from[1]) * k;
      cx.clearRect(0, 0, 256, 104);
      cx.beginPath();
      if (cx.roundRect) cx.roundRect(3, 3, 250, 98, 16); else cx.rect(3, 3, 250, 98);
      cx.fillStyle = '#050606'; cx.fill();
      cx.lineWidth = 3; cx.strokeStyle = `rgba(74,222,128,${0.95 - 0.6 * k})`; cx.stroke();
      [['CPU', now[0] / 100, pctText(now[0]), '#4ade80'], ['RAM', now[1] / g[3], memText(now[1]), '#7dd3fc']]
        .forEach(([label, part, text, col], r) => {
          const y0 = 30 + r * 40;
          cx.textBaseline = 'middle'; cx.font = '700 23px Inter, system-ui, sans-serif';
          cx.textAlign = 'left'; cx.fillStyle = '#a1a1aa'; cx.fillText(label, 16, y0);
          cx.textAlign = 'right'; cx.fillStyle = '#f4f4f5'; cx.fillText(text, 242, y0);
          cx.fillStyle = '#2e3235'; cx.fillRect(16, y0 + 14, 226, 6);
          cx.fillStyle = col; cx.fillRect(16, y0 + 14, Math.max(3, 226 * Math.min(1, part)), 6);
        });
      t.needsUpdate = true;
    },
  });
}
function liveHTML(id) {
  const g = live?.g[id];
  if (!g) return '';
  return g[0]
    ? `<p class="live" data-id="${id}"><i></i>CPU ${pctText(g[1])}, RAM ${memText(g[2])} of ${capText(g[3])}</p>`
    : `<p class="live off" data-id="${id}"><i></i>Asleep right now</p>`;
}
function showLive() {
  const changed = new Map();
  if (live) for (const f of FLEET) {
    const g = live.g[f[4]];
    if (g && !!g[0] !== !!f[3]) { f[3] = g[0]; changed.set(f[4], g[0]); }
  }
  if (changed.size) {
    for (const fn of onFleetChange) fn(changed);
    for (const h of hotspots) if (changed.has(h.info.id) && h.room) h.info.accent = changed.get(h.info.id) ? C.mint : C.amber;
  }
  for (const m of meters) m.next();
  liveAt = performance.now();
  const host = document.querySelector('.live.host');
  host.hidden = !live;
  if (live) host.innerHTML = `<i></i>Live: ${live.host.up} running, CPU ${pctText(live.host.cpu)}, RAM ${Math.round(live.host.mem)} of ${live.host.max} GB`;
  for (const el of document.querySelectorAll('#tip, #spot')) {   // whichever card is open
    const line = el.querySelector('.live');
    if (line) line.outerHTML = liveHTML(+line.dataset.id);
    else if (hovered?.info.id) el.querySelector('p')?.insertAdjacentHTML('afterend', liveHTML(hovered.info.id));
  }
  for (const el of document.querySelectorAll('.live:not(.off)')) {
    el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
  }
}
async function pollLive() {
  if (document.hidden) return;
  let next = null;
  try {
    const res = await fetch(`live/status.json?t=${Math.floor(Date.now() / 5000)}`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    const data = res.ok ? await res.json() : null;
    const served = Date.parse(res.headers.get('date')) / 1000;   // server clock, not the visitor's
    if (data?.g && !(served - data.t > 45)) next = data;
  } catch { /* offline or mid-deploy: fall through and hide the numbers */ }
  if (next && live && next.t === live.t) return;
  live = next; showLive();
}
function startLive() {
  pollLive(); setInterval(pollLive, 5000);
  document.addEventListener('visibilitychange', pollLive);
}
/* Redraw the plates only while they glide, and only when someone can see them. */
function liveTick(now) {
  const k = Math.min(1, (now - liveAt) / 900);
  if (liveDrawn === liveAt || (k < 1 && now - (liveTick.last || 0) < 32)) return;
  liveTick.last = now;
  const seen = meters.length && meters[0].room.visible;
  if (!seen && k < 1) return;
  for (const m of meters) m.draw(1 - (1 - k) ** 3);
  if (k === 1) liveDrawn = liveAt;
}

/* Plate for the social satellites: a logo, or a plain glyph for email. */
function badgeTexture(icon) {
  const { cx, t } = canvasTex(192, 192);
  cx.beginPath();
  if (cx.roundRect) cx.roundRect(8, 8, 176, 176, 42); else cx.rect(8, 8, 176, 176);
  cx.fillStyle = '#050606'; cx.fill();
  cx.lineWidth = 6; cx.strokeStyle = '#4ade80'; cx.stroke();
  if (icon === '@') {
    cx.fillStyle = '#f4f4f5'; cx.font = '700 96px Inter, system-ui, sans-serif';
    cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText('@', 96, 94);
  } else drawIcon(cx, t, icon, 42, 42, 108);
  return t;
}

/* Beacon: dark core, bright rim, so it reads as a sphere and not a disc. */
const orbMaterial = () => new THREE.ShaderMaterial({
  uniforms: { c: { value: new THREE.Color(C.mint) } },
  vertexShader: `varying vec3 vN; varying vec3 vV;
    void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 c; varying vec3 vN; varying vec3 vV;
    void main(){ float f = pow(1.0 - max(0.0, dot(normalize(vN), normalize(vV))), 1.6);
      gl_FragColor = vec4(c * (0.1 + 1.3 * f), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
function haloTexture() {
  const { cx, t } = canvasTex(256, 256);
  const g = cx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,.6)'); g.addColorStop(0.4, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = g; cx.fillRect(0, 0, 256, 256);
  return t;
}

/* ------------------------------------------------------- monitor pictures -- */
const MONO = 'ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
function textScreen(w, h, px, lines) {   // lines: [[colour, text], ...] per row
  const { cx, t } = canvasTex(w, h);
  cx.fillStyle = '#000'; cx.fillRect(0, 0, w, h);
  cx.font = `600 ${px}px ${MONO}`; cx.textBaseline = 'top';
  lines.forEach((row, i) => {
    let x = px;
    for (const [col, txt] of row) { cx.fillStyle = col; cx.fillText(txt, x, px + i * px * 1.55); x += cx.measureText(txt).width; }
  });
  return t;
}
const _m = '#4ade80', _i = '#7dd3fc', _a = '#ffb454', _w = '#f4f4f5', _d = '#71717a';
const editorScreen = () => textScreen(1024, 576, 26, [
  [[_d, '// world.js, the site you are flying through']],
  [[_i, 'const '], [_w, 'scene = '], [_i, 'new '], [_m, 'THREE.Scene'], [_w, '();']],
  [],
  [[_i, 'for '], [_w, '('], [_i, 'const '], [_w, '[name, icon] '], [_i, 'of '], [_w, 'FLEET) {']],
  [[_w, '  rack.'], [_m, 'add'], [_w, '('], [_m, 'cabinet'], [_w, '(name));']],
  [[_w, '  rack.'], [_m, 'add'], [_w, '('], [_m, 'sign'], [_w, '(icon, '], [_a, "'running'"], [_w, '));']],
  [[_w, '}']],
  [],
  [[_i, 'function '], [_m, 'frame'], [_w, '(now) {']],
  [[_w, '  camera.'], [_m, 'follow'], [_w, '(scroll);']],
  [[_w, '  renderer.'], [_m, 'render'], [_w, '(scene, camera);']],
  [[_w, '}']],
]);
const terminalScreen = () => textScreen(432, 768, 23, [
  [[_m, '~ $ '], [_w, './deploy.sh']],
  [[_d, 'pushed to GitHub']],
  [[_d, 'deployed world.js']],
  [[_m, 'live']],
  [],
  [[_m, '~ $ '], [_w, 'pct list']],
  ...FLEET.slice(0, 13).map(([n, , , on]) => [[on ? _m : _a, on ? '● ' : '○ '], [_w, n]]),
  [[_m, '~ $ '], [_w, '▊']],
]);
function dashboardScreen() {
  const W = 1024, H = 576, { cx, t } = canvasTex(W, H);
  const paint = () => {
    cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
    const up = FLEET.filter((f) => f[3]).length;
    cx.textBaseline = 'middle'; cx.textAlign = 'left'; cx.font = '700 40px Inter, system-ui, sans-serif';
    cx.fillStyle = _w; cx.fillText('Homelab', 44, 58);
    cx.textAlign = 'right'; cx.font = '600 30px Inter, system-ui, sans-serif';
    cx.fillStyle = _m; cx.fillText(`${up} up`, W - 210, 58);
    cx.fillStyle = _a; cx.fillText(`${FLEET.length - up} asleep`, W - 44, 58);
    FLEET.forEach(([, icon, , on], k) =>
      drawIcon(cx, t, icon, 52 + (k % 8) * 118, 122 + Math.floor(k / 8) * 148, 92, on));
    t.needsUpdate = true;
  };
  paint(); onFleetChange.push(paint);
  return t;
}

/* 1. HERO: developer command center -------------------------------------- */
room(8, -34, (g) => {
  const R = new THREE.Group(); R.position.z = 0; g.add(R);
  shell(R, 24, 10, 26);

  // My actual desk: 32" OLED in front, 27" landscape above it, 27" portrait to
  // the right, and the PC on the right arm of the L. Panels are to scale
  // (0.12 units per inch).
  const desk = new THREE.Group(); desk.position.set(6.2, 0, -14); desk.rotation.y = -0.6; R.add(desk);
  const wood = lam(0x4a3626), leg = lam(C.prop);
  box(7.4, 0.2, 3.0, wood, 0, 2.14, 0, desk);
  box(2.5, 0.2, 3.4, wood, 2.45, 2.14, 3.2, desk);                      // the L
  [[-3.5, -1.3], [-3.5, 1.3], [3.5, -1.3], [3.5, 4.7], [1.4, 4.7]].forEach(([x, z]) =>
    box(0.18, 2.05, 0.18, leg, x, 1.02, z, desk));
  const IN = 0.12;
  function monitor(wIn, hIn, tex, x, y, z, ry = 0, rx = 0) {
    const w = wIn * IN, h = hIn * IN;
    const mon = new THREE.Group(); mon.position.set(x, y, z); mon.rotation.set(rx, ry, 0); desk.add(mon);
    box(w + 0.1, h + 0.1, 0.09, lam(C.prop), 0, 0, 0, mon);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, color: 0xc8c8c8 }));
    scr.position.z = 0.055; mon.add(scr);
  }
  monitor(27.9, 15.7, editorScreen(), -0.5, 3.6, -0.75);                // 32" OLED
  monitor(23.5, 13.2, dashboardScreen(), -0.5, 5.48, -0.68, 0, 0.16);   // 27" above
  monitor(13.2, 23.5, terminalScreen(), 2.2, 3.85, -0.45, -0.34);       // 27" portrait
  box(0.16, 3.6, 0.16, leg, -0.5, 4.0, -1.0, desk);                     // monitor poles
  box(0.16, 1.7, 0.16, leg, 2.2, 3.0, -0.75, desk);
  box(1.9, 0.08, 0.62, lam(C.prop), -0.6, 2.28, 0.65, desk);            // keyboard
  box(0.26, 0.1, 0.4, lam(C.trim), 0.85, 2.29, 0.65, desk);             // mouse

  const pc = new THREE.Group(); pc.position.set(2.95, 2.24, 3.3); desk.add(pc);
  box(0.95, 2.0, 2.0, lam(C.deep), 0, 1.0, 0, pc);
  box(0.03, 1.8, 1.8, glow(C.mint, 0.035), -0.49, 1.0, 0, pc);           // glass side
  box(0.06, 0.28, 1.3, lam(C.trim), -0.5, 0.85, 0, pc);                 // graphics card
  for (const y of [0.4, 1.0, 1.6]) {
    const fan = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 28), glow(C.mint, 1.2));
    fan.position.set(0, y, 1.02); pc.add(fan);
  }
  box(0.36, 0.36, 0.36, lam(C.trim), -3.2, 2.42, -0.5, desk);           // plant pot
  const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), lam(0x15803d, { flatShading: true }));
  leaf.position.set(-3.2, 2.85, -0.5); desk.add(leaf);

  hot(desk, [0.2, 4.2, -0.6], [6.2, 4.3, 1.0], {
    title: 'The command center',
    body: 'My real desk: a 32-inch OLED, a 27-inch above it and another standing on end. This site was built here with Three.js, no framework, no video.',
    accent: C.mint });
  hot(pc, [0, 1.0, 0], [1.1, 2.2, 2.2], {
    title: 'The PC',
    body: 'Arch-based Linux and an RTX 3080. It runs local AI models for the lab whenever I am not gaming on it.',
    accent: C.mint });
  hot(desk, [-3.2, 2.7, -0.5], [1.0, 1.3, 1.0], {
    title: 'The plant',
    body: 'Automation aficionado: even the watering is on a schedule.',
    accent: C.mint });

  // floating shelves + LED understrips on the right wall
  [4.2, 6.0].forEach((y) => {
    box(6, 0.16, 1.1, lam(C.prop), 11.2, y, -12, R);
    box(6, 0.05, 0.08, glow(C.mint, 1.6), 11.2, y - 0.12, -11.5, R);
  });
  // window on the left wall showing a mini skyline
  box(0.1, 4.4, 9, lam(C.deep), -11.8, 4.6, -13, R);
  box(0.28, 4.7, 0.3, lam(C.prop), -11.8, 4.6, -8.4, R);
  box(0.28, 4.7, 0.3, lam(C.prop), -11.8, 4.6, -17.6, R);
  const win = [];
  for (let i = 0; i < 90; i++)
    win.push({ p: [-13 - Math.random() * 8, 1 + Math.random() * 6, -13 + (Math.random() - 0.5) * 14],
               c: pick(MIX_CITY), s: 1.6 });
  lights(win, R);
  box(6, 0.06, 4.5, lam(C.prop), 0, 0.05, -13, R);                   // rug
  const deskLight = new THREE.PointLight(0xd9fbe8, 60, 18, 1.8);
  deskLight.position.set(3.2, 5.0, -10); R.add(deskLight);
});

corridor(-34, 8, C.mint);

/* 2. HOMELAB: server rack hall. Every cabinet is a real VM/LXC ------------ */
room(-40, -96, (g) => {
  const R = new THREE.Group(); R.position.z = -42; g.add(R);
  shell(R, 20, 9, 52, { doorAcc: C.ice });
  box(0.4, 0.04, 50, glow(C.mint, 0.35), 0, 0.04, -26, R);             // aisle strip
  const rackMat = lam(C.wall), faceMat = lam(C.deep);
  const leds = [];
  const rows = Math.ceil(FLEET.length / 2);
  let f = 0;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < rows && f < FLEET.length; i++) {
      const z = -4 - i * (44 / (rows - 1)), x = side * 5.6;
      const [name, icon, desc, running, id] = FLEET[f++];
      box(2.6, 6.4, 3.6, rackMat, x, 3.2, z, R);
      box(0.1, 6.0, 3.2, faceMat, x - side * 1.36, 3.2, z, R);
      const nLed = running ? 42 : 8;
      for (let u = 0; u < nLed; u++)
        leds.push({ p: [x - side * 1.45, 0.6 + (u % 14) * 0.42, z - 1.1 + Math.floor(u / 14) * 1.1],
                    c: running ? pick(MIX_RACK) : C.amber,
                    s: 0.6 });
      hot(R, [x, 3.2, z], [3.0, 6.8, 4.0], {
        title: name, body: desc, icon, id, accent: running ? C.mint : C.amber });
      // shop sign on the leading edge, square to the aisle so the logo reads
      const sx = side * (coarse ? 2.55 : 3.45), sy = coarse ? 3.7 : 4.3;
      box(Math.abs(side * 4.3 - sx), 0.07, 0.07, lam(C.trim), (side * 4.3 + sx) / 2, sy + 0.98, z + 1.7, R);
      sign(R, name, icon, running, sx, sy, z + 1.7, 1.5, id);
      meter(R, id, sx, sy - 1.3, z + 1.7, 1.5);
    }
  }
  lights(leds, R);
  [-3, 3].forEach((x) => {
    box(1.4, 0.12, 50, lam(C.prop), x, 8.4, -26, R);
    box(0.16, 0.08, 50, glow(C.mint, 0.5), x, 8.28, -26, R);
  });
  const mist = new THREE.Mesh(new THREE.PlaneGeometry(18, 50),
    new THREE.MeshBasicMaterial({ color: 0x1d3a2a, transparent: true, opacity: 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  mist.rotation.x = -Math.PI / 2; mist.position.set(0, 0.5, -26); R.add(mist);
});

corridor(-96, 8, C.ice);

/* 3. SERVICES: gallery of glowing themed rooms ---------------------------- */
const spin = []; // objects rotated each frame
room(-102, -170, (g) => {
  const R = new THREE.Group(); R.position.z = -104; g.add(R);
  shell(R, 26, 8, 62, { doorAcc: C.amber });

  /* corridor walls with openings at the alcoves (kills the black voids) */
  const wallM = lam(C.wall);
  function fillWalls(side, centers) {
    const gaps = centers.map((c) => [c - 4.5, c + 4.5]).sort((a, b) => b[0] - a[0]);
    let zTop = 0;
    for (const [lo, hi] of gaps) {
      if (hi < zTop) box(0.25, 7, zTop - hi, wallM, side * 4.6, 3.5, (zTop + hi) / 2, R);
      zTop = lo;
    }
    if (zTop > -62) box(0.25, 7, zTop + 62, wallM, side * 4.6, 3.5, (zTop - 62) / 2, R);
  }
  fillWalls(-1, [-8, -28, -48]);
  fillWalls(1, [-18, -38, -56]);
  // corridor ceiling light-line
  box(0.2, 0.06, 60, glow(C.ice, 0.9), 0, 7.85, -31, R);

  /* Alcove: a lit niche off the corridor with a glowing accent portal. */
  function alcove(z, side, _accent, info, build) {
    const accent = C.ice;
    const a = new THREE.Group(); a.position.set(side * 8.5, 0, z); R.add(a);
    box(9, 0.24, 9, lam(C.wall), 0, 0.02, 0, a);
    box(0.3, 7, 9, lam(C.wall), side * 4.5, 3.5, 0, a);
    box(9, 7, 0.3, lam(C.wall), 0, 3.5, -4.5, a);
    box(9, 7, 0.3, lam(C.wall), 0, 3.5, 4.5, a);
    box(9, 0.16, 9, lam(C.wall), 0, 7, 0, a);
    // portal frame on the corridor side
    box(0.18, 6.6, 0.18, glow(accent, 1.1), -side * 4.4, 3.3, -4.4, a);
    box(0.18, 6.6, 0.18, glow(accent, 1.1), -side * 4.4, 3.3, 4.4, a);
    box(0.18, 0.18, 8.9, glow(accent, 1.1), -side * 4.4, 6.6, 0, a);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 6.4),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.1 }));
    back.position.set(side * 4.3, 3.5, 0); back.rotation.y = -side * Math.PI / 2; a.add(back);
    box(8.6, 0.04, 8.6, glow(accent, 0.12), 0, 0.16, 0, a);
    hot(a, [0, 3, 0], [8.8, 6.4, 8.8], { ...info, accent });
    sign(a, info.title, info.icon, 1, -side * (coarse ? 5.9 : 5.5), 4.2, 4.95, 1.4);
    build(a, side);
    return a;
  }

  // Jellyfin, tiny cinema
  alcove(-8, -1, C.ice,
    { id: 111, icon: 'jellyfin', title: 'Jellyfin', body: 'The lab’s own cinema: self-hosted streaming for movies, shows and music.' },
    (a, s) => {
      const scr = box(4.6, 2.6, 0.12, glow(C.ice, 1.4), s * 3.9, 2.6, 0, a);
      scr.rotation.y = -s * Math.PI / 2;
      for (let r = 0; r < 3; r++)
        for (let i = 0; i < 4; i++)
          box(0.8, 0.9, 0.8, lam(C.prop), s * (0.6 - r * 1.5), 0.45, -1.8 + i * 1.2, a);
    });
  // Minecraft, voxel room
  alcove(-18, 1, C.mint,
    { id: 100, icon: 'minecraft', title: 'Minecraft server', body: 'A modded voxel world that never shuts down.' },
    (a) => {
      const grass = lam(0x4d7c0f), dirt = lam(0x574334), wood = lam(0x6b4f2e), leafy = lam(0x3f6212);
      for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) {
        const h = 1 + ((x * 7 + z * 3) % 3);
        for (let y = 0; y < h; y++)
          box(1, 1, 1, y === h - 1 ? grass : dirt, -1.5 + x, 0.5 + y, -1.5 + z, a);
      }
      box(1, 1, 1, wood, 0.5, 3.5, -0.5, a); box(1, 1, 1, wood, 0.5, 4.5, -0.5, a);
      [[0.5, 5.5, -0.5], [-0.5, 4.5, -0.5], [1.5, 4.5, -0.5], [0.5, 4.5, -1.5], [0.5, 4.5, 0.5]]
        .forEach(([x, y, z]) => box(1, 1, 1, leafy, x, y, z, a));
    });
  // Home Assistant, house with orbiting rings
  alcove(-28, -1, C.ice,
    { id: 101, icon: 'home-assistant', title: 'Home Assistant', body: 'The smart-home brain: lights, locks, sensors, and way too many automations.' },
    (a) => {
      box(2.4, 1.8, 2.4, lam(0xd6e4dd), 0, 0.9, 0, a);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.4, 4), lam(C.ice, { flatShading: true }));
      roof.position.y = 2.5; roof.rotation.y = Math.PI / 4; a.add(roof);
      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6 + i * 0.7, 0.05, 8, 48),
          glow(i ? C.mint : C.ice, 1.6));
        ring.position.y = 1.6; ring.rotation.x = Math.PI / 2 + (i ? 0.35 : -0.2);
        a.add(ring); spin.push({ o: ring, ax: 'z', v: (i ? -0.5 : 0.7) });
      }
    });
  // UniFi: shield gate
  alcove(-38, 1, C.red,
    { icon: 'unifi', title: 'UniFi', body: 'The router, the Wi-Fi and ad blocking for every device, with WiFiman to get back home from anywhere.' },
    (a, s) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.14, 10, 40), glow(C.ice, 1.3));
      ring.position.y = 2.4; ring.rotation.y = s * Math.PI / 2; a.add(ring);
      const hex = new THREE.Mesh(new THREE.CircleGeometry(1.5, 6),
        new THREE.MeshBasicMaterial({ color: 0x0c4a6e, transparent: true, opacity: 0.55,
          blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
      hex.position.y = 2.4; hex.rotation.y = s * Math.PI / 2; a.add(hex);
      spin.push({ o: hex, ax: 'z', v: 0.4 });
    });
  // *arr stack, media crate library
  alcove(-48, -1, C.amber,
    { id: 118, icon: 'sonarr', title: 'The *arr stack', body: 'Sonarr, Radarr and friends: a fully automated media library.' },
    (a, s) => {
      for (let sh = 0; sh < 3; sh++) {
        box(0.5, 0.14, 7.5, lam(C.prop), s * 3.6, 1.4 + sh * 1.5, 0, a);
        for (let i = 0; i < 8; i++)
          if (Math.random() < 0.85)
            box(0.44, 0.9, 0.62, lam([0xb45309, 0x92400e, 0x78350f][i % 3]),
                s * 3.6, 1.95 + sh * 1.5, -3.2 + i * 0.92, a);
      }
    });
  // Uptime Kuma, status orb wall
  alcove(-56, 1, C.mint,
    { id: 110, icon: 'uptime-kuma', title: 'Uptime Kuma', body: 'A wall of green means a good day. It monitors every service in the lab.' },
    (a, s) => {
      const orbs = [];
      for (let u = 0; u < 8; u++)
        for (let v = 0; v < 4; v++)
          orbs.push({ p: [s * 3.9, 1.6 + v * 1.15, -3 + u * 0.86],
                      c: Math.random() < 0.92 ? C.mint : C.amber, s: 3.2 });
      lights(orbs, a);
    });
});

corridor(-170, 8, C.amber);

/* 4. PROJECTS: maker workshop --------------------------------------------- */
room(-176, -214, (g) => {
  const R = new THREE.Group(); R.position.z = -178; g.add(R);
  shell(R, 24, 10, 34, { doorAcc: C.ice });

  [-5, 5].forEach((x) => box(0.16, 0.06, 32, glow(C.amber, 0.8), x, 9.85, -17, R));   // ceiling strips
  const shopLight = new THREE.PointLight(0xffe2bd, 90, 34, 1.6);
  shopLight.position.set(0, 8.5, -20); R.add(shopLight);

  // workbench with glowing circuit board
  const bench = new THREE.Group(); bench.position.set(-5.2, 0, -14); R.add(bench);
  box(6.5, 0.3, 2.8, lam(0x4a3b2c), 0, 2, 0, bench);
  [[-3, -1.1], [3, -1.1], [-3, 1.1], [3, 1.1]].forEach(([x, z]) =>
    box(0.25, 2, 0.25, lam(C.prop), x, 1, z, bench));
  box(1.5, 0.08, 1, glow(C.mint, 0.8), -1, 2.2, 0, bench);              // PCB
  box(0.1, 0.7, 0.1, lam(0x9ca3af), 0.6, 2.5, 0.3, bench);              // iron
  const scope = box(1.3, 1, 0.9, lam(C.prop), 2.2, 2.65, -0.4, bench);
  const trace = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.75),
    new THREE.MeshBasicMaterial({ map: scopeTexture() }));
  trace.position.set(0, 0.02, 0.46); scope.add(trace);
  hot(bench, [-0.5, 2.6, 0], [4, 1.6, 2.6], {
    title: 'The electronics bench', body: 'ESPHome gadgets, embedded hacks, and whatever is currently half-soldered. If I did it right 🤷🏻‍♂️.', accent: C.mint });
  hot(bench, [2.2, 2.65, -0.4], [1.6, 1.3, 1.2], {
    title: 'Earthquake Tracker', body: 'Live seismic activity, visualized. One of a dozen side projects.', accent: C.mint });

  // formula race car with glowing dash
  const car = new THREE.Group(); car.position.set(3.6, 0, -20); car.rotation.y = 0.5; R.add(car);
  box(3.6, 0.5, 1.4, lam(0xb91c1c), 0, 0.6, 0, car);
  box(1.4, 0.45, 1.1, lam(0x7f1d1d), -0.4, 1.05, 0, car);
  box(0.8, 0.28, 0.06, glow(C.mint, 1.8), -0.1, 1.05, 0.0, car).rotation.x = -0.5;
  box(1.5, 0.12, 1.6, lam(0x991b1b), 1.9, 0.95, 0, car);
  [[-1.2, 0.75], [1.2, 0.75], [-1.2, -0.75], [1.2, -0.75]].forEach(([x, z]) => {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14), lam(C.deep));
    wh.rotation.x = Math.PI / 2; wh.position.set(x, 0.42, z); car.add(wh);
  });
  hot(car, [0, 0.8, 0], [5, 2, 2.4], {
    title: 'Rutgers Formula Racing Dashboard', body: 'A real-time telemetry dashboard for the team’s race car.', accent: C.red });

  // telescope through a skylight (out of the flight path)
  const tel = new THREE.Group(); tel.position.set(-8.2, 0, -27); R.add(tel);
  const tripod = lam(C.trim);
  [[0.35, 0], [-0.2, 0.3], [-0.2, -0.3]].forEach(([x, z]) => {
    const leg = box(0.12, 3, 0.12, tripod, x * 2, 1.5, z * 2, tel);
    leg.lookAt(new THREE.Vector3(tel.position.x, 3.2, tel.position.z));
  });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 2.6, 16), lam(0xe5e7eb));
  tube.position.set(0, 3.6, 0); tube.rotation.x = 0.7; tel.add(tube);
  box(4.5, 0.32, 3.5, lam(C.deep), -8.2, 10.1, -27, R);
  const sky = [];
  for (let i = 0; i < 24; i++)
    sky.push({ p: [-8.2 + (Math.random() - 0.5) * 3.6, 11 + Math.random() * 3, -27 + (Math.random() - 0.5) * 2.8],
               c: C.ice, s: 0.55 });
  lights(sky, R);
  hot(tel, [0, 2.6, 0], [3, 5, 3], {
    title: 'Astrophotography System', body: 'An automated deep-sky imaging rig: the telescope finds, tracks and shoots on its own.', accent: C.ice });

  // 3D printer
  const pr = new THREE.Group(); pr.position.set(7.8, 0, -9); R.add(pr);
  box(2.2, 0.2, 2.2, lam(C.wall), 0, 1.2, 0, pr);
  box(2, 0.08, 2, glow(C.mint, 0.9), 0, 1.34, 0, pr);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => box(0.14, 2.6, 0.14, lam(C.prop), x, 2.5, z, pr));
  box(2.2, 0.14, 0.14, lam(C.prop), 0, 3.9, -1, pr);
  box(0.3, 0.3, 0.3, lam(C.trim), 0.3, 2.2, 0, pr);
  hot(pr, [0, 2.2, 0], [3, 4, 3], {
    title: 'The print farm', body: '3D-printed brackets, cases and parts for every other project in this room.', accent: C.amber });

  // disco ball, Partyfy
  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1),
    lam(0x9ca3af, { flatShading: true }));
  ball.position.set(2, 8.2, -14); R.add(ball);
  spin.push({ o: ball, ax: 'y', v: 0.8 });
  box(0.06, 1.6, 0.06, lam(C.trim), 2, 9.6, -14, R);
  lights([{ p: [2, 8.2, -14], c: C.ice, s: 2.4 }], R);
  hot(R, [2, 8.2, -14], [2, 2, 2], {
    title: 'Partyfy', body: 'A collaborative Spotify queue for parties. The crowd DJs, the host keeps veto power.', accent: C.ice });

  // mini jumbotron on the wall
  const jumbo = box(0.18, 1.9, 3.2, lam(C.deep), -11.5, 5.5, -18, R);
  const jscr = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.6),
    new THREE.MeshBasicMaterial({ color: C.ice }));
  jscr.position.set(0.1, 0, 0); jscr.rotation.y = Math.PI / 2; jumbo.add(jscr);
  lights([{ p: [-11.1, 5.5, -18], c: C.ice, s: 2 }], R);
  hot(R, [-11.5, 5.5, -18], [1, 2.4, 3.6], {
    title: 'Jumbotron', body: 'An LED array of 3k - to display messages, countdowns, or low-res photos.', accent: C.ice });

  // pegboard + LED strip
  box(6, 3, 0.12, lam(C.prop), -8, 4.5, -5.8, R);
  box(6, 0.06, 0.1, glow(C.amber, 1.4), -8, 6.1, -5.7, R);
  box(4, 0.5, 0.2, glow(C.mint, 1.2), 0, 0.3, -33.9, R);               // light under garage door
});

/* courtyard transition */
room(-214, -224, (g) => {
  const R = new THREE.Group(); R.position.z = -214; g.add(R);
  box(14, 0.3, 10, lam(C.wall), 0, -0.15, -5, R);
  [-4, 4].forEach((x) => {
    box(0.18, 3.4, 0.18, lam(C.trim), x, 1.7, -5, R);
    lights([{ p: [x, 3.6, -5], c: C.amber, s: 4 }], R);
  });
});

/* 5. WORK: ServiceNow glass atrium (cool blue accents) --------------------- */
room(-224, -266, (g) => {
  const R = new THREE.Group(); R.position.z = -224; g.add(R);
  const W = 30, H = 24, D = 42;
  box(W, 0.3, D, lam(C.wall), 0, -0.15, -D / 2, R);
  const glass = new THREE.MeshLambertMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.07, side: THREE.DoubleSide });
  [-W / 2, W / 2].forEach((x) => box(0.2, H, D, glass, x, H / 2, -D / 2, R));
  box(W, 0.4, D, lam(C.wall), 0, H, -D / 2, R);
  for (let i = 0; i <= 6; i++)
    [-W / 2, W / 2].forEach((x) => box(0.22, H, 0.22, lam(C.prop), x, H / 2, -i * 7, R));

  const JOBS = [
    ['Mirion Technologies', 'Software Engineer, 2023–24: full-stack development on WebOLO.', C.amber],
    ['ServiceNow (intern)', 'Associate SWE Intern, summer 2024. Platform Security: Access Controls.', C.ice],
    ['ServiceNow', 'Associate Software Engineer, 2025–present. Platform Security: Crypto Core.', C.ice],
  ];
  const deskLeds = [];
  for (let f = 1; f <= 3; f++) {
    const y = f * 5.5;
    const [jt, jb, ja] = JOBS[f - 1];
    [-1, 1].forEach((s) => {
      box(9, 0.35, D - 4, lam(C.prop), s * (W / 2 - 4.5), y, -D / 2, R);
      box(0.1, 0.16, D - 4, glow(ja, 0.8), s * (W / 2 - 9), y + 0.1, -D / 2, R);
      for (let i = 0; i < 8; i++) {
        const z = -5 - i * 4.4;
        box(1.3, 0.1, 0.7, lam(C.prop), s * (W / 2 - 4.5) + (i % 2 ? 1.4 : -1.4), y + 0.45, z, R);
        deskLeds.push({ p: [s * (W / 2 - 4.5) + (i % 2 ? 1.4 : -1.4), y + 0.75, z],
                        c: Math.random() < 0.6 ? C.ice : C.ice, s: 1.5 });
      }
      hot(R, [s * (W / 2 - 4.5), y + 1, -D / 2], [9.5, 2.4, D - 4], { title: jt, body: jb, accent: ja });
    });
  }
  lights(deskLeds, R);
  // low planters, greenery that can't block the flight lane
  [[-6, -26], [6, -30], [-6, -34]].forEach(([px, pz]) => {
    box(2.6, 0.8, 2.6, lam(C.prop), px, 0.4, pz, R);
    const shrub = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 0),
      new THREE.MeshLambertMaterial({ color: 0x1f7a3d, flatShading: true, emissive: 0x14532d, emissiveIntensity: 0.2 }));
    shrub.position.set(px, 1.5, pz); R.add(shrub);
  });
  // emblem ring above the far exit, always ahead of the crane move
  const emblem = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.18, 10, 48), glow(C.ice, 1.1));
  emblem.position.set(0, 16, -39); R.add(emblem);
  spin.push({ o: emblem, ax: 'y', v: 0.4 });
  const emblemCore = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), glow(C.ice, 1.1));
  emblemCore.position.copy(emblem.position); R.add(emblemCore);
  const ramp = box(2.4, 0.25, 12, lam(C.prop), -6, 3, -10, R);
  ramp.rotation.x = 0.42;
  box(0.08, 0.5, 12, glow(C.ice, 1.3), -7.2, 3.4, -10, R).rotation.x = 0.42;
  box(0.08, 0.5, 12, glow(C.ice, 1.3), -4.8, 3.4, -10, R).rotation.x = 0.42;
  hot(R, [-6, 3.6, -10], [3.4, 3, 12], {
    title: 'Hack4Impact Rutgers', body: 'Frontend Engineering Director. Led the team building an app for MealsOnWheels.', accent: C.mint });
});

/* 6. EDUCATION: Rutgers quad at night (warm brick + scarlet) ---------------- */
room(-266, -356, (g) => {
  const R = new THREE.Group(); R.position.z = -266; g.add(R);
  box(140, 0.3, 110, lam(C.wall), 0, -0.15, -50, R);
  box(3.2, 0.06, 100, lam(C.trim), 0, 0.02, -50, R);
  box(3.2, 0.02, 100, glow(0x365314, 0.4), 0, 0.06, -50, R);

  const brick = lam(0x7c2d12), brick2 = lam(0x6b2410), roofM = lam(C.wall);
  const winLights = [];
  function building(x, z, w, d, h, m) {
    box(w, h, d, m, x, h / 2, z, R);
    box(w + 1, 0.6, d + 1, roofM, x, h + 0.3, z, R);
    const cols = Math.floor(w / 2.4), rows = Math.floor(h / 2.6);
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++)
        if (Math.random() < 0.78)
          winLights.push({ p: [x - w / 2 + 1.2 + i * 2.4, 1.8 + j * 2.6, z + d / 2 + 0.15],
                           c: C.amber, s: 2.6 });
  }
  building(-16, -30, 18, 10, 9, brick);
  building(17, -38, 20, 12, 11, brick2);
  building(-20, -62, 22, 12, 8, brick2);
  building(18, -70, 16, 10, 12, brick);
  hot(R, [17, 5.5, -38], [21, 12, 13], {
    title: 'Hack4Impact Rutgers', body: 'Where the frontend team met, building software for nonprofits.', accent: C.mint });

  // clock tower, the landmark
  box(5, 26, 5, brick, -16, 13, -85, R);
  const face = new THREE.Mesh(new THREE.CircleGeometry(1.5, 24), glow(0xfef3c7, 1.2));
  face.position.set(-16, 21, -82.4); R.add(face);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(3.4, 4, 4), roofM);
  spire.position.set(-16, 28, -85); spire.rotation.y = Math.PI / 4; R.add(spire);
  hot(R, [-16, 14, -85], [7, 30, 7], {
    title: 'Rutgers University', body: 'B.S. in Computer Science, and a scarlet R on everything.', accent: C.red });

  // lamp posts with scarlet banners
  const lampGlow = [];
  for (let i = 0; i < 8; i++) {
    const z = -12 - i * 11, x = (i % 2 ? 2.6 : -2.6);
    box(0.16, 3.6, 0.16, lam(C.trim), x, 1.8, z, R);
    box(0.5, 1.1, 0.06, glow(C.red, 0.5), x + (i % 2 ? -0.4 : 0.4), 2.7, z, R);
    lampGlow.push({ p: [x, 3.8, z], c: C.amber, s: 4.5 });
  }
  lights(lampGlow.concat(winLights), R);
  const treeLights = [];
  for (let i = 0; i < 10; i++) {
    const x = (i % 2 ? -1 : 1) * (6 + Math.random() * 20), z = -15 - i * 8.5;
    const t = new THREE.Mesh(new THREE.ConeGeometry(1.8 + Math.random(), 4 + Math.random() * 2, 7),
      lam(0x1a2e1a, { flatShading: true }));
    t.position.set(x, 2.4, z); R.add(t);
    box(0.3, 1.4, 0.3, lam(C.trim), x, 0.7, z, R);
    for (let k = 0; k < 6; k++)
      treeLights.push({ p: [x + (Math.random() - 0.5) * 2.6, 1.5 + Math.random() * 3.4, z + (Math.random() - 0.5) * 2.6],
                        c: pick(MIX_FEST), s: 1.3 });
  }
  lights(treeLights, R);
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.4, 0.9, 18), lam(C.trim));
  basin.position.set(8, 0.45, -50); R.add(basin);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.2, 18), glow(C.ice, 0.45));
  water.position.set(8, 0.85, -50); R.add(water);
  hot(R, [8, 1, -50], [7, 3, 7], {
    title: 'Mathathon', body: 'Hackathon roots: one of the first big builds, back on this quad.', accent: C.ice });
}, 140);

/* 7. FINALE: rooftop above the glowing city + social satellites ------------ */
const satellites = [];
// camera-space offsets (right, up) at depth 8 for the coarse-pointer finale grid
const SAT_GRID = [[-2.1, 1.7], [2.1, 1.7], [-2.1, -1.8], [2.1, -1.8]];
const _sv = new THREE.Vector3(), _sf = new THREE.Vector3(),
      _sr = new THREE.Vector3(), _su = new THREE.Vector3();
room(-356, -460, (g) => {
  // the city surrounds the finale; keep it out of the rooms and the campus
  const inTour = (x, z) => z > -365 && Math.abs(x) < 75;
  const city = [];
  for (let i = 0; i < 2600; i++) {
    const x = (Math.random() - 0.5) * 640, z = -400 + (Math.random() - 0.5) * 560;
    if (inTour(x, z) || (Math.abs(x) < 18 && Math.abs(z + 400) < 18)) continue;
    city.push({ p: [x, Math.random() * 14, z], c: pick(MIX_CITY), s: 1.1 + Math.random() * 1.6 });
  }
  lights(city, g);
  const towerM = lam(C.deep);
  for (let i = 0; i < 60; i++) {
    const x = (Math.random() - 0.5) * 500, z = -400 + (Math.random() - 0.5) * 440;
    if (inTour(x, z) || (Math.abs(x) < 30 && Math.abs(z + 400) < 30)) continue;
    const th = 6 + Math.random() * 22;
    box(4 + Math.random() * 8, th, 4 + Math.random() * 8, towerM, x, th / 2, z, g);
  }
  const stars = [];
  for (let i = 0; i < 500; i++) {
    const a = Math.random() * Math.PI * 2, r = 260 + Math.random() * 140;
    stars.push({ p: [Math.cos(a) * r, 60 + Math.random() * 200, -400 + Math.sin(a) * r],
                 c: 0xe2e8f0, s: 0.8 });
  }
  lights(stars, g);

  const T = new THREE.Group(); T.position.set(0, 27.2, -400); g.add(T);
  const slab = new THREE.Mesh(new THREE.CylinderGeometry(13, 14.5, 1.6, 28), lam(C.wall));
  slab.position.y = -0.8; T.add(slab);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(13, 0.09, 8, 56), glow(C.mint, 1.6));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; T.add(rim);
  const rail = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    box(0.09, 1.1, 0.09, lam(C.trim), Math.cos(a) * 12.6, 0.55, Math.sin(a) * 12.6, T);
    rail.push({ p: [Math.cos(a) * 12.6, 1.25, Math.sin(a) * 12.6], c: pick(MIX_FEST), s: 1.7 });
  }
  lights(rail, T);
  const railRing = new THREE.Mesh(new THREE.TorusGeometry(12.6, 0.05, 6, 56), lam(C.trim));
  railRing.rotation.x = Math.PI / 2; railRing.position.y = 1.1; T.add(railRing);
  [[-5, 3, 0.5], [-6.5, 0.5, 1.2], [5.5, 4, -0.7]].forEach(([x, z, ry]) => {
    const st = new THREE.Group(); st.position.set(x, 0, z); st.rotation.y = ry; T.add(st);
    box(2.2, 0.5, 1, lam(C.prop), 0, 0.25, 0, st);
    box(2.2, 0.8, 0.25, lam(C.prop), 0, 0.8, -0.5, st);
  });
  const tt = new THREE.Group(); tt.position.set(8, 0, 7); tt.rotation.y = -0.8; T.add(tt);
  box(0.12, 1.4, 0.12, lam(C.trim), 0, 0.7, 0, tt);
  const ttube = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.2, 12), lam(0xe5e7eb));
  ttube.position.y = 1.6; ttube.rotation.x = 0.9; tt.add(ttube);

  // THE BEACON
  const orb = new THREE.Mesh(new THREE.SphereGeometry(1.7, 48, 32), orbMaterial());
  orb.position.set(0, 3.4, 0); T.add(orb);
  spin.push({ o: orb, ax: 'y', v: 0.3, bob: 0.35, baseY: 3.4 });
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: C.mint,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0.5 }));
  halo.scale.set(9, 9, 1); halo.position.copy(orb.position); T.add(halo);
  const orbRing = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.05, 8, 48), glow(C.mint, 1.6));
  orbRing.position.copy(orb.position); orbRing.rotation.x = Math.PI / 2.4; T.add(orbRing);
  spin.push({ o: orbRing, ax: 'z', v: 0.6 });

  // SOCIAL SATELLITES, glowing badges orbiting the beacon; hover to see, click to open
  const SOCIALS = [
    ['github-light', '#f4f4f5', 'GitHub', 'github.com/mv5903, where the code lives.', 'https://github.com/mv5903'],
    ['linkedin', '#f4f4f5', 'LinkedIn', 'The professional-face version of all this.', 'https://www.linkedin.com/in/matthew-vandenberg'],
    ['@',  '#f4f4f5', 'Email', 'mv5903@gmail.com, the fastest way to reach me.', 'mailto:mv5903@gmail.com'],
    ['instagram', '#f4f4f5', 'Instagram', 'For the more personal-side.', 'https://instagram.com/msvan59'],
  ];
  SOCIALS.forEach(([glyph, colHex, title, body, href], i) => {
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTexture(glyph), color: 0xc8c8c8, transparent: true }));
    spr.scale.set(1.9, 1.9, 1);
    T.add(spr);
    satellites.push({ spr, base: 1.9,
      r: 4.3 + (i % 3) * 0.6, speed: 0.14 + (i % 2) * 0.05,
      phase: (i / SOCIALS.length) * Math.PI * 2, incline: 0.45 + (i % 3) * 0.5 });
    const h = { mesh: spr, edges: null,
      info: { title, body, accent: new THREE.Color(colHex).getHex(), href }, room: g };
    spr.userData.h = h;
    hotspots.push(h); rayTargets.push(spr);
  });
}, 400);

/* ------------------------------------------------------------ camera path */
/* Gates split so each section's scroll band CENTERS on its room's showpiece,
   the transit point at a room's exit belongs to the NEXT section. */
const P = (x, y, z) => new THREE.Vector3(x, y, z);
const gates = [];
const pts = [];
function gate() { gates.push(pts.length); }

gate(); // hero: entrance → desk → door
pts.push(P(0.2, 4.0, -3.5), P(0, 3.8, -6.5), P(0, 3.5, -10.5), P(0, 3.2, -18), P(0, 3.2, -27));
gate(); // rack: corridor → down the aisle
pts.push(P(0, 3.1, -31), P(0, 3.0, -44), P(0, 2.8, -62), P(0, 2.8, -80), P(0, 3.0, -93));
gate(); // services: corridor → weave past the alcoves
pts.push(P(0, 3.1, -99), P(2.0, 3.0, -112), P(-2.0, 3.0, -126), P(2.0, 3.0, -140), P(-1.6, 3.0, -154), P(0, 3.1, -167));
gate(); // workshop: corridor → bench → car → garage door
pts.push(P(0, 3.1, -173), P(0.5, 3.2, -183), P(0.5, 3.2, -190), P(-0.6, 3.2, -201), P(0, 3.2, -211));
gate(); // work: courtyard → crane-up through the atrium
pts.push(P(0, 3.4, -218), P(0, 3.6, -228), P(0, 7.5, -240), P(0, 11.5, -251), P(0, 7, -259));
gate(); // campus: glass exit → arc over the quad → hilltop
pts.push(P(0, 4.6, -266), P(0, 5, -280), P(0, 8, -300), P(1, 9, -316), P(0, 8, -333));
gate(); // finale: the climb → orbit the beacon → drift over the city
pts.push(P(0, 11, -349), P(0, 17, -363), P(0, 25, -378), P(0, 29, -389),
         P(7.5, 29.6, -393.5), P(9.8, 30.1, -400), P(6.8, 30.6, -406.8), P(0, 30.8, -409.5),
         P(-6.2, 30.9, -405.5), P(-4.5, 30.5, -414), P(-1.5, 30.2, -424), P(0, 30, -436));

const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
curve.arcLengthDivisions = 2400;
const totalLen = curve.getLength();
const gateU = gates.map((gi) => {
  const t = gi / (pts.length - 1);
  let len = 0; const steps = 800; let prev = curve.getPoint(0);
  for (let i = 1; i <= steps; i++) {
    const p = curve.getPoint((i / steps) * t);
    len += p.distanceTo(prev); prev = p;
  }
  return len / totalLen;
});
gateU.push(1);

/* ------------------------------------------------------- scroll & overlay */
const weights = SECTIONS.map((s) => s.weight);
const totalW = weights.reduce((a, b) => a + b, 0);
const secStartW = []; { let a = 0; for (const w of weights) { secStartW.push(a); a += w; } }

const spacer = document.getElementById('spacer');
function layout() { spacer.style.height = (totalW * 100 + 55) + 'vh'; }
layout();

const overlay = document.getElementById('overlay');
// deploy.sh stamps the commit date into index.html; unstamped (local) shows nothing
const UPDATED = (document.querySelector('meta[name="updated"]')?.content.match(/^\d{4}-\d\d-\d\d$/) || [''])[0];
const secEls = SECTIONS.map((s) => {
  const el = document.createElement('section');
  el.className = 'copy';
  el.style.setProperty('--acc', s.accent);
  el.innerHTML =
    `<p class="eyebrow">${s.eyebrow}</p><h2>${s.title}</h2><p class="body">${s.body}</p>` +
    (s.tags.length ? `<div class="tags">${s.tags.map((t) => `<span>${t}</span>`).join('')}</div>` : '') +
    (s.id === 'hero' && UPDATED ? `<p class="updated">Updated ${UPDATED}</p>` : '') +
    (s.id === 'rack' ? '<p class="live host" hidden></p>' : '') +
    (s.link ? `<div class="cta"><a class="solid" href="${s.link.href}" target="_blank" rel="noopener">${s.link.label}</a></div>` : '');
  overlay.appendChild(el);
  return el;
});

const rail = document.getElementById('rail');
SECTIONS.forEach((s, i) => {
  const b = document.createElement('button');
  b.setAttribute('aria-label', s.label);
  b.style.setProperty('--acc', s.accent);
  b.innerHTML = `<i></i><em>${s.label}</em>`;
  b.addEventListener('click', () => {
    scrollTo({ top: (secStartW[i] / totalW) * (spacer.offsetHeight - innerHeight) + 2, behavior: 'smooth' });
  });
  rail.appendChild(b);
});
const railBtns = [...rail.children];

const hint = document.getElementById('hint');
const tip = document.getElementById('tip');

/* linger remap: slow through the middle of a section, normal at the seams */
function remap(p, l) {
  const a = Math.min(0.85, l * 1.4);
  return p + (a / (2 * Math.PI)) * Math.sin(2 * Math.PI * p);
}

let target = 0, current = 0;
function onScroll() {
  const max = spacer.offsetHeight - innerHeight;
  target = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
  if (scrollY > 40) hint.classList.add('gone');
}
addEventListener('scroll', onScroll, { passive: true });

function scrollToU(sf) {
  const x = sf * totalW;
  let i = weights.length - 1;
  for (let k = 0; k < weights.length; k++)
    if (x < secStartW[k] + weights[k]) { i = k; break; }
  const p = Math.min(1, Math.max(0, (x - secStartW[i]) / weights[i]));
  const q = remap(p, SECTIONS[i].linger || 0);
  return { u: gateU[i] + (gateU[i + 1] - gateU[i]) * q, i, p };
}

/* --------------------------------------------------- pointer & hotspots -- */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDirty = false, hovered = null, pointerPx = { x: 0, y: 0 };

function trackPointer(e) {
  const r = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  pointerPx = { x: e.clientX, y: e.clientY };
  pointerDirty = true;
}
function raycastHotspot() {
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(rayTargets, false);
  for (const hit of hits) {
    const cand = hit.object.userData.h;
    if (cand && cand.room && !cand.room.visible) continue;
    if (hit.distance > 80) continue;
    return cand;
  }
  return null;
}
if (coarse) {
  // touch: a tap on a link satellite opens it directly; anything else goes to
  // the spotlight card.
  // Listen on the canvas itself: iOS Safari only dispatches click for taps on
  // elements it considers clickable (window/document listeners never fire).
  // cursor:pointer feeds the same clickability heuristic; invisible on touch.
  canvas.style.cursor = 'pointer';
  canvas.addEventListener('click', (e) => {
    // fat-finger tolerance: retry the raycast around the tap point
    let h = null;
    for (const [dx, dy] of [[0, 0], [-18, 0], [18, 0], [0, -18], [0, 18], [-13, -13], [13, -13], [-13, 13], [13, 13]]) {
      trackPointer({ clientX: e.clientX + dx, clientY: e.clientY + dy });
      const c = raycastHotspot();
      if (c && c.info.href) { h = c; break; }
      if (c && dx === 0 && dy === 0) pinSpot(c);
    }
    if (h) open(h.info.href, '_blank', 'noopener');
  });
} else {
  addEventListener('pointermove', trackPointer);
  addEventListener('pointerdown', trackPointer);
  addEventListener('click', () => {
    if (hovered && hovered.info.href) open(hovered.info.href, '_blank', 'noopener');
  });
}

/* ---------------------------------------------------- touch: guided tour --
   No cursor on a phone, so the scroll does the pointing: whatever is about to
   pass the camera lights up and introduces itself in a card at the top. A tap
   pins something else for a few seconds; a sideways drag looks around. */
const spot = document.getElementById('spot');
let spotNext = 0, pinUntil = 0, swayX = 0, swayY = 0;
let lookYaw = 0, dragging = false;
const _hp = new THREE.Vector3();
function showSpot(h) {
  if (h === hovered) return;
  setHover(h);
  spot.classList.toggle('show', !!h);
  if (!h) return;
  const acc = '#' + new THREE.Color(h.info.accent).getHexString();
  spot.style.setProperty('--acc', acc);
  spot.innerHTML = `${iconHTML(h.info.icon)}<div><b>${h.info.title}</b><p>${h.info.body}</p>${liveHTML(h.info.id)}</div>`;
}
function pinSpot(h) { showSpot(h); pinUntil = performance.now() + 4000; }
function spotCheck(now, sec) {
  if (now < spotNext || now < pinUntil) return;
  spotNext = now + 120;
  let best = null, bestScore = SECTIONS[sec].id === 'campus' ? 34 : 7;
  if (scrollY > 40 && sec < SECTIONS.length - 1) for (const h of hotspots) {
    if (h.info.href || !h.room.visible) continue;
    h.mesh.getWorldPosition(_hp).applyMatrix4(camera.matrixWorldInverse);
    const depth = -_hp.z;
    if (depth < 3 || Math.abs(_hp.x) > depth * 0.95) continue;
    // left and right cabinets share a depth; the offset makes them take turns
    const score = Math.abs(depth - (_hp.x > 0 ? 9.4 : 11.6)) + Math.abs(_hp.y) * 0.4;
    if (score < bestScore) { best = h; bestScore = score; }
  }
  showSpot(best);
}
if (coarse) {
  let x0 = 0, y0 = 0, yaw0 = 0;
  canvas.addEventListener('touchstart', (e) => {
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; yaw0 = lookYaw;
  }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    if (!dragging && Math.abs(dx) < Math.max(12, Math.abs(dy) * 1.4)) return;
    dragging = true;
    lookYaw = Math.max(-1, Math.min(1, yaw0 + (dx / innerWidth) * 1.5));
  }, { passive: true });
  for (const t of ['touchend', 'touchcancel']) canvas.addEventListener(t, () => { dragging = false; }, { passive: true });
}

/* Start sharp, and give up resolution only if the device cannot keep up. */
let ftT = 0, ftN = 0;
function watchFrameTime(now) {
  if (!ftT || document.hidden) { ftT = now; ftN = 0; return; }
  if (++ftN < 90) return;
  const avg = (now - ftT) / ftN; ftT = now; ftN = 0;
  if (avg > 24 && avg < 200 && dpr > 1) {
    dpr = Math.max(1, dpr - 0.25);
    renderer.setPixelRatio(dpr);
    if (composer) composer.setPixelRatio(dpr);
    applyResize();
  }
}


function setHover(h) {
  if (hovered === h) return;
  if (hovered) {
    if (hovered.edges) { hovered.edges.visible = false; hovered.mesh.material.opacity = 0; }
    if (hovered.mesh.isSprite) { const s = satellites.find((q) => q.spr === hovered.mesh); if (s) s.hover = false; }
  }
  hovered = h;
  if (h) {
    if (h.edges) { h.edges.visible = true; h.mesh.material.opacity = 0.09; }
    if (h.mesh.isSprite) { const s = satellites.find((q) => q.spr === h.mesh); if (s) s.hover = true; }
    const acc = '#' + new THREE.Color(h.info.accent).getHexString();
    if (coarse) return;
    tip.innerHTML = `${iconHTML(h.info.icon)}<b style="color:${acc}">${h.info.title}</b><p>${h.info.body}</p>${liveHTML(h.info.id)}` +
      (h.info.href ? `<span class="go">click to open ↗</span>` : '');
    tip.style.opacity = 1;
    document.body.style.cursor = h.info.href ? 'pointer' : 'default';
  } else {
    tip.style.opacity = 0;
    document.body.style.cursor = '';
  }
}

function placeTip() {
  if (!hovered) return;
  const pad = 16, w = tip.offsetWidth, hgt = tip.offsetHeight;
  let x = pointerPx.x + pad, y = pointerPx.y + pad;
  if (x + w > innerWidth - 8) x = pointerPx.x - w - pad;
  if (y + hgt > innerHeight - 8) y = pointerPx.y - hgt - pad;
  tip.style.transform = `translate(${x}px, ${y}px)`;
}

function hoverCheck() {
  if (coarse || !pointerDirty) return;
  pointerDirty = false;
  setHover(raycastHotspot());
  placeTip();
}

/* --------------------------------------------------------------- animate */
const focusV = new THREE.Vector3(), tanV = new THREE.Vector3(), lookV = new THREE.Vector3();
let lastT = performance.now();
let activeSec = -1;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function setCopy(i, p) {
  secEls.forEach((el, k) => {
    let o = 0;
    if (k === i) {
      const inE = k === 0 ? 1 : smooth(0.14, 0.32, p);
      const outE = k === SECTIONS.length - 1 ? 1 : 1 - smooth(0.72, 0.92, p);
      o = Math.min(inE, outE);
    }
    el.style.opacity = o.toFixed(3);
    el.style.visibility = o > 0.01 ? 'visible' : 'hidden';
    el.style.transform = `translateY(${(1 - o) * 14}px)`;
  });
  if (i !== activeSec) {
    activeSec = i;
    document.body.dataset.sec = SECTIONS[i].id;
    railBtns.forEach((b, k) => b.classList.toggle('on', k === i));
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;

  current += (target - current) * (1 - Math.exp(-dt * 5.2));
  if (Math.abs(target - current) < 0.00004) current = target;

  const { u, i, p } = scrollToU(current);
  const pos = curve.getPointAt(Math.min(u, 0.99995));
  camera.position.copy(pos);

  const ahead = curve.getPointAt(Math.min(u + 0.006, 1));
  lookV.copy(ahead);
  const S = SECTIONS[i];
  if (S.focus) {
    let w = S.fs * Math.sin(Math.min(1, p * 1.2) * Math.PI);
    if (i === 0) w = 0.94 * (1 - smooth(0.3, 0.8, p));   // start on the desk, then turn to the door
    if (i === SECTIONS.length - 1)
      w = S.fs * smooth(0.02, 0.18, p) * (1 - smooth(0.72, 0.94, p));
    focusV.set(...S.focus);
    lookV.lerp(focusV, Math.min(1, Math.max(0, w)));
  }
  camera.lookAt(lookV);
  camera.position.y += Math.sin(now * 0.0011) * 0.04;
  if (coarse) {
    if (!dragging) lookYaw *= Math.exp(-dt * 1.6);
    camera.rotateY(lookYaw);
  } else {
    // cursor parallax: the head turns a little toward the pointer
    const k = 1 - Math.exp(-dt * 4);
    swayX += (pointer.x - swayX) * k; swayY += (pointer.y - swayY) * k;
    camera.rotateY(-swayX * 0.07); camera.rotateX(swayY * 0.04);
  }

  headlight.position.copy(camera.position).add(tanV.subVectors(ahead, pos).setLength(2));
  if (!coarse)   // and the headlight becomes a torch that follows it
    headlight.position.add(tanV.set(swayX * 3.2, swayY * 1.8, 0).applyQuaternion(camera.quaternion));

  const far = (i >= 5) ? 420 : (i === 4 ? 190 : 120);
  scene.fog.far += (far - scene.fog.far) * (1 - Math.exp(-dt * 3));

  const cz = camera.position.z;
  for (const r of rooms)
    r.group.visible = cz < r.zmin + r.margin && cz > r.zmax - r.margin;

  ledUniforms.uTime.value = now / 1000;
  for (const s of spin) {
    s.o.rotation[s.ax] += s.v * dt;
    if (s.bob) s.o.position.y = s.baseY + Math.sin(now * 0.0012) * s.bob;
  }
  // satellites orbit the beacon (terrace-local: beacon at y 3.4)
  const t = now / 1000;
  if (coarse && i === 6) {
    // phones in the finale: dock the badges in a grid in front of the camera,
    // the orbit keeps 2-3 of them off a portrait screen at any moment
    camera.getWorldDirection(_sf);
    _sr.crossVectors(_sf, camera.up).normalize();
    _su.crossVectors(_sr, _sf).normalize();
    satellites.forEach((s, k) => {
      const [gx, gy] = SAT_GRID[k];
      const bob = Math.sin(t * 1.3 + k * 1.7) * 0.15;
      _sv.copy(camera.position).addScaledVector(_sf, 8)
         .addScaledVector(_sr, gx).addScaledVector(_su, gy + bob);
      s.spr.parent.worldToLocal(_sv);
      s.spr.position.lerp(_sv, 1 - Math.exp(-dt * 6));
      s.spr.scale.x += (s.base - s.spr.scale.x) * 0.2;
      s.spr.scale.y = s.spr.scale.x;
    });
  } else {
    for (const s of satellites) {
      const a = s.phase + t * s.speed * Math.PI * 2 * 0.28;
      s.spr.position.set(Math.cos(a) * s.r, 3.4 + Math.sin(a * 1.7 + s.incline) * 1.6, Math.sin(a) * s.r);
      const sc = s.base * (s.hover ? 1.35 : 1);
      s.spr.scale.x += (sc - s.spr.scale.x) * 0.2;
      s.spr.scale.y = s.spr.scale.x;
    }
  }

  if (coarse) fitCanvasHeight();
  hoverCheck();
  if (coarse) spotCheck(now, i);
  setCopy(i, p);
  watchFrameTime(now);
  liveTick(now);

  if (composer) composer.render(); else renderer.render(scene, camera);

  if (!booted) { booted = true; requestAnimationFrame(revealWorld); }
}

// first frame (and its shader compiles) is done; drop the boot loader on the
// next frame so it fades over pixels that are actually on screen
let booted = false;
function revealWorld() { document.body.classList.add('ready'); }

/* ------------------------------------------------------------- resize etc */
let lastW = innerWidth;
function applyResize() {
  lastW = innerWidth;
  ({ w: VW, h: VH } = viewSize());
  camera.aspect = VW / VH;
  camera.fov = fovFor(VW, VH);
  frameView();
  camera.updateProjectionMatrix();
  renderer.setSize(VW, VH, false);
  if (composer) composer.setSize(VW, VH);
  ledUniforms.uPx.value = VH;
  layout();
  onScroll();
}
addEventListener('resize', () => {
  if (coarse && innerWidth === lastW) {
    // iOS URL-bar collapse: fitCanvasHeight tracks the animation per frame;
    // just match the drawing buffer once the bar settles
    scheduleBufferSync();
    return;
  }
  applyResize();
});
addEventListener('orientationchange', () => {
  lastW = 0; vpHwm = 0; canvas.style.height = '';
  dispatchEvent(new Event('resize'));
});

document.addEventListener('visibilitychange', () => { lastT = performance.now(); });

function staticFallback() {
  document.body.classList.add('static');
  revealWorld();
  overlay.classList.add('stack');
}

window.__sw = { camera, rooms, curve, gateU, scrollToU, satellites, hotspots, THREE, get cur() { return current; } };

if (reduce) {
  staticFallback();
  const { u } = scrollToU(0.06);
  camera.position.copy(curve.getPointAt(u));
  camera.lookAt(curve.getPointAt(u + 0.01));
  renderer.render(scene, camera);
  secEls.forEach((el) => { el.style.opacity = 1; el.style.visibility = 'visible'; el.style.transform = 'none'; });
} else {
  onScroll();
  startLive();
  requestAnimationFrame(frame);
}
