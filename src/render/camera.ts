/** Kamera z helikoptera: ujęcie bolidu i całego toru. Czysta matematyka, bez three.js, więc da się ją testować. */
import type { ScenePath, Sight } from './scene/path.ts';

export type Shot = 'own' | 'full';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CameraState {
  x: number;
  /** Wysokość gruntu, na który patrzy kamera. */
  y: number;
  z: number;
  dist: number;
  /** Pochylenie od pionu. */
  tilt: number;
  /** Kierunek na mapie, który na ekranie jest „do góry”. */
  head: number;
}

/** Pionowy kąt widzenia w stopniach. */
export const FOV = 26;
const TAN = Math.tan((FOV * Math.PI) / 360);

const OWN = { dist: 64, tilt: 0.74, turn: -0.72, lookAhead: 5, minZoom: 0.55, maxZoom: 7 };
/** Zwykłe ujęcie za autem przy domyślnym przybliżeniu: z niego wynika, które miejsca przy torze widać najwcześniej. */
export const OWN_VIEW = { dist: OWN.dist, turn: OWN.turn, lookAhead: OWN.lookAhead, tilt: OWN.tilt * (1.25 - 0.09) };
const FULL = { tilt: 0.34, minZoom: 0.12, maxZoom: 1.15 };
/** Najszybszy obrót kamery (rad/s): w szykanach kierunek zmienia się spokojnie. */
const MAX_TURN = 0.55;

const TAU = Math.PI * 2;
const angle = (a: number): number => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export interface CameraTarget {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
  /** Droga na torze, z której kamera bierze kierunek prostej lub łuku. */
  readonly s: number;
  /** Ile razy dalej odsunąć kamerę, żeby zmieścić także rywala; 1 = zwykły widok. */
  readonly stretch?: number;
  /** O ile mocniej pochylić kamerę w stronę horyzontu (rad), żeby pokazać wysoki budynek. */
  readonly lean?: number;
  /** Miejsce, w którego stronę kamera ma się lekko obrócić, i siła tego obrotu od 0 do 1. */
  readonly glance?: { readonly x: number; readonly z: number; readonly weight: number };
}

/** Od jakiej odległości (m) kamera zaczyna obejmować także rywala. */
const DUEL_RANGE = 55;

/**
 * Cel kamery w walce: gdy ktoś jest blisko obserwowanego auta, kamera patrzy między oba auta i lekko się odsuwa.
 * Im bliżej rywal, tym mocniej, więc przejście jest płynne w obie strony.
 */
export function duelTarget(
  me: { x: number; y?: number; z: number; s: number },
  others: ReadonlyArray<{ x: number; z: number }>,
): CameraTarget {
  let near: { x: number; z: number } | null = null;
  let distance = DUEL_RANGE;
  for (const o of others) {
    const d = Math.hypot(o.x - me.x, o.z - me.z);
    if (d < distance) [near, distance] = [o, d];
  }
  if (!near) return { ...me, stretch: 1 };
  const weight = clamp((DUEL_RANGE - distance) / 25, 0, 1);
  return {
    s: me.s,
    y: me.y ?? 0,
    x: me.x + (near.x - me.x) * 0.5 * weight,
    z: me.z + (near.z - me.z) * 0.5 * weight,
    stretch: 1 + (distance / 90) * weight,
  };
}

/** Na tylu metrach przed budynkiem i za nim kamera odsuwa się i wraca. */
const SIGHT_RAMP = 140;
/** Największy obrót kamery w stronę budynku (rad): kierunek jazdy ma zostać czytelny. */
const SIGHT_TURN = 0.62;
/**
 * Cel kamery przy znanym budynku: odsuwa się, pochyla i lekko obraca w jego stronę. Ustawienie gracza zostaje, bo to
 * tylko mnożnik jego przybliżenia, więc za budynkiem obraz wraca dokładnie do niego.
 */
export function sightTarget(target: CameraTarget, sights: readonly Sight[], length: number): CameraTarget {
  let best: { weight: number; sight: Sight } | null = null;
  for (const sight of sights) {
    const half = ((((sight.to - sight.from) % length) + length) % length) / 2;
    const off = Math.abs(((((target.s - sight.from - half + length / 2) % length) + length) % length) - length / 2);
    const t = clamp(1 - (off - half) / SIGHT_RAMP, 0, 1);
    const weight = t * t * (3 - 2 * t);
    if (weight > (best?.weight ?? 0)) best = { weight, sight };
  }
  if (!best) return target;
  const { weight, sight } = best;
  const [dx, dz] = [sight.x - target.x, sight.z - target.z];
  const away = Math.hypot(dx, dz) || 1;
  const shift = (Math.min(20, away * 0.25) * weight) / away;
  return {
    ...target,
    x: target.x + dx * shift,
    z: target.z + dz * shift,
    stretch: Math.max(target.stretch ?? 1, 1 + weight * clamp(0.8 + sight.height / 80, 1, 1.9)),
    lean: 0.24 * weight,
    glance: { x: sight.x, z: sight.z, weight },
  };
}

