/**
 * Telebimy. Wszystkie pokazują jeden wspólny obraz malowany 4 razy na sekundę, więc kolejny ekran prawie nic nie
 * kosztuje. Światła startowe i ostrzeżenia odświeżają obraz od razu.
 *
 * Ekran mija się w sekundę, więc każda strona ma jeden duży komunikat, a ostrzeżenia mają pierwszeństwo przed resztą.
 */
import * as THREE from 'three';
import { KEPT_SHARP } from '../scene/motion-blur.ts';
import type { ScenePath } from '../scene/path.ts';
import type { Entry, TracksideFacts } from './facts.ts';
import { FONT, type V3 } from './kit.ts';
import { TILT, type Kit } from './signs.ts';

const [WIDTH, HEIGHT] = [1024, 512];
/** Obraz ekranu, a obok pasek dla wieży z klasyfikacją. */
const MAIN = { w: 768, h: 432 };
const TOWER = { x: 768, w: 256 };
const INK = '#f4f1ea';
const DIM = '#9aa3b2';
const BACK = '#0b1220';
const PANEL = '#152138';
const YELLOW = '#ffc400';
const STEEL = '#3a3e45';
const RIM = '#7d838c';
const ZINC = '#8e949c';
/** Jasność ekranu w dzień i w nocy: biel nigdy nie wychodzi na całkiem przepaloną. */
const GAIN = { day: 1, night: 0.8 };
const PAINT_EVERY = 0.25;
/** Dalej (m) ekran ma kilka pikseli, więc nie widać, że stoi na nim starszy obraz. */
const READABLE = 900;
/** Pasek pod obrazem z toru (px). */
const STRIP = 84;
/** Co tyle sekund zmienia się strona: walka, mapa, walka, klasyfikacja. */
const PAGE = 7;

export type Page = 'grid' | 'lights' | 'safety' | 'race' | 'map' | 'fight' | 'swap' | 'incident' | 'result';

/** Ostrzeżenie dla całego toru albo jego odcinka: ważniejsze niż wyniki i walka. */
export function warningOf({ flags }: TracksideFacts): 'red' | 'sc' | 'vsc' | 'yellow' | null {
  if (flags.red) return 'red';
  if (flags.sc) return 'sc';
  if (flags.vsc) return 'vsc';
  return flags.yellow.some((until) => until > flags.time) ? 'yellow' : null;
}

/** Co ma być na ekranie. Czysta funkcja stanu wyścigu, bez pamięci. */
export function pageOf(f: TracksideFacts): Page {
  if (f.phase === 'countdown') return f.lights ? 'lights' : 'grid';
  if (warningOf(f)) return 'safety';
  if (f.result) return 'result';
  if (f.time < 2.5) return 'lights';
  if (f.incident) return 'incident';
  if (f.swap) return 'swap';
  const turn = Math.floor(f.time / PAGE) % 4;
  if (f.fight && turn % 2 === 0) return 'fight';
  return turn === 1 ? 'map' : 'race';
}

/** Kogo pokazuje obraz z toru: goniącego w walce, a bez walki lidera. */
export const subject = (f: TracksideFacts): Entry | undefined =>
  f.order.find((e) => e.id === f.fight?.behind) ?? f.order[0];

const seconds = (v: number): string => v.toFixed(1).replace('.', ',');
/** Czytelny kolor napisu na barwie zespołu. */
export function inkOn(color: string): string {
  const c = new THREE.Color(color).convertLinearToSRGB();
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.55 ? '#0c0d0f' : '#ffffff';
}

class Painter {
  readonly canvas = document.createElement('canvas');
  private readonly x: CanvasRenderingContext2D;
  /** Nitka toru w prostokącie 0..1 x 0..1, z zachowaniem proporcji. */
  private readonly outline: ReadonlyArray<readonly [number, number]>;
  private readonly aspect: number;

  private readonly path: ScenePath;

  constructor(path: ScenePath) {
    this.path = path;
    [this.canvas.width, this.canvas.height] = [WIDTH, HEIGHT];
    this.x = this.canvas.getContext('2d', { alpha: false })!;
    const { x0, x1, z0, z1 } = path.box;
    // tor wyższy niż szerszy leży na boku, żeby wypełnić ekran
    const lying = z1 - z0 > x1 - x0;
    this.aspect = lying ? (z1 - z0) / (x1 - x0) : (x1 - x0) / (z1 - z0);
    const step = Math.ceil(path.N / 400);
    this.outline = Array.from({ length: Math.floor(path.N / step) }, (_, k) => this.spot(k * step, lying));
  }
  private spot(i: number, lying: boolean): readonly [number, number] {
    const { x0, x1, z0, z1 } = this.path.box;
    const [u, v] = [(this.path.X[i]! - x0) / (x1 - x0), (this.path.Z[i]! - z0) / (z1 - z0)];
    return lying ? [v, 1 - u] : [u, v];
  }

