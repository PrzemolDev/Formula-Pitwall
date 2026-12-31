/**
 * Panele świetlne, światła startowe i światło wyjazdu z alei. Panele to jedna siatka powielona we wszystkich
 * miejscach, a stan każdego panelu jest liczbą, więc zmiana flagi nie tworzy żadnych obiektów.
 */
import * as THREE from 'three';
import { KEPT_SHARP } from '../scene/motion-blur.ts';
import { WALL_MOUNT } from './ground.ts';
import { FONT, type Frame } from './kit.ts';
import type { TrackObject } from './objects.ts';
import { SIGNALS, type Signal } from './signals.ts';
import { TILT, TURN, type Kit } from './signs.ts';

const HOUSING = '#121316';
const STEEL = '#3a3e45';
const RIM = '#6d737c';
/** Wielkość świecącej części (m); w ulicach panel jest mniejszy. */
const PANEL = { width: 2.7, height: 1.7, foot: 2 };
/** Panel nad skrajem jezdni wisi na takiej wysokości (m), że auto mieści się pod nim z zapasem. */
const OVER_ROAD = 3.5;
/** W nocy ten sam sygnał wystarczy ciemniejszy, żeby poświata nie zalewała drogi i auta z przodu. */
const GAIN = { day: 1.12, night: 0.82 };
/** Liczba diod w poziomie i w pionie. */
const LEDS = [48, 30] as const;

/** Obraz panelu: kolor i znak, dwie klatki migania. Znak pozwala rozróżnić sygnały bez rozpoznawania barw. */
function picture(x: CanvasRenderingContext2D, signal: Signal, second: boolean): void {
  const [w, h] = LEDS;
  const fill = (c: string, a = 0, b = 0, cw: number = w, ch: number = h): void => {
    x.fillStyle = c;
    x.fillRect(a, b, cw, ch);
  };
  const text = (t: string, c: string, size: number): void => {
    x.fillStyle = c;
    x.font = `900 ${size}px ${FONT}`;
    x.fillText(t, w / 2, h * 0.56, w - 6);
  };
  fill('#050506');
  if (signal === 'yellow') {
    // na przemian pełne pole i sama ramka: znak zostaje na obu klatkach
    fill('#ffc400');
    if (second) fill('#1a1400', 3, 3, w - 6, h - 6);
    const ink = second ? '#ffc400' : '#0a0800';
    fill(ink, w / 2 - 3, 5, 6, 13);
    fill(ink, w / 2 - 3, 21, 6, 5);
  } else if (signal === 'green') {
    fill('#00b84a');
    x.strokeStyle = '#eafff0';
    x.lineWidth = 5;
    for (const y of [13, 24]) {
      x.beginPath();
      x.moveTo(w / 2 - 11, y);
      x.lineTo(w / 2, y - 8);
      x.lineTo(w / 2 + 11, y);
      x.stroke();
    }
  } else if (signal === 'red') {
    fill('#ff1a10');
    if (second) fill('#200200', 3, 3, w - 6, h - 6);
    fill(second ? '#ff1a10' : '#ffffff', 10, h / 2 - 4, w - 20, 8);
  } else if (signal === 'blue') {
    fill('#0b5cff');
    x.strokeStyle = second ? '#0b5cff' : '#e8f0ff';
    x.lineWidth = 6;
    x.beginPath();
    x.moveTo(4, h - 2);
    x.lineTo(w - 4, 2);
    x.stroke();
  } else if (signal === 'sc' || signal === 'vsc') {
    if (!second) {
      fill('#ffc400');
      fill('#050506', 3, 3, w - 6, h - 6);
    }
    text(signal.toUpperCase(), '#ffffff', signal === 'sc' ? 26 : 22);
  }
}

