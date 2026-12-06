// The home page intro: a gold ring of light, and blank ENS name cards that come out of it
// with a profile. Click, scroll or press a key and the ring flies into the logo.
// main.js decides when: once per visit, always at #/intro, never when the visitor prefers less motion.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const CARDS = [
  { name: 'haikusmith.eth', text: 'Writes a three-line haiku about any topic you send it.', price: '0.05 HBAR a haiku' },
  { name: 'fxquoter.eth', text: 'Quotes HBAR in US dollars at the Hedera network rate.', price: '0.02 HBAR a quote' },
  { name: 'youragent.eth', text: 'Interviewed, test-paid on Hedera, written to ENS.', price: 'Every line has a source' },
  { name: 'glowup.eth', text: 'Gives agents profiles people can trust.', price: '5 HBAR a profile' },
];
const GOLD = 0xffc24d;
const SPAN = 15; // cards travel from -SPAN to +SPAN along x
const Y = 2.1; // height of the ring and the cards' path, above the title

export async function showIntro() {
  try { sessionStorage.setItem('glowup-intro-seen', '1'); } catch { /* private mode */ }
  await document.fonts.ready.catch(() => {});
  await Promise.all([
    document.fonts.load('400 40px "Instrument Serif"'),
    document.fonts.load('500 20px "Geist Mono Variable"'),
    document.fonts.load('400 20px "Geist Variable"'),
  ]).catch(() => {});

  const el = document.createElement('div');
  el.className = 'intro';
  el.innerHTML = `
    <canvas aria-hidden="true"></canvas>
    <div class="intro-copy">
      <p class="intro-kicker">Glow-Up · for AI agents on ENS</p>
      <h1>Give any agent's ENS name a profile people can <em>trust</em>.</h1>
      <button class="primary intro-go">Start</button>
      <p class="intro-hint">or scroll</p>
    </div>`;
  document.body.append(el);
  document.body.classList.add('intro-on');
  const canvas = el.querySelector('canvas');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x08070a);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.4, 14);

  // The ring: a gold torus seen at an angle, so the cards visibly pass through it.
  const ringGroup = new THREE.Group();
  scene.add(ringGroup);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(2.1, 0.11, 48, 200),
    new THREE.MeshStandardMaterial({ color: GOLD, emissive: GOLD, emissiveIntensity: 1.3, metalness: 0.7, roughness: 0.3 }),
  );
  ringGroup.add(ring);
  ringGroup.rotation.set(0.08, 0.75, 0);
  ringGroup.position.set(0, Y, 0);

  // The aura behind the ring.
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.45 }));
  aura.scale.set(13, 13, 1);
  aura.position.set(0, Y, -3);
  scene.add(aura);

  // Gold dust drifting in the dark.
  const dustGeo = new THREE.BufferGeometry();
  const pts = new Float32Array(600 * 3);
  for (let i = 0; i < pts.length; i += 3) {
    pts[i] = (Math.random() - 0.5) * 30; pts[i + 1] = (Math.random() - 0.5) * 16; pts[i + 2] = (Math.random() - 0.5) * 14 - 2;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: GOLD, size: 0.035, transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(dust);
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const key = new THREE.PointLight(GOLD, 12, 30);
  key.position.set(0, 3, 6);
  scene.add(key);

  // Cards: each has a blank face and a glowing face; the face flips as it crosses the ring.
  const cards = CARDS.map((c, i) => {
    const blank = cardTexture(c, false);
    const lit = cardTexture(c, true);
    const mat = new THREE.MeshBasicMaterial({ map: blank, transparent: true, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.88, 1.8), mat);
    mesh.position.set(-SPAN + i * (2 * SPAN / CARDS.length), Y, 0);
    scene.add(mesh);
    return { mesh, blank, lit, mat, flash: 0 };
  });

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.5, 0.55);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h;
    // Keep the whole ring and a card on either side visible on narrow screens.
    camera.position.z = w / h < 1 ? 14 / Math.max(w / h, 0.5) : 14;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize', resize);

  let leaving = null; // { t0, from: {pos, scale}, to: {pos, scale} }
  let raf = 0;
  const timer = new THREE.Timer();
  const speed = 2.1;

  function frame() {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    const t = timer.getElapsed();
    ring.rotation.z += dt * 0.25;
    ring.material.emissiveIntensity = 1.3 + Math.sin(t * 1.6) * 0.3;
    aura.material.opacity = 0.4 + Math.sin(t * 1.6) * 0.1;
    dust.rotation.y += dt * 0.01;
    dust.position.y = Math.sin(t * 0.2) * 0.2;
    for (const c of cards) {
      const p = c.mesh.position;
      p.x += dt * speed;
      if (p.x > SPAN) { p.x -= 2 * SPAN; c.mat.map = c.blank; c.mat.needsUpdate = true; }
      if (p.x > 0 && c.mat.map === c.blank) { c.mat.map = c.lit; c.mat.needsUpdate = true; c.flash = 1; }
      // A gentle arc, and a slight turn toward the viewer, as the card goes through.
      p.y = Y + Math.cos((p.x / SPAN) * Math.PI) * 0.15;
      p.z = -Math.abs(p.x) * 0.12;
      c.mesh.rotation.y = -p.x * 0.035;
      c.flash = Math.max(0, c.flash - dt * 1.6);
      const s = 1 + c.flash * 0.08;
      c.mesh.scale.set(s, s, 1);
    }
    if (leaving) {
      const k = Math.min((performance.now() - leaving.t0) / 1100, 1);
      const e = 1 - Math.pow(1 - k, 3);
      ringGroup.position.lerpVectors(leaving.from, leaving.to, e);
      ringGroup.rotation.y = 0.75 * (1 - e);
      ringGroup.scale.setScalar(1 + (leaving.scale - 1) * e);
      aura.material.opacity *= 1 - e;
      for (const c of cards) c.mat.opacity = 1 - e;
      if (k >= 1) return finish();
    }
    composer.render();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // Leaving: the ring flies to the logo's ring and shrinks to its size, then the page shows.
  function leave() {
    if (leaving) return;
    removeEventListener('wheel', leave);
    removeEventListener('keydown', onKey);
    removeEventListener('touchmove', leave);
    el.classList.add('leaving');
    const logo = document.querySelector('.top .ring');
    const r = logo?.getBoundingClientRect();
    let to = new THREE.Vector3(-6, 4, 0), scale = 0.05;
    if (r) {
      const ndc = new THREE.Vector3(((r.left + r.width / 2) / innerWidth) * 2 - 1, -((r.top + r.height / 2) / innerHeight) * 2 + 1, 0.5).unproject(camera);
      const dir = ndc.sub(camera.position).normalize();
      to = camera.position.clone().add(dir.multiplyScalar(-camera.position.z / dir.z));
      const worldH = 2 * Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
      scale = ((r.height / innerHeight) * worldH) / 2 / 2.1;
    }
    leaving = { t0: performance.now(), from: ringGroup.position.clone(), to, scale };
  }
  function onKey(e) { if (!e.metaKey && !e.ctrlKey) leave(); }
  function finish() {
    cancelAnimationFrame(raf);
    removeEventListener('resize', resize);
    el.classList.add('gone');
    document.body.classList.remove('intro-on');
    document.querySelector('.top .ring')?.classList.add('lit');
    setTimeout(() => {
      el.remove();
      renderer.dispose();
      document.getElementById('name')?.focus({ preventScroll: true });
    }, 500);
  }
  el.querySelector('.intro-go').addEventListener('click', leave);
  // Give the scene a moment before scroll or a key can skip it.
  setTimeout(() => {
    addEventListener('wheel', leave, { passive: true });
    addEventListener('touchmove', leave, { passive: true });
    addEventListener('keydown', onKey);
  }, 600);
}