  private rect(x: number, y: number, w: number, h: number, color: string): void {
    this.x.fillStyle = color;
    this.x.fillRect(x, y, w, h);
  }
  private text(
    t: string,
    x: number,
    y: number,
    size: number,
    color = INK,
    align: CanvasTextAlign = 'left',
    max = 760,
  ): void {
    const c = this.x;
    c.fillStyle = color;
    c.font = `800 ${size}px ${FONT}`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(t, x, y, max);
  }
  private head(title: string, right: string, color = PANEL, ink = INK): void {
    this.rect(0, 0, MAIN.w, 84, color);
    this.text(title, 28, 46, 52, ink, 'left', right ? 480 : 710);
    if (right) this.text(right, MAIN.w - 28, 46, 52, ink, 'right', 240);
  }
  /** Numer w kolorze bolidu i skrót kierowcy. */
  private car(e: Entry, x: number, y: number, size: number): void {
    this.rect(x, y - size * 0.62, size * 1.5, size * 1.24, e.color);
    this.text(`${e.number}`, x + size * 0.75, y + size * 0.05, size * 0.95, inkOn(e.color), 'center', size * 1.4);
    this.text(e.code, x + size * 1.75, y + size * 0.05, size, INK, 'left', size * 2.6);
  }
  private map(x: number, y: number, w: number, h: number, cars: readonly Entry[]): void {
    const c = this.x;
    const scale = Math.min(w / this.aspect, h);
    const [mw, mh] = [scale * this.aspect, scale];
    const at = ([u, v]: readonly [number, number]): [number, number] => [
      x + (w - mw) / 2 + u * mw,
      y + (h - mh) / 2 + v * mh,
    ];
    const trace = (color: string, width: number): void => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.lineJoin = 'round';
      c.beginPath();
      for (const p of this.outline) c.lineTo(...at(p));
      c.closePath();
      c.stroke();
    };
    trace('#2c3d5e', 20);
    trace(INK, 9);
    const n = this.outline.length;
    const spot = (s: number): [number, number] => at(this.outline[Math.floor((s / this.path.len) * n) % n]!);
    const [sx, sy] = spot(0);
    this.rect(sx - 5, sy - 17, 10, 34, '#e5402a');
    [...cars].reverse().forEach((e) => {
      const [a, b] = spot(e.s);
      c.beginPath();
      c.arc(a, b, 17, 0, 7);
      c.fillStyle = '#0c0d0f';
      c.fill();
      c.beginPath();
      c.arc(a, b, 13, 0, 7);
      c.fillStyle = e.color;
      c.fill();
    });
  }

  paint(f: TracksideFacts, live = false): void {
    const c = this.x;
    c.save();
    this.rect(0, 0, WIDTH, HEIGHT, BACK);
    c.beginPath();
    c.rect(0, 0, MAIN.w, MAIN.h);
    c.clip();
    if (live) this.strip(f);
    else this.main(f, pageOf(f));
    c.restore();
    this.tower(f);
  }

  /** Pod obrazem z toru: kogo widać i które to okrążenie. */
  private strip(f: TracksideFacts): void {
    const y = MAIN.h - STRIP;
    this.rect(0, y, MAIN.w, STRIP, PANEL);
    const shown = subject(f);
    if (shown) this.car(shown, 24, y + STRIP / 2, 56);
    this.text(
      `${Math.max(1, Math.min(f.lap, f.laps))}/${f.laps}`,
      MAIN.w - 28,
      y + STRIP / 2 + 3,
      56,
      INK,
      'right',
      240,
    );
  }

  private main(f: TracksideFacts, page: Page): void {
    const by = (id: string): Entry | undefined => f.order.find((e) => e.id === id);
    const lap = `OKR. ${Math.max(1, Math.min(f.lap, f.laps))}/${f.laps}`;
    const top = (count: number, y: number, step: number, size: number): void =>
      f.order.slice(0, count).forEach((e, i) => {
        this.text(`${i + 1}`, 60, y + i * step, size, DIM, 'center', 70);
        this.car(e, 110, y + i * step, size);
        const gap = i ? (e.gap === null ? '' : `+${seconds(e.gap)}`) : f.result ? '' : 'LIDER';
        this.text(gap, MAIN.w - 28, y + i * step, size * 0.86, i ? INK : DIM, 'right', 240);
      });
    if (page === 'grid') {
      this.head(f.trackName.toLocaleUpperCase('pl'), `${f.laps} OKR.`);
      this.map(20, 100, 430, 312, []);
      f.order.slice(0, 5).forEach((e, i) => {
        this.text(`${i + 1}`, 490, 130 + i * 64, 42, DIM, 'center', 50);
        this.car(e, 525, 130 + i * 64, 42);
      });
    } else if (page === 'lights') {
      const go = f.phase !== 'countdown';
      this.head(go ? 'START' : 'UWAGA NA ŚWIATŁA', '', go ? '#0a8a3c' : PANEL);
      for (let i = 0; i < 5; i++) {
        this.x.beginPath();
        this.x.arc(124 + i * 130, 258, 56, 0, 7);
        this.x.fillStyle = go ? '#123c22' : i < f.lights ? '#ff1e14' : '#2b1414';
        this.x.fill();
      }
    } else if (page === 'safety') {
      this.warn(f, warningOf(f)!);
    } else if (page === 'race') {
      const [first, second] = f.order;
      this.head('LIDER', lap);
      if (first) this.car(first, 40, 204, 176);
      if (second?.gap != null) {
        this.text(`+${seconds(second.gap)} s`, 40, 372, 78, DIM, 'left', 330);
        this.car(second, 400, 370, 78);
      }
    } else if (page === 'map') {
      this.head(f.trackName.toLocaleUpperCase('pl'), lap);
      this.map(20, 100, MAIN.w - 40, 316, f.order);
    } else if (page === 'fight') {
      const [a, b] = [by(f.fight!.ahead), by(f.fight!.behind)];
      this.head(`O ${f.fight!.position}. MIEJSCE`, lap);
      if (a) this.car(a, 40, 158, 84);
      if (b) this.car(b, 40, 276, 84);
      this.text(`${seconds(f.fight!.gap)} s`, MAIN.w - 30, 216, 116, INK, 'right', 320);
      // pasek skraca się razem z odstępem
      const w = MAIN.w - 80;
      this.rect(40, 368, w, 26, '#24324e');
      this.rect(40, 368, w * Math.min(1, f.fight!.gap / 1.5), 26, f.fight!.gap < 0.4 ? '#ff5a36' : '#3fa7ff');
    } else if (page === 'swap') {
      const [a, b] = [by(f.swap!.winner), by(f.swap!.loser)];
      this.head('ZMIANA POZYCJI', lap, '#0a8a3c');
      this.text(`${f.swap!.position}.`, 84, 170, 96, INK, 'center', 130);
      if (a) this.car(a, 160, 170, 100);
      this.text(`${f.swap!.position + 1}.`, 84, 326, 70, DIM, 'center', 110);
      if (b) this.car(b, 160, 326, 72);
    } else if (page === 'incident') {
      const { corner, cars, note } = f.incident!;
      this.head('DYREKCJA WYŚCIGU', '');
      this.text(corner, 28, 150, 68, INK, 'left', 710);
      cars
        .flatMap((id) => by(id) ?? [])
        .slice(0, 2)
        .forEach((e, i) => this.car(e, 28 + i * 370, 256, 74));
      this.text(note, 28, 372, 44, DIM, 'left', 710);
    } else {
      const provisional = f.result!.provisional;
      this.head(provisional ? 'WYNIKI WSTĘPNE' : 'WYNIKI KOŃCOWE', '', provisional ? '#7a5a00' : '#0a8a3c');
      top(4, 134, 82, 60);
    }
  }

  /** Całe pole w barwie sygnału i jedno hasło; pod nim zakręt, jeśli wiadomo, gdzie jest zagrożenie. */
  private warn(f: TracksideFacts, kind: NonNullable<ReturnType<typeof warningOf>>): void {
    const lines = { red: ['CZERWONA', 'FLAGA'], sc: ['SAFETY', 'CAR'], vsc: ['VSC'], yellow: ['ŻÓŁTA', 'FLAGA'] }[kind];
    const [back, ink] = kind === 'red' ? ['#c4160a', '#ffffff'] : [YELLOW, '#0c0d0f'];
    this.rect(0, 0, MAIN.w, MAIN.h, back);
    this.rect(16, 16, MAIN.w - 32, MAIN.h - 32, ink);
    this.rect(28, 28, MAIN.w - 56, MAIN.h - 56, back);
    const size = lines.length > 1 ? 158 : 250;
    lines.forEach((t, i) =>
      this.text(t, MAIN.w / 2, (lines.length > 1 ? 112 : 176) + i * 138, size, ink, 'center', 670),
    );
    const where = f.incident?.corner ?? 'Zwolnij';
    this.text(where, MAIN.w / 2, 358, 62, ink, 'center', 670);
  }

  /** Pionowa klasyfikacja na wieży. */
  private tower(f: TracksideFacts): void {
    const { x, w } = TOWER;
    const rows = Math.max(8, Math.min(11, f.order.length));
    const step = (HEIGHT - 52) / rows;
    this.rect(x, 0, w, HEIGHT, '#0d1016');
    this.rect(x, 0, w, 48, '#e5402a');
    this.text(
      f.phase === 'countdown' ? 'POLA' : `${Math.max(1, Math.min(f.lap, f.laps))}/${f.laps}`,
      x + w / 2,
      26,
      38,
      '#ffffff',
      'center',
      w - 20,
    );
    f.order.slice(0, rows).forEach((e, i) => {
      const y = 50 + step * (i + 0.5);
      this.rect(x + 58, y - step * 0.42, 14, step * 0.84, e.color);
      this.text(`${i + 1}`, x + 30, y + 2, step * 0.8, DIM, 'center', 50);
      this.text(e.code, x + 86, y + 2, step * 0.88, e.pit ? DIM : INK, 'left', 110);
      if (e.pit) this.text('P', x + w - 26, y + 2, step * 0.8, YELLOW, 'center');
    });
  }
}