function pictures(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [LEDS[0] * 2, LEDS[1] * SIGNALS.length];
  const x = canvas.getContext('2d')!;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  SIGNALS.forEach((signal, row) => {
    for (const second of [false, true]) {
      x.save();
      x.beginPath();
      x.rect(second ? LEDS[0] : 0, row * LEDS[1], ...LEDS);
      x.clip();
      x.translate(second ? LEDS[0] : 0, row * LEDS[1]);
      picture(x, signal, second);
      x.restore();
    }
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

const plate = (matrices: readonly THREE.Matrix4[], material: THREE.Material): THREE.InstancedMesh => {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.frustumCulled = false;
  return mesh;
};

export class LightPanels {
  readonly group = new THREE.Group();
  /** Panele w kolejności jazdy: z nich wynika, który pokazuje ostrzeżenie. */
  readonly places: readonly TrackObject[];
  private readonly screens: THREE.InstancedMesh;
  private readonly states: THREE.InstancedBufferAttribute;
  private readonly image = pictures();
  private readonly blink = { value: 0 };
  private readonly gain = { value: GAIN.day };
  private readonly parts: THREE.InstancedMesh[];

  constructor(kit: Kit) {
    const { ground, sharp: solids } = kit;
    this.places = [...kit.of('panel')].sort((a, b) => a.s - b.s);
    const faces: THREE.Matrix4[] = [];
    const halos: THREE.Matrix4[] = [];
    for (const place of this.places) {
      const stand = ground.board(place, PANEL.width);
      const usual = stand.wall ? 0.82 : 1;
      const yaw = TURN + ground.turn(place.s) * 0.7;
      const at = (away: number): Frame => ground.frame(place.s, place.side * away, { yaw });
      const half = (PANEL.width * usual) / 2 + 0.2;
      const outline = at(stand.away)
        .tilted(0, 0, 0, TILT * 0.92)
        .corners([-half, half], [-0.14, PANEL.height * usual + 0.2], 0);
      // w tunelu między ścianą a jezdnią nie ma miejsca, więc panel wisi wyżej, nad samym skrajem jezdni
      const low = ground.beforeHouse(stand, place, outline);
      const hung = low.scale < 0.75;
      const { away, scale } = hung ? ground.beforeHouse(stand, place, outline, 1) : low;
      const k = usual * scale;
      const [w, h] = [(PANEL.width * k) / 2, PANEL.height * k];
      const foot = (hung ? OVER_ROAD : stand.wall ? WALL_MOUNT + 0.5 : PANEL.foot) + (place.up ?? 0);
      const base = at(away);
      const face = base.tilted(0, foot, 0, TILT * 0.92);
      // skrzynka z jaśniejszą ramą, daszkiem i żebrami chłodzenia; ramę widać także wtedy, gdy panel nie świeci
      solids.box(face, [-w - 0.14, w + 0.14], [-0.14, h + 0.14], [0.02, 0.34], HOUSING);
      for (const r of [-w - 0.14, w + 0.05]) solids.box(face, [r, r + 0.09], [-0.14, h + 0.14], [-0.04, 0.02], RIM);
      for (const u of [-0.14, h + 0.05]) solids.box(face, [-w - 0.14, w + 0.14], [u, u + 0.09], [-0.04, 0.02], RIM);
      solids.box(face, [-w - 0.2, w + 0.2], [h + 0.14, h + 0.2], [-0.42, 0.34], '#25282d');
      for (const r of [-w - 0.2, w + 0.14])
        solids.box(face, [r, r + 0.06], [h * 0.3, h + 0.2], [-0.3, 0.02], '#25282d');
      for (let q = 0; q < 5; q++) {
        const u = h * (0.12 + 0.19 * q);
        solids.box(face, [-w * 0.8, w * 0.8], [u, u + 0.05], [0.34, 0.42], STEEL);
      }
      // gdzie w układzie panelu jest banda, bo przy domu panel wisi trochę obok niej
      const clamp = stand.wall ? place.side * (ground.barrier(place.s, place.side) + 0.25 - away) : null;
      this.stand(solids, base, face, clamp, foot, h);
      faces.push(face.matrix(w * 2, h, 0, h / 2, -0.005));
      const corners = face.corners([-w, w], [0, h], -0.005);
      kit.spots.push({ id: place.id, s: place.s, side: place.side, face: corners, glyph: 0.6 });
      halos.push(face.matrix(w * 5, h * 3, 0, h / 2, -0.06));
    }
    this.states = new THREE.InstancedBufferAttribute(new Float32Array(faces.length), 1).setUsage(
      THREE.DynamicDrawUsage,
    );
    const uniforms = { uImage: { value: this.image }, uBlink: this.blink, uGain: this.gain };
    const vertex = `attribute float state; varying vec2 vUv; varying float vState;
      void main() { vUv = uv; vState = state; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`;
    this.screens = plate(
      faces,
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: vertex,
        // pojedyncze diody widać z bliska, a gdy są mniejsze niż piksel, zostaje gładki kolor
        fragmentShader: `uniform sampler2D uImage; uniform float uBlink; uniform float uGain; varying vec2 vUv; varying float vState;
          void main() {
            vec2 led = vUv * vec2(${LEDS[0]}.0, ${LEDS[1]}.0);
            vec2 at = (floor(led) + 0.5) / vec2(${LEDS[0]}.0, ${LEDS[1]}.0);
            float size = max(fwidth(led.x), fwidth(led.y));
            float smoothly = smoothstep(0.35, 0.9, size);
            vec2 p = mix(at, vUv, smoothly);
            float row = floor(vState + 0.5);
            vec3 c = texture2D(uImage, vec2((p.x + uBlink) * 0.5, 1.0 - (row + 1.0 - clamp(p.y, 0.02, 0.98)) / ${SIGNALS.length}.0)).rgb;
            float dot_ = 1.0 - smoothstep(0.30, 0.46, length(fract(led) - 0.5));
            // szczeliny między modułami 16×15 diod, widoczne tylko z bliska
            vec2 part = abs(fract(led / vec2(16.0, 15.0) + 0.5) - 0.5) * vec2(16.0, 15.0);
            float gap = 1.0 - 0.55 * (1.0 - smoothstep(0.12, 0.3, min(part.x, part.y))) * (1.0 - smoothly);
            c = c * mix(0.22 + 1.05 * dot_, 1.0, smoothly) * gap * uGain + vec3(0.012);
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    const halo = plate(
      halos,
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: vertex,
        fragmentShader: `uniform float uBlink; uniform float uGain; varying vec2 vUv; varying float vState;
          void main() {
            float s = floor(vState + 0.5);
            if (s < 0.5) discard;
            vec3 c = s < 1.5 || (s > 3.5 && s < 5.5) ? vec3(1.0, 0.72, 0.05) : s < 2.5 ? vec3(0.0, 0.8, 0.3) : s < 3.5 ? vec3(1.0, 0.1, 0.05) : vec3(0.1, 0.4, 1.0);
            vec2 q = abs(vUv - 0.5) * 2.0;
            float edge = 1.0 - smoothstep(0.0, 1.0, length(max(q - vec2(0.3), 0.0)) / 0.7);
            gl_FragColor = vec4(c * edge * edge * mix(0.42, 0.24, uBlink) * uGain, 1.0);
          }`,
      }),
    );
    halo.renderOrder = 14;
    this.screens.layers.enable(KEPT_SHARP);
    this.parts = [this.screens, halo];
    for (const p of this.parts) p.geometry.setAttribute('state', this.states);
    this.group.add(...this.parts);
  }

  private stand(solids: Kit['solids'], base: Frame, face: Frame, clamp: number | null, foot: number, h: number): void {
    const middle = h * 0.5;
    const f = middle * Math.sin(TILT * 0.92) + 0.3;
    if (clamp !== null) {
      // słupek zaciśnięty na bandzie i ramiona do skrzynki, więc nic nie wystaje nad jezdnię niżej niż sam panel
      const top = foot + middle * Math.cos(TILT * 0.92);
      solids.rod(base.at(clamp, WALL_MOUNT - 0.6, f), base.at(clamp, top, f), 0.08, STEEL);
      for (const r of [-0.5, 0.5]) solids.rod(base.at(clamp, top - 0.1, f), face.at(r, middle, 0.3), 0.06, STEEL, 4);
      return;
    }
    for (const r of [-0.5, 0.5]) {
      solids.rod(base.at(r, 0, f), face.at(r, middle, 0.3), 0.07, STEEL);
      solids.rod(base.at(r, foot * 0.7, f), face.at(r, h * 0.05, 0.3), 0.05, STEEL, 4);
    }
    solids.box(base, [-0.8, 0.8], [0, 0.18], [f - 0.35, f + 0.35], '#8b8f95');
    solids.rod(base.at(-0.5, 0.5, f), base.at(0.5, foot * 0.8, f), 0.035, STEEL, 4);
  }

  setNight(night: boolean): void {
    this.gain.value = night ? GAIN.night : GAIN.day;
  }

  /** second: druga klatka migania; przy ograniczonych efektach zawsze false, czyli stały obraz. */
  set(signals: readonly Signal[], second: boolean): void {
    this.blink.value = second ? 1 : 0;
    const { states } = this;
    signals.forEach((signal, i) => {
      const v = SIGNALS.indexOf(signal);
      if (states.getX(i) === v) return;
      states.setX(i, v);
      states.needsUpdate = true;
    });
  }

  dispose(): void {
    for (const p of this.parts) {
      p.geometry.dispose();
      (p.material as THREE.Material).dispose();
      p.dispose();
    }
    this.image.dispose();
  }
}

/** Kolejność lampy w rzędzie świateł startowych albo światło wyjazdu z alei. */
const EXIT_GREEN = 10;
const EXIT_RED = 11;

/** Okrągłe lampy: pięć świateł startowych, powtarzacze wzdłuż pól i światło na końcu alei. */
export class Lamps {
  readonly mesh: THREE.InstancedMesh;
  private readonly lit = { value: 0 };
  private readonly open = { value: 1 };

  constructor(lamps: ReadonlyArray<{ readonly at: THREE.Matrix4; readonly order: number }>) {
    this.mesh = plate(
      lamps.map((l) => l.at),
      new THREE.ShaderMaterial({
        uniforms: { uLit: this.lit, uOpen: this.open },
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute float order; varying vec2 vUv; varying float vOrder;
          void main() { vUv = uv; vOrder = order; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
        // środek lampy to szkło, a reszta kwadratu to poświata widoczna tylko przy świeceniu
        fragmentShader: `uniform float uLit; uniform float uOpen; varying vec2 vUv; varying float vOrder;
          void main() {
            float r = length(vUv - 0.5) * 2.0, aa = fwidth(r);
            bool green = vOrder > 9.5 && vOrder < 10.5;
            float on = vOrder < 9.5 ? step(vOrder + 0.5, uLit) : green ? uOpen : 1.0 - uOpen;
            float glass = 1.0 - smoothstep(0.5 - aa, 0.5 + aa, r);
            vec3 hot = green ? vec3(0.05, 1.0, 0.35) : vec3(1.0, 0.06, 0.03);
            vec3 c = mix(hot * 0.09 + 0.02, mix(hot, vec3(1.0, 0.85, 0.75), 0.35 * (1.0 - r * 2.0)), on);
            float glow = on * 0.55 * pow(max(0.0, 1.0 - r), 1.6);
            gl_FragColor = vec4(mix(hot, c, glass), max(glass, glow));
            #include <colorspace_fragment>
          }`,
      }),
    );
    const order = new Float32Array(lamps.map((l) => l.order));
    this.mesh.geometry.setAttribute('order', new THREE.InstancedBufferAttribute(order, 1));
    this.mesh.renderOrder = 14;
  }
  set(lights: number, exitOpen: boolean): void {
    this.lit.value = lights;
    this.open.value = exitOpen ? 1 : 0;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

type Lamp = { readonly at: THREE.Matrix4; readonly order: number };

/** Rząd pięciu lamp w ciemnej skrzynce. */
function row(kit: Kit, face: Frame, gap: number, size: number): Lamp[] {
  const w = gap * 2 + size * 0.75;
  kit.solids.box(face, [-w, w], [-size * 0.75, size * 0.75], [0.02, 0.3], HOUSING);
  kit.solids.box(face, [-w - 0.05, w + 0.05], [size * 0.75, size * 0.75 + 0.06], [-0.3, 0.3], '#25282d');
  return Array.from({ length: 5 }, (_, i) => ({
    at: face.matrix(size * 2, size * 2, (i - 2) * gap, 0, -0.01),
    order: i,
  }));
}

/**
 * Brama startowa: dwie kratownicowe wieże i cienka belka, która nie zasłania aut. Światła są na belce, a mniejsze
 * powtarzacze stoją po lewej stronie wzdłuż pól, więc każdy kierowca i jego kamera widzą całą sekwencję.
 */
export function startLights(kit: Kit): Lamp[] {
  const { ground, solids, faces, atlas } = kit;
  const base = ground.frame(3, 0);
  // stopa wieży ma 1,4 m szerokości i nie może wejść w aleję
  const left = Math.min(ground.barrier(3, -1) + 0.6, ground.half + 4.5, ground.beforeLane(3, -1) - 0.7);
  const right = Math.min(ground.barrier(3, 1) + 0.3, ground.half + 4.7, ground.beforeLane(3, 1) - 0.7);
  const [H, side] = [7.6, 0.7];
  const dark = '#24272c';
  // aleja tuż przy torze nie zostawia miejsca na wieżę, więc belka trzyma się wtedy tylko drugiej strony
  const lane = ground.laneAt(3);
  const towers = [-left, right].filter((r) => lane === null || Math.abs(lane - r) > 1.7);
  for (const r of towers) {
    solids.truss(base, [r, 0, 0], [r, H, 0], side, dark);
    solids.box(base, [r - 0.7, r + 0.7], [0, 0.35], [-0.7, 0.7], '#8b8f95');
  }
  const [from, to] = [-left, right].map((r) => (towers.includes(r) ? r : Math.sign(r) * (ground.half + 0.4)));
  solids.truss(base, [from!, H, 0], [to!, H, 0], side, dark);
  const out: Lamp[] = [];
  const face = base.tilted(0, H - 0.1, -0.65, 0.62);
  out.push(...row(kit, face, 1.15, 0.42));
  // nazwa wisi na wieżach, a nie nad jezdnią
  const name = atlas.text('PITWALL', '#17181b', '#f4f1ea', { w: 256, h: 64, size: 0.8, key: 'brama' });
  for (const r of towers) {
    const plateAt = base.tilted(r, H + 0.55, 0, TILT);
    solids.box(plateAt, [-1.25, 1.25], [0, 0.8], [0, 0.08], STEEL);
    faces.face(plateAt, [-1.2, 1.2], [0.05, 0.75], -0.02, name);
  }
  for (const at of kit.of('swiatla-startu')) {
    const stand = ground.board(at, 2.6);
    const foot = stand.wall ? WALL_MOUNT + 0.6 : 2.3;
    const b = ground.frame(at.s, at.side * stand.away, { yaw: TURN });
    out.push(...row(kit, b.tilted(0, foot, 0, TILT), 0.52, 0.22));
    solids.rod(b.at(0, stand.wall ? WALL_MOUNT - 0.3 : 0, 0.25), b.at(0, foot + 0.05, 0.25), 0.07, STEEL);
  }
  return out;
}

/** Światło wyjazdu z alei: czerwone nad zielonym na własnym słupku, inne niż lampy zwalniające auto ze stanowiska. */
export function exitLight(solids: Kit['solids'], base: Frame): Lamp[] {
  const face = base.tilted(0, 2.5, 0, 0.8);
  solids.box(face, [-0.45, 0.45], [-0.75, 0.75], [0.02, 0.3], HOUSING);
  solids.box(face, [-0.5, 0.5], [0.75, 0.81], [-0.3, 0.3], '#25282d');
  solids.rod(base.at(0, 0, 0.3), base.at(0, 2.5, 0.3), 0.08, STEEL);
  return [
    { at: face.matrix(0.9, 0.9, 0, 0.36, -0.01), order: EXIT_RED },
    { at: face.matrix(0.9, 0.9, 0, -0.36, -0.01), order: EXIT_GREEN },
  ];
}
