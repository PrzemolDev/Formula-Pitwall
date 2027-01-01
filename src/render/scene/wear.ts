/**
 * Ślady wyścigu na jezdni: guma tam, gdzie auta naprawdę jeżdżą, kulki gumy obok i brud wniesiony z pobocza.
 *
 * Jedna mapa o stałej wielkości leży na całym torze jak pasek: w poziomie okrążenie, w pionie szerokość jezdni. Każde
 * auto dopisuje do niej tylko te rzędy, które właśnie minęło, więc wynik nie zależy od liczby klatek. To wyłącznie
 * wygląd: przyczepność liczy symulacja i nic stąd do niej nie wraca.
 */
import * as THREE from 'three';
import { mod } from '../../sim/track.ts';
import { FX } from '../effects.ts';
import type { ScenePath } from './path.ts';

/** Rzędy wzdłuż toru, pola w poprzek i szerokość pasa (m). */
export const WEAR_ROWS = 2048;
export const WEAR_CELLS = 32;
export const WEAR_WIDTH = 16;
/** Dłuższa przerwa (m) to powrót do gry albo inna chwila wyścigu: brakujący kawałek auto przejechało linią jazdy. */
const JUMP = 80;
/** Cofnięcie o tyle metrów oznacza nowy wyścig, a mniejsze poprawkę położenia z sieci. */
const BACK = 60;
/** Mapa trafia na kartę graficzną najwyżej co tyle sekund. */
const EVERY = 0.5;
/** Na takiej drodze (m) brudne opony tracą większość ziemi. */
const CLEANED = 30;

const map = new THREE.DataTexture(new Uint8Array(WEAR_ROWS * WEAR_CELLS * 4), WEAR_ROWS, WEAR_CELLS);
map.wrapS = THREE.RepeatWrapping;
map.magFilter = THREE.LinearFilter;
map.minFilter = THREE.LinearMipmapLinearFilter;
map.generateMipmaps = true;
map.anisotropy = 8;
map.needsUpdate = true;
export const WEAR = { uWear: { value: map }, uWearK: FX.wear };

export const WEAR_GLSL = `uniform sampler2D uWear; uniform float uWearK;`;
/**
 * Stałe ślady toru (ru, tw, mb policzone przed tym kawałkiem) i to, co dołożył wyścig. Na starcie linia jazdy jest
 * jaśniejsza niż pod koniec. Oczekuje zmiennych c, s, lat, f, g i gRough; soak: ile wody leży w tym miejscu.
 */
export const worn = (soak: string, most: number, crumbs: number): string => `
    if(uWearK>0.){
      vec3 wr=texture2D(uWear,vec2(s/uLen,lat/${WEAR_WIDTH}.+.5)).rgb*uWearK; float wash=${soak};
      wr*=vec3(1.-.65*wash,1.-wash,1.-.5*wash);
      /* guma układa się w smugi wzdłuż toru */
      float sm=texture2D(uN,vec2(lat*.31,s*.0037)).g,th=texture2D(uN,vec2(lat*1.9,s*.0081)).r;
      float lay=wr.r*(.20+.34*smoothstep(.28,.72,sm)+.18*smoothstep(.3,.7,th));
      c*=(1.-clamp(ru+tw,0.,${most.toFixed(2)})*mix(1.,.6,uWearK))*(1.-lay);
      /* drobne kulki widać z bliska, a z daleka zostaje nierówny szary pas */
      float px=length(fwidth(vW.xz)); vec2 fi=texture2D(uN,vW.xz*1.13).rg;
      float grit=mix(max(smoothstep(.60,.70,fi.r),.8*smoothstep(.53,.66,fi.g)),.24,smoothstep(.02,.08,px));
      c*=1.-min(${crumbs.toFixed(2)}*mb*mix(1.,.45,uWearK)+wr.g*(.11+.62*grit),.62);
      /* ziemia i żwir rozniesione oponami auta, które wróciło z pobocza */
      c=mix(c,mix(cGravel,vec3(.20,.15,.10),.45)*(.45+.75*f.r),wr.b*(.35+.45*smoothstep(.3,.6,f.r)));
      gRough=mix(gRough,.80,clamp(lay*1.6,0.,1.));
    }else{ c*=1.-clamp(ru+tw,0.,${most.toFixed(2)}); c*=1.-${crumbs.toFixed(2)}*mb; }`;

