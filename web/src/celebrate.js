// The moment a profile is written: the owner's own name card goes through the ring of light
// and comes out with its new description. Plays once per job, in the visitor's browser.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { auraTexture, cardTexture } from './intro.js';

const GOLD = 0xffc24d;
const DUR = 4.5;

export async function celebrate({ name, description }) {
  await document.fonts.ready.catch(() => {});
  const el = document.createElement('div');
  el.className = 'celebrate';
  el.innerHTML = `<canvas aria-hidden="true"></canvas><p class="celebrate-line"></p>`;
  el.querySelector('.celebrate-line').textContent = `${name} has its glow-up.`;
  document.body.append(el);

  const renderer = new THREE.WebGLRenderer({ canvas: el.querySelector('canvas'), antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.3, 13);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.11, 48, 200),
    new THREE.MeshStandardMaterial({ color: GOLD, emissive: GOLD, emissiveIntensity: 1.2, metalness: 0.7, roughness: 0.3 }));
  ring.rotation.set(0.06, 0.7, 0);
  scene.add(ring);
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }));
  aura.scale.set(12, 12, 1);
  aura.position.z = -3;
  scene.add(aura);
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));

  const text = (description || 'Interviewed, test-paid on Hedera, written to ENS.').slice(0, 110);
  const blank = cardTexture({ name, text: '' }, false);
  const lit = cardTexture({ name, text, price: 'Written to ENS · just now' }, true);
  const mat = new THREE.MeshBasicMaterial({ map: blank, transparent: true, toneMapped: false });
  const card = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2), mat);
  scene.add(card);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.5, 0.55));
  composer.addPass(new OutputPass());
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.position.z = camera.aspect < 1 ? 13 / Math.max(camera.aspect, 0.55) : 13;
    camera.updateProjectionMatrix();
  };
  resize();
  addEventListener('resize', resize);

  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const t0 = performance.now();
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    el.classList.add('gone');
    removeEventListener('resize', resize);
    setTimeout(() => { el.remove(); renderer.dispose(); }, 500);
  };
  el.addEventListener('click', finish);

  (function frame() {
    if (done) return;
    const t = (performance.now() - t0) / 1000;
    const s = ease(clamp((t - 0.3) / 2.2));
    card.position.set(-5 + 5 * s, 0, 0.2 + s * 1.6);
    card.rotation.y = 0.35 * (1 - s);
    if (card.position.x > -0.6 && mat.map === blank) { mat.map = lit; mat.needsUpdate = true; }
    const flash = Math.max(0, 1 - Math.abs(card.position.x + 0.3) / 1.2);
    ring.rotation.z = t * 0.3;
    ring.material.emissiveIntensity = 1.1 + flash * 1.1;
    ring.scale.setScalar(1 + clamp((t - 2.4) / 1.2) * 0.08);
    aura.material.opacity = 0.35 + flash * 0.3;
    el.querySelector('.celebrate-line').style.opacity = String(clamp((t - 2.3) / 0.5));
    composer.render();
    if (t > DUR) return finish();
    requestAnimationFrame(frame);
  })();
}