const sight = new THREE.Frustum();
const lens = new THREE.Matrix4();
/** Czy któryś z ekranów jest w kadrze i na tyle blisko, żeby było widać, co pokazuje. */
export function inSight(places: readonly THREE.Sphere[], eye: THREE.Camera): boolean {
  sight.setFromProjectionMatrix(lens.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
  return places.some((p) => p.center.distanceTo(eye.position) < READABLE && sight.intersectsSphere(p));
}

export class Screens {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly painter: Painter;
  private readonly texture: THREE.CanvasTexture;
  /** Przednie ściany ekranów, bez wież z klasyfikacją. */
  readonly faces: Array<readonly V3[]> = [];
  private painted = '';
  private wait = 0;
  /** Miejsca ekranów i wież: gdy żadnego nie ma w kadrze, nie ma po co malować nowego obrazu. */
  private readonly places: THREE.Sphere[] = [];
  private readonly on = { value: 0 };
  private readonly gain = { value: GAIN.day };

  constructor(kit: Kit, live: THREE.Texture) {
    const { ground, sharp: solids, fine } = kit;
    this.painter = new Painter(ground.path);
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const show = (
      corners: ReadonlyArray<readonly [number, number, number]>,
      [u0, v0, u1, v1]: readonly [number, number, number, number],
    ): void => {
      const k = position.length / 3;
      for (const c of corners) position.push(...c);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    const main = [0, 1 - MAIN.h / HEIGHT, MAIN.w / WIDTH, 1] as const;
    const side = [TOWER.x / WIDTH, 0, 1, 1] as const;
    const city = ground.path.cfg.city;
    for (const at of [...kit.of('telebim'), ...kit.of('wieza')]) {
      const tower = at.kind === 'wieza';
      const w = at.width;
      const h = tower ? w * 2 : (w * MAIN.h) / MAIN.w;
      const wall = ground.barrier(at.s, at.side);
      const foot = (city ? 3.4 : 2.6) + (at.up ?? 0);
      // ekran patrzy na kamerę i na tor, a jego bliższy brzeg zostaje za bandą
      const yaw = at.side * 0.42 + ground.turn(at.s);
      const away = at.away ?? wall + 0.7 + (w / 2) * Math.abs(Math.cos(yaw));
      const base = ground.frame(at.s, at.side * away, { yaw });
      const tilt = TILT * 0.72;
      const face = base.tilted(0, foot, 0, tilt);
      const a = w / 2;
      const corners = face.corners([-a, a], [0, h], -0.03);
      show(corners, tower ? side : main);
      if (!tower) this.faces.push(corners);
      this.places.push(new THREE.Sphere().setFromPoints(corners.map((c) => new THREE.Vector3(...c))));
      kit.spots.push({ id: at.id, s: at.s, side: at.side, face: corners, glyph: tower ? 0.05 : 0.16 });
      solids.box(face, [-a - 0.22, a + 0.22], [-0.22, h + 0.22], [0, 0.45], '#15171b');
      // jaśniejsza rama odcina ciemny obraz od drzew, a daszek i boki osłaniają go od słońca
      for (const r of [-a - 0.22, a + 0.06]) solids.box(face, [r, r + 0.16], [-0.22, h + 0.22], [-0.12, 0], RIM);
      for (const u of [-0.22, h + 0.06]) solids.box(face, [-a - 0.22, a + 0.22], [u, u + 0.16], [-0.12, 0], RIM);
      solids.box(face, [-a - 0.3, a + 0.3], [h + 0.22, h + 0.32], [-0.6, 0.5], '#24272d', RIM);
      // pomost obsługi z barierką pod ekranem
      fine.box(face, [-a, a], [-0.62, -0.54], [-0.7, 0.3], '#8b9098');
      for (let r = -a; r <= a + 0.01; r += w / 6)
        fine.rod(face.at(r, -0.54, -0.68), face.at(r, -0.1, -0.68), 0.03, ZINC, 4);
      fine.rod(face.at(-a, -0.1, -0.68), face.at(a, -0.1, -0.68), 0.03, ZINC, 4);
      // tył: moduły, pomost obsługi i przewody
      for (let k = 0; k < 4; k++) {
        const u = (h * (k + 0.5)) / 4;
        solids.box(face, [-a * 0.94, a * 0.94], [u - h * 0.1, u + h * 0.1], [0.45, 0.6], '#2b2f36');
      }
      for (const r of [-a * 0.7, a * 0.7]) {
        const back = Math.sin(tilt) * h * 0.55 + 0.7;
        solids.truss(base, [r, 0, back], [r, foot + h * 0.55 * Math.cos(tilt), back], 0.6, '#6b7078');
        solids.rod(base.at(r, foot * 0.4, back), face.at(r, h * 0.1, 0.5), 0.07, STEEL);
        solids.rod(base.at(r, 0.1, back + 2.4), base.at(r, foot + h * 0.4, back), 0.07, STEEL);
        solids.box(base, [r - 0.6, r + 0.6], [0, 0.4], [back - 0.6, back + 0.6], '#8b8f95');
      }
    }
    this.texture = new THREE.CanvasTexture(this.painter.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uImage: { value: this.texture }, uLive: { value: live }, uOn: this.on, uGain: this.gain },
        vertexShader:
          'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // z bliska widać siatkę diod, z daleka gładki obraz
        fragmentShader: `uniform sampler2D uImage; uniform sampler2D uLive; uniform float uOn; uniform float uGain; varying vec2 vUv;
          void main() {
            vec2 led = vUv * vec2(${WIDTH}.0, ${HEIGHT}.0) * 0.5;
            float size = max(fwidth(led.x), fwidth(led.y));
            float dot_ = 1.0 - smoothstep(0.32, 0.5, length(fract(led) - 0.5));
            vec3 c = texture2D(uImage, vUv).rgb;
            vec2 at = vec2(vUv.x / ${MAIN.w / WIDTH}, 1.0 - (1.0 - vUv.y) / ${MAIN.h / HEIGHT});
            // obraz z toru ma już barwy ekranu, a dolny pasek zostaje na numer i okrążenie
            if (uOn > 0.5 && at.x < 1.0 && at.y > ${STRIP / MAIN.h}) c = pow(texture2D(uLive, vec2(at.x, (at.y - ${STRIP / MAIN.h}) / ${1 - STRIP / MAIN.h})).rgb, vec3(2.2));
            c = c * uGain + 0.006;
            gl_FragColor = vec4(c * mix(0.45 + 0.75 * dot_, 1.0, smoothstep(0.25, 0.6, size)), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.layers.enable(KEPT_SHARP);
  }

  /** dt: czas obrazu. Zdarzenia (światła, flaga, nowa strona) odświeżają ekran od razu. */
  update(f: TracksideFacts, dt: number, every = PAINT_EVERY, live = false, eye: THREE.Camera | null = null): void {
    if (!this.mesh.geometry.index!.count) return;
    this.wait -= dt;
    this.on.value = live ? 1 : 0;
    const event = `${live}|${pageOf(f)}|${f.lights}|${f.trackName}|${f.incident?.note}|${f.result?.provisional}`;
    if (this.wait > 0 && event === this.painted) return;
    // poza kadrem zostaje stary obraz, a nowy powstaje w tej samej klatce, w której ekran się pojawia
    if (this.painted && eye && !inSight(this.places, eye)) return;
    this.wait = every;
    this.painted = event;
    this.painter.paint(f, live);
    this.texture.needsUpdate = true;
  }

  setNight(night: boolean): void {
    this.gain.value = night ? GAIN.night : GAIN.day;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
  }
}