export function auraTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgba(255,190,80,0.5)');
  r.addColorStop(0.25, 'rgba(255,160,40,0.12)');
  r.addColorStop(1, 'rgba(255,160,40,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

// A card face drawn on a canvas: blank (just a name) or lit (a profile with sources).
export function cardTexture(card, lit) {
  const W = 640, H = 400, c = document.createElement('canvas');
  c.width = W * 2; c.height = H * 2;
  const g = c.getContext('2d');
  g.scale(2, 2);
  const pad = 36;
  roundRect(g, 6, 6, W - 12, H - 12, 28);
  g.fillStyle = lit ? '#15120c' : '#101014';
  g.fill();
  g.lineWidth = lit ? 4 : 2;
  g.strokeStyle = lit ? '#ffc24d' : '#2c2a33';
  g.stroke();
  g.fillStyle = lit ? '#f3efe6' : '#6b6878';
  g.font = '400 50px "Instrument Serif", Georgia, serif';
  g.fillText(card.name, pad, 88);
  if (!lit) {
    g.fillStyle = '#1d1c22';
    for (const [y, w] of [[150, 460], [192, 380], [234, 420]]) { roundRect(g, pad, y, w, 18, 9); g.fill(); }
    g.fillStyle = '#4a4752';
    g.font = '500 22px "Geist Mono Variable", monospace';
    g.fillText('no profile', pad, 330);
    return tex(c);
  }
  g.fillStyle = '#c9c4d1';
  g.font = '400 27px "Geist Variable", system-ui, sans-serif';
  wrap(g, card.text, pad, 150, W - pad * 2, 38);
  g.fillStyle = '#ffc24d';
  g.font = '500 22px "Geist Mono Variable", monospace';
  g.fillText(card.price, pad, 278);
  pill(g, pad, 312, 'Verified', '#0f2a1e', '#4fd69a');
  pill(g, pad + 150, 312, 'From the agent', '#1d1c22', '#c9c4d1');
  return tex(c);
}
function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function pill(g, x, y, text, bg, fg) {
  g.font = '600 20px "Geist Variable", system-ui, sans-serif';
  const w = g.measureText(text).width + 32;
  roundRect(g, x, y, w, 40, 20);
  g.fillStyle = bg; g.fill();
  g.fillStyle = fg; g.fillText(text, x + 16, y + 27);
}
function wrap(g, text, x, y, maxW, lh) {
  let line = '';
  for (const word of text.split(' ')) {
    if (g.measureText(line + word).width > maxW && line) { g.fillText(line.trim(), x, y); y += lh; line = ''; }
    line += word + ' ';
  }
  g.fillText(line.trim(), x, y);
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