interface Passing {
  /** Dokąd auto już zostawiło ślad (m od startu wyścigu). */
  distance: number;
  lateral: number;
  /** Ile ziemi mają na sobie opony, 0..1. */
  soil: number;
}

/** Zapamiętana mapa śladów, do powrotu w powtórce. */
export interface WearState {
  readonly rubber: Float32Array;
  readonly crumbs: Float32Array;
  readonly soil: Float32Array;
  readonly cars: ReadonlyArray<readonly [string, Readonly<Passing>]>;
}

const bell = (d: number, width: number): number => Math.exp(-(d * d) / (width * width));
/** Ile zostaje z wartości, gdy to samo n razy zabiera jej część k. */
const left = (k: number, n: number): number => (n === 1 ? 1 - k : (1 - k) ** n);

export class Wear {
  /** Guma, kulki i brud, 0..1, pole po polu; liczby z ułamkiem, bo jeden przejazd zmienia bardzo mało. */
  readonly rubber = new Float32Array(WEAR_ROWS * WEAR_CELLS);
  readonly crumbs = new Float32Array(WEAR_ROWS * WEAR_CELLS);
  readonly soil = new Float32Array(WEAR_ROWS * WEAR_CELLS);
  private readonly cars = new Map<string, Passing>();
  private path: ScenePath | null = null;
  private half: (s: number) => number = () => 6;
  private dirty = false;
  private wait = 0;
  /** Ile razy mapa trafiła na kartę graficzną. */
  uploads = 0;

  setTrack(path: ScenePath, half: (s: number) => number): void {
    this.path = path;
    this.half = half;
    this.clear();
  }

  clear(): void {
    this.rubber.fill(0);
    this.crumbs.fill(0);
    this.soil.fill(0);
    this.cars.clear();
    this.dirty = true;
    this.wait = 0;
  }

  save(): WearState {
    const { rubber, crumbs, soil, cars } = this;
    return {
      ...{ rubber: rubber.slice(), crumbs: crumbs.slice(), soil: soil.slice() },
      cars: [...cars].map(([id, car]) => [id, { ...car }] as const),
    };
  }
  load({ rubber, crumbs, soil, cars }: WearState): void {
    this.rubber.set(rubber);
    this.crumbs.set(crumbs);
    this.soil.set(soil);
    this.cars.clear();
    for (const [id, car] of cars) this.cars.set(id, { ...car });
    this.dirty = true;
    this.wait = 0;
  }

  /** Auto jest w tym miejscu. Na mokrym guma się nie odkłada, a ziemia z pobocza tak. */
  drive(id: string, distance: number, lateral: number, dry: boolean): void {
    const { path } = this;
    if (!path) return;
    let car = this.cars.get(id);
    if (car && distance < car.distance - BACK) {
      this.clear();
      car = undefined;
    }
    if (!car) this.cars.set(id, (car = { distance: Math.min(0, distance), lateral, soil: 0 }));
    const row = path.len / WEAR_ROWS;
    const from = Math.floor(car.distance / row) + 1;
    const to = Math.floor(distance / row);
    if (to < from) return;
    const far = distance - car.distance > JUMP;
    if (far && dry) {
      const laps = Math.floor((to - from + 1) / WEAR_ROWS);
      const rest = (to - from + 1) % WEAR_ROWS;
      for (let r = 0; r < (laps ? WEAR_ROWS : rest); r++)
        this.pass(from + r, path.line(mod((from + r) * row, path.len)), laps + (r < rest ? 1 : 0));
    }
    if (far) {
      car.soil = 0;
      // po skoku obraz od razu pokazuje wszystkie ślady
      this.wait = 0;
    } else
      for (let r = from; r <= to; r++) {
        const t = (r * row - car.distance) / Math.max(1e-6, distance - car.distance);
        const at = car.lateral + (lateral - car.lateral) * t;
        car.soil = Math.abs(at) > this.half(r * row) + 1 ? 1 : car.soil * Math.exp(-row / CLEANED);
        if (dry) this.pass(r, at, 1);
        if (car.soil > 0.03) this.dirt(r, at, car.soil);
      }
    car.distance = distance;
    car.lateral = lateral;
    this.dirty = true;
  }

