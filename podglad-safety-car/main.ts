/** Strona do obejrzenia Safety Cara bez uruchamiania gry. Nie jest częścią gry. */
import '@fontsource-variable/archivo';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadSafetyCar, SafetyCar, type Signal } from '../src/render/safety-car/safety-car.ts';
import { SafetyCarWheels } from '../src/render/safety-car/wheels.ts';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('canvas'), antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 600);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = 1.54;
controls.minDistance = 4;
controls.maxDistance = 140;

const state = {
  view: 'near',
  night: 0,
  signal: 'orange' as Signal,
  speed: 0,
  steer: 0,
  lights: true,
  brake: false,
  bar: true,
  far: false,
};

/** Niebo do odbić: jasny horyzont, chmury i ziemia; nocą kilka lamp nad torem. */
function sky(night: boolean): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 512);
  const stops = night
    ? [
        ['0', '#070a16'],
        ['.46', '#1b2340'],
        ['.5', '#2a2c38'],
        ['.52', '#121214'],
        ['1', '#0b0b0c'],
      ]
    : [
        ['0', '#4f86c4'],
        ['.35', '#a9cbe8'],
        ['.49', '#f3f4ef'],
        ['.505', '#8d8f8a'],
        ['.6', '#5e5f60'],
        ['1', '#4a4b4c'],
      ];
  for (const [at, colour] of stops) g.addColorStop(Number(at), colour!);
  x.fillStyle = g;
  x.fillRect(0, 0, 1024, 512);
  x.filter = night ? 'blur(3px)' : 'blur(14px)';
  x.fillStyle = night ? '#fff' : 'rgba(255,255,255,.85)';
  for (let i = 0; i < 9; i++) {
    if (night) x.fillRect(i * 114 + 30, 130 + (i % 3) * 22, 34, 12);
    else x.fillRect((i * 331) % 1024, 60 + ((i * 53) % 120), 150 + (i % 3) * 60, 26);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(t).texture;
  t.dispose();
  pmrem.dispose();
  return env;
}
const skies = [sky(false), sky(true)] as const;

const sun = new THREE.DirectionalLight('#fff3df', 3);
sun.position.set(-9, 16, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 40 });
const ambient = new THREE.HemisphereLight('#cfe0f2', '#6b6860', 1);
scene.add(sun, ambient);

/** Asfalt z ziarnem i białymi liniami, przesuwany pod autem, żeby było widać jazdę. */
const road = ((): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> => {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const x = c.getContext('2d')!;
  const px = x.createImageData(1024, 1024);
  for (let i = 0; i < px.data.length; i += 4) {
    const v = 92 + ((Math.imul(i ^ (i >>> 7), 2654435761) >>> 24) / 255) * 34;
    px.data.set([v, v, v + 2, 255], i);
  }
  x.putImageData(px, 0, 0);
  x.fillStyle = '#e8e6df';
  for (const z of [212, 806]) x.fillRect(0, z, 1024, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 1);
  t.anisotropy = 16;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 20).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, envMapIntensity: 0.4 }),
  );
  m.receiveShadow = true;
  return m;
})();
const land = new THREE.Mesh(
  new THREE.CircleGeometry(300, 40).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.3 }),
);
land.position.y = -0.05;
scene.add(road, land);

const car = new SafetyCar(await loadSafetyCar());
const wheels = new SafetyCarWheels();
scene.add(car.g);

function daylight(): void {
  const night = state.night === 1;
  scene.environment = skies[state.night as 0 | 1];
  scene.background = new THREE.Color(night ? '#0b0f1c' : '#c3d3df');
  scene.fog = new THREE.Fog(scene.background as THREE.Color, 60, 220);
  sun.color.set(night ? '#e9efff' : '#fff3df');
  sun.intensity = night ? 1.3 : 3;
  ambient.intensity = night ? 0.45 : 1;
  land.material.color.set(night ? '#4a4238' : '#7b8552');
}

function look(): void {
  const heli = state.view === 'heli';
  controls.target.set(heli ? 2 : 0, heli ? 0 : 0.6, 0);
  if (heli) camera.position.set(-31, 47, 27);
  else camera.position.set(9.6, 3.2, 8.6).multiplyScalar(stage.clientWidth < stage.clientHeight ? 1.35 : 1);
}

const inputs = { speed: $<HTMLInputElement>('#speed'), steer: $<HTMLInputElement>('#steer') };
const ticks = ['lights', 'brake', 'bar', 'far'] as const;
function sync(): void {
  for (const row of document.querySelectorAll<HTMLElement>('.row'))
    for (const b of row.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(String(state[row.dataset['set'] as keyof typeof state]) === b.value));
  inputs.speed.value = String(state.speed);
  inputs.steer.value = String(state.steer);
  $('#speedText').textContent = `${state.speed} km/h`;
  $('#steerText').textContent = state.steer
    ? `${Math.abs(state.steer)}% w ${state.steer > 0 ? 'prawo' : 'lewo'}`
    : 'na wprost';
  for (const k of ticks) $<HTMLInputElement>(`#${k}`).checked = state[k];
  car.show(state.far ? 'far' : 'race');
  car.setRoofBar(state.bar);
}
for (const row of document.querySelectorAll<HTMLElement>('.row'))
  row.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const key = row.dataset['set']!;
    Object.assign(state, { [key]: key === 'night' ? Number(b.value) : b.value });
    if (key === 'view') look();
    if (key === 'night') daylight();
    sync();
  });
for (const [k, input] of Object.entries(inputs))
  input.addEventListener('input', () => {
    Object.assign(state, { [k]: Number(input.value) });
    sync();
  });
for (const k of ticks)
  $<HTMLInputElement>(`#${k}`).addEventListener('change', (e) => {
    state[k] = (e.target as HTMLInputElement).checked;
    sync();
  });

let time = 0;
let flap = 0;
function step(dt: number): void {
  time += dt;
  const speed = state.speed / 3.6;
  wheels.roll(speed * dt, speed, (state.steer / 100) * 0.058);
  flap += ((state.brake ? 1 : 0) - flap) * (1 - Math.exp(-9 * dt));
  car.setWheels(wheels);
  car.set({
    signal: state.signal,
    brake: state.brake ? 1 : 0,
    lights: state.lights,
    night: state.night,
    time,
    flap,
    forward: state.brake ? -9 : 0,
    sideways: (state.steer / 100) * Math.min(speed / 25, 1) * 11,
  });
  road.material.map!.offset.x = (road.material.map!.offset.x + (speed * dt) / 20) % 1;
}

function draw(): void {
  const { clientWidth: w, clientHeight: h } = stage;
  const ratio = Math.min(devicePixelRatio, 2);
  if (renderer.domElement.width !== Math.floor(w * ratio) || renderer.domElement.height !== Math.floor(h * ratio)) {
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  controls.update();
  renderer.render(scene, camera);
}

daylight();
look();
sync();
let frames = 0;
let since = performance.now();
let last = since;
function frame(now: number): void {
  step(Math.min((now - last) / 1000, 0.1));
  last = now;
  draw();
  frames++;
  if (now - since > 1000) {
    $('#info').textContent = `Płynność: ${Math.round((frames * 1000) / (now - since))} klatek na sekundę`;
    frames = 0;
    since = now;
  }
  requestAnimationFrame(frame);
}
if (!location.hash.includes('test')) requestAnimationFrame(frame);
Object.assign(window, {
  podglad: { state, sync, daylight, look, step, draw, camera, controls, car, renderer, scene, THREE },
});