export class CameraRig {
  shot: Shot = 'own';
  readonly state: CameraState = { x: 0, y: 0, z: 0, dist: 1500, tilt: 0.4, head: 0 };
  /** Osobne powiększenie dla każdego ujęcia: 1 = domyślne, mniej = bliżej. */
  readonly zoom: Record<Shot, number> = { own: 1, full: 1 };
  private readonly path: ScenePath;
  private readonly heading: Float64Array;
  private wantedHead = 0;
  /** Przesunięcie względem celu; wygasa, dzięki czemu zmiana obserwowanego auta jest płynna. */
  private off = { x: 0, y: 0, z: 0 };
  private last = { x: 0, z: 0 };
  private stretch = 1;
  private lean = 0;
  private glance = 0;
  private started = false;
  private shotChanged = false;
  private sinceChange = 10;

  constructor(path: ScenePath) {
    this.path = path;
    // kierunek uśredniony na około 200 m toru, żeby szykana nie szarpała obrazem
    const n = path.N;
    const R = Math.round(100 / path.ds);
    let sx = 0;
    let sz = 0;
    for (let k = -R; k <= R; k++) {
      sx += path.TX[(k + n) % n]!;
      sz += path.TZ[(k + n) % n]!;
    }
    this.heading = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.heading[i] = Math.atan2(sz, sx);
      sx += path.TX[(i + R + 1) % n]! - path.TX[(i - R + n) % n]!;
      sz += path.TZ[(i + R + 1) % n]! - path.TZ[(i - R + n) % n]!;
    }
  }

  setShot(shot: Shot): void {
    if (shot !== this.shot) this.shotChanged = true;
    this.shot = shot;
  }

  zoomBy(factor: number): void {
    const limits = this.shot === 'own' ? OWN : FULL;
    this.zoom[this.shot] = clamp(this.zoom[this.shot] * factor, limits.minZoom, limits.maxZoom);
  }

  /** Wywołaj, gdy zmienia się obserwowane auto: kamera przejedzie, zamiast przeskoczyć. */
  retarget(): void {
    this.started = false;
  }

  update(target: CameraTarget, view: Rect, screen: { w: number; h: number }, dt: number, snap = false): CameraState {
    const c = this.state;
    const direction =
      this.heading[
        Math.floor((((target.s % this.path.len) + this.path.len) % this.path.len) / this.path.ds) % this.path.N
      ]!;
    this.stretch = snap ? (target.stretch ?? 1) : this.stretch + ((target.stretch ?? 1) - this.stretch) * ease(1.6, dt);
    this.lean = snap ? (target.lean ?? 0) : this.lean + ((target.lean ?? 0) - this.lean) * ease(1.6, dt);
    const { glance } = target;
    let turn = 0;
    if (glance) {
      // budynek ma się znaleźć w górze kadru; gdy zostaje za plecami, obrót sam wygasa
      const off = angle(Math.atan2(glance.z - target.z, glance.x - target.x) - direction - OWN.turn);
      turn = clamp(off, -SIGHT_TURN, SIGHT_TURN) * clamp((Math.PI - Math.abs(off)) / 0.9, 0, 1) * glance.weight;
    }
    this.glance = snap ? turn : this.glance + (turn - this.glance) * ease(1.6, dt);
    let want: CameraState;
    if (this.shot === 'own') {
      const upright = view.w < view.h;
      const narrow = upright ? 1.3 : 1;
      // w wąskim kadrze telefonu dwa auta mieszczą się dopiero z większej wysokości
      const stretch = 1 + (this.stretch - 1) * (upright ? 2.4 : 1);
      want = {
        x: target.x + Math.cos(direction) * OWN.lookAhead,
        y: target.y ?? 0,
        z: target.z + Math.sin(direction) * OWN.lookAhead,
        dist: ((OWN.dist * narrow * screen.h) / Math.max(view.h, screen.h * 0.6)) * this.zoom.own * stretch,
        tilt: OWN.tilt * clamp(1.25 - this.zoom.own * 0.09, 0.62, 1) + this.lean,
        head: direction + OWN.turn + this.glance,
      };
    } else {
      const fit = this.fit(view, screen);
      const near = clamp((1 - this.zoom.full) / 0.45, 0, 1);
      want = {
        ...fit,
        x: fit.x + (target.x - fit.x) * near,
        y: fit.y + ((target.y ?? 0) - fit.y) * near,
        z: fit.z + (target.z - fit.z) * near,
        dist: fit.dist * this.zoom.full,
      };
    }
    const jump = Math.hypot(want.x - this.last.x, want.z - this.last.z);
    // po powrocie do ukrytej karty auto jest daleko: pokaż je od razu, zamiast lecieć przez las
    if (snap || (this.started && !this.shotChanged && jump > 60)) {
      Object.assign(c, want);
      this.wantedHead = want.head;
      this.off = { x: 0, y: 0, z: 0 };
      this.started = true;
      this.shotChanged = false;
      this.last = { x: want.x, z: want.z };
      return c;
    }
    // zmiana obserwowanego auta albo ujęcia zamienia się w wygasające przesunięcie
    if (!this.started || this.shotChanged) {
      this.off = { x: c.x - want.x, y: c.y - want.y, z: c.z - want.z };
      this.started = true;
      this.shotChanged = false;
      this.sinceChange = 0;
    }
    this.last = { x: want.x, z: want.z };
    const move = ease(4, dt);
    this.off.x -= this.off.x * move;
    this.off.y -= this.off.y * move;
    this.off.z -= this.off.z * move;
    c.x = want.x + this.off.x;
    c.y = want.y + this.off.y;
    c.z = want.z + this.off.z;

    const step = ease(3.6, dt);
    c.dist = Math.exp(Math.log(c.dist) + (Math.log(want.dist) - Math.log(c.dist)) * step);
    c.tilt += (want.tilt - c.tilt) * step;
    // podczas jazdy obrót jest powolny, a przy zmianie ujęcia kamera ma dojechać w około sekundę
    this.sinceChange += dt;
    const free = this.shot === 'full' || this.sinceChange < 1.6;
    this.wantedHead += angle(want.head - this.wantedHead) * (free ? 1 : ease(2.2, dt));
    const limit = (free ? 3 : MAX_TURN) * dt;
    c.head += clamp(angle(this.wantedHead - c.head) * ease(4, dt), -limit, limit);
    return c;
  }

  /** Kadr całego toru, bez zmiany bieżącego ujęcia. */
  whole(view: Rect, screen: { w: number; h: number }): CameraState {
    return this.fit(view, screen);
  }

  /** Kadr, w którym cały tor mieści się w wolnym od paneli prostokącie. */
  private fitKey = '';
  private fitted: CameraState = { ...this.state };
  private fit(view: Rect, screen: { w: number; h: number }): CameraState {
    const key = [view.w, view.h, screen.h].join();
    if (key === this.fitKey) return this.fitted;
    const { X, Y, Z, N, box } = this.path;
    const y = Y.reduce((a, b) => a + b, 0) / N;
    const head = view.w > view.h ? Math.PI : -Math.PI / 2;
    const c: CameraState = { x: (box.x0 + box.x1) / 2, y, z: (box.z0 + box.z1) / 2, dist: 3000, tilt: FULL.tilt, head };
    for (let round = 0; round < 8; round++) {
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < N; i += 10) {
        const [px, py] = projectGround(c, X[i]!, Z[i]!, view.w / view.h);
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
      }
      const dx = ((x0 + x1) / 2) * c.dist * TAN * (view.w / view.h);
      const dy = (((y0 + y1) / 2) * c.dist * TAN) / Math.cos(c.tilt);
      c.x += -Math.sin(head) * dx + Math.cos(head) * dy;
      c.z += Math.cos(head) * dx + Math.sin(head) * dy;
      c.dist *= (Math.max(x1 - x0, y1 - y0) / 2) * 1.12;
    }
    c.dist *= screen.h / view.h;
    this.fitKey = key;
    this.fitted = c;
    return c;
  }
}

/** Rzut punktu z ziemi na ekran: -1..1 w obu osiach, y w górę. */
export function projectGround(c: CameraState, x: number, z: number, aspect: number): [number, number] {
  const forward = (x - c.x) * Math.cos(c.head) + (z - c.z) * Math.sin(c.head);
  const right = -(x - c.x) * Math.sin(c.head) + (z - c.z) * Math.cos(c.head);
  const depth = c.dist + forward * Math.sin(c.tilt);
  return [right / (depth * TAN * aspect), (forward * Math.cos(c.tilt)) / (depth * TAN)];
}