  /** n przejazdów przez jeden rząd: guma pod kołami, kulki obok, zwłaszcza po zewnętrznej łuku. */
  private pass(r: number, lateral: number, n: number): void {
    const path = this.path!;
    const row = mod(r, WEAR_ROWS);
    const i = Math.min(path.N - 1, Math.floor((row / WEAR_ROWS) * path.N));
    const turn = path.KS[i]!;
    const load = Math.max(path.BR[i]!, Math.min(1, Math.abs(turn) * 60) * 0.85);
    const most = 0.45 + 0.55 * load;
    const [stick, shed] = [0.018 + 0.034 * load, 0.004 + 0.03 * load];
    for (let c = this.from(lateral, 5); c < this.from(lateral, -5); c++) {
      const d = ((c + 0.5) / WEAR_CELLS - 0.5) * WEAR_WIDTH - lateral;
      const at = c * WEAR_ROWS + row;
      const tread = Math.min(1, bell(Math.abs(d) - 0.8, 0.5) + 0.45 * bell(d, 0.9));
      const was = this.rubber[at]!;
      if (was < most) this.rubber[at] = most - (most - was) * left(stick * tread, n);
      // opony zmiatają kulki z linii jazdy i odrzucają je na bok
      const outside = d * turn < 0 ? 1 : 0.4;
      const throwing = shed * outside * bell(Math.abs(d) - 3.1, 0.9);
      const sweep = 0.3 * bell(d, 1.2);
      const rate = throwing + sweep;
      if (rate > 1e-5) {
        const rests = throwing / rate;
        this.crumbs[at] = rests + (this.crumbs[at]! - rests) * left(rate, n);
      }
      this.soil[at] = this.soil[at]! * left(0.05 * tread, n);
    }
  }

  private dirt(r: number, lateral: number, amount: number): void {
    const row = mod(r, WEAR_ROWS);
    for (let c = this.from(lateral, 2.5); c < this.from(lateral, -2.5); c++) {
      const d = ((c + 0.5) / WEAR_CELLS - 0.5) * WEAR_WIDTH - lateral;
      const at = c * WEAR_ROWS + row;
      this.soil[at] = this.soil[at]! + (1 - this.soil[at]!) * 0.75 * amount * bell(Math.abs(d) - 0.8, 0.55);
    }
  }

  /** Pierwsze pole nie dalej niż tyle metrów po lewej stronie auta; ujemna odległość daje koniec po prawej. */
  private from(lateral: number, metres: number): number {
    return Math.min(WEAR_CELLS, Math.max(0, Math.round(((lateral - metres) / WEAR_WIDTH + 0.5) * WEAR_CELLS)));
  }

  /** Raz na pół sekundy wysyła zmienioną mapę na kartę graficzną. */
  update(dt: number): void {
    this.wait -= dt;
    if (!this.dirty || this.wait > 0) return;
    this.dirty = false;
    this.wait = EVERY;
    this.uploads++;
    const out = map.image.data;
    for (let i = 0; i < this.rubber.length; i++) {
      out[i * 4] = this.rubber[i]! * 255;
      out[i * 4 + 1] = this.crumbs[i]! * 255;
      out[i * 4 + 2] = this.soil[i]! * 255;
    }
    map.needsUpdate = true;
  }
}
