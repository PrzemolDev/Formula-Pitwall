/** Uruchamia prawdziwą grę na torze z generatora i dokłada do niej zwiedzanie miasta wolną kamerą. */
import '@fontsource-variable/archivo/wdth.css';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { Game } from '../src/app/game.ts';
import { registerTrack, type TrackPack } from '../src/own-track/pack.ts';
import { ANGLES, type Angle } from '../src/render/broadcast/angles.ts';
import type { RaceSetup } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import { App } from '../src/ui/App.tsx';
import '../src/ui/style.css';
import '../src/ui/menu/menu.css';
import './uruchom.css';

declare global {
  interface Window {
    /** Sterowanie próbą z edytora, w którym gra działa w ramce. */
    podglad?: {
      kamera(k: string): void;
      pauza(): boolean;
      miejsce(s: number): void;
    };
  }
}

export interface Proba {
  readonly auta: 5 | 10;
  readonly okrazenia: number;
  readonly noc: boolean;
  readonly deszcz: boolean;
  readonly kamera?: string | null;
  /** false: tor jest wczytany, ale wyścig nie rusza. */
  readonly jedz?: boolean;
}

/** Klawisze wolnej kamery. Gra nasłuchuje dopiero po nich, więc w czasie zwiedzania ich nie dostaje. */
const wcisniete = new Set<string>();
let zwiedza: Zwiedzanie | null = null;
for (const typ of ['keydown', 'keyup'] as const)
  window.addEventListener(
    typ,
    (e) => {
      if (!zwiedza?.wlaczone) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return void (typ === 'keydown' && zwiedza.przelacz(false));
      if (e.code === 'KeyH' && typ === 'keydown' && !e.repeat) document.body.classList.toggle('bez-menu');
      if (/^(Key[WASDQE]|Arrow|Shift|Space)/.test(e.code)) e.preventDefault();
      if (typ === 'keydown') wcisniete.add(e.code);
      else wcisniete.delete(e.code);
    },
    true,
  );

interface Miejsce {
  readonly nazwa: string;
  readonly x: number;
  readonly z: number;
  readonly wysoko: number;
  /** Płaskie miejsce, na które patrzy się z góry: rondo, wjazd do boksów. */
  readonly zGory?: boolean;
  /** Z ilu metrów pokazać duże miejsce daleko od toru. */
  readonly daleko?: number;
  /** Budynek: trafia na rozwijaną listę, a nie na osobny przycisk. */
  readonly budynek?: boolean;
}

/** Widok gry od środka: tylko to, czego potrzebuje wolna kamera. */
interface Widok {
  readonly path: { at(s: number, lateral: number): { x: number; y: number; z: number } };
  applyCamera(c: unknown): void;
  aimAt(from: THREE.Vector3, to: THREE.Vector3, fov: number, near: number, car: object): unknown;
}

class Zwiedzanie {
  wlaczone = false;
  private x = 0;
  private y = 60;
  private z = 0;
  private obrot = 0;
  private pochyl = -0.35;
  private przed = 0;
  private domy: Array<{ h: number; ring: Array<readonly [number, number]> }> | null = null;
  private readonly game: Game;
  private readonly pack: TrackPack;
  private readonly przyZmianie: (w: boolean) => void;
  constructor(game: Game, pack: TrackPack, przyZmianie: (w: boolean) => void) {
    this.game = game;
    this.pack = pack;
    this.przyZmianie = przyZmianie;
  }

  private get widok(): Widok | null {
    return (this.game as unknown as { view: Widok | null }).view;
  }
  /** Najbliższe miejsce toru: metr okrążenia i odległość. */
  private tor(x: number, z: number): [s: number, d: number] {
    const t = getTrack(this.pack.id as Parameters<typeof getTrack>[0]);
    let [d, i] = [Infinity, 0];
    for (let k = 0; k < t.n; k++) {
      const e = Math.hypot(t.x[k]! - x, t.z[k]! - z);
      if (e < d) [d, i] = [e, k];
    }
    return [i * t.ds, d];
  }
  /**
   * Miejsce kamery, z którego widać budynek: najlepiej od strony toru, ale nie w środku sąsiedniego domu ani za nim.
   * Domy są sprawdzane jako obrysy z wysokością, bez różnic terenu.
   */
  private wolneMiejsce(m: Miejsce, kierunek: number, daleko: number, wysoko: number): [number, number] {
    this.domy ??= this.pack.swiat.b.map(([h, , , r]) => {
      let [x, z] = [0, 0];
      const ring: Array<readonly [number, number]> = [];
      for (let i = 0; i < r.length; i += 2) ring.push([(x += r[i]! / 10), (z += r[i + 1]! / 10)]);
      return { h, ring };
    });
    const blisko = this.domy.filter(({ ring }) => Math.hypot(ring[0]![0] - m.x, ring[0]![1] - m.z) < daleko + 60);
    const wDomu = (x: number, z: number, y: number): boolean =>
      blisko.some(({ h, ring }) => {
        if (h + 3 < y) return false;
        let w = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [[ax, az], [bx, bz]] = [ring[i]!, ring[j]!];
          if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) w = !w;
        }
        return w;
      });
    let [naj, wynik] = [Infinity, [m.x + Math.cos(kierunek) * daleko, m.z + Math.sin(kierunek) * daleko]];
    for (let i = 0; i < 24; i++)
      for (const d of [1, 0.75, 1.3]) {
        const kat = ((i + 1) >> 1) * (i % 2 ? 1 : -1) * (Math.PI / 12);
        const [c, s] = [Math.cos(kierunek + kat) * daleko * d, Math.sin(kierunek + kat) * daleko * d];
        // im bliżej budynku, tym niżej biegnie linia wzroku
        let zasloniete = 0;
        for (let k = 1; k >= 0.35; k -= 0.05)
          if (wDomu(m.x + c * k, m.z + s * k, k * wysoko + (1 - k) * m.wysoko * 0.6)) zasloniete += k > 0.9 ? 20 : 2;
        const ocena = zasloniete + Math.abs(kat) * 1.5 + Math.abs(d - 1);
        if (ocena < naj) [naj, wynik] = [ocena, [m.x + c, m.z + s]];
      }
    return wynik as [number, number];
  }
  /** Ustawia kamerę po tej stronie budynku, po której biegnie tor. */
  pokaz(m: Miejsce): void {
    const v = this.widok;
    if (!v) return;
    const [s] = this.tor(m.x, m.z);
    const p = v.path.at(s, 0);
    if (m.zGory) {
      // rondo i wjazd do boksów widać tak, jak się do nich dojeżdża
      const q = v.path.at(s - 58, 0);
      [this.x, this.y, this.z] = [q.x, q.y + 40, q.z];
    } else if (m.daleko) {
      // ukośnie z góry, z takiej odległości, żeby w kadrze zmieściła się cała bryła
      const kat = Math.atan2(p.z - m.z, p.x - m.x) + 0.5;
      [this.x, this.z] = [m.x + Math.cos(kat) * m.daleko, m.z + Math.sin(kat) * m.daleko];
      this.y = p.y + m.daleko * 0.45;
    } else {
      const daleko = 48 + m.wysoko * 1.2;
      this.y = p.y + 10 + m.wysoko * 0.55;
      [this.x, this.z] = this.wolneMiejsce(m, Math.atan2(p.z - m.z, p.x - m.x), daleko, this.y - p.y);
    }
    this.obrot = Math.atan2(m.z - this.z, m.x - this.x);
    this.pochyl = m.zGory ? -0.62 : m.daleko ? -0.34 : -0.16;
    this.przelacz(true);
  }
  /** Miejsce toru z niedużej wysokości: tak edytor pokazuje znaleziony błąd. */
  pokazTor(s: number): void {
    const v = this.widok;
    if (!v) return;
    const [a, b] = [v.path.at(s - 34, 0), v.path.at(s, 0)];
    [this.x, this.y, this.z] = [a.x, a.y + 17, a.z];
    this.obrot = Math.atan2(b.z - a.z, b.x - a.x);
    this.pochyl = -0.42;
    this.przelacz(true);
  }
  przelacz(wlacz: boolean): void {
    const v = this.widok;
    if (!v || wlacz === this.wlaczone) return;
    this.wlaczone = wlacz;
    wcisniete.clear();
    if (wlacz) {
      this.game.skipIntro();
      this.game.setAngle('heli');
      this.przed = performance.now();
      v.applyCamera = () => this.kadr(v);
    } else delete (v as Partial<Widok>).applyCamera;
    this.przyZmianie(wlacz);
  }
  rozejrzyj(dx: number, dy: number): void {
    this.obrot += dx * 0.0032;
    this.pochyl = Math.max(-1.45, Math.min(0.6, this.pochyl - dy * 0.0032));
  }
  private kadr(v: Widok): void {
    const teraz = performance.now();
    const dt = Math.min(0.1, (teraz - this.przed) / 1000);
    this.przed = teraz;
    const k = (...kody: string[]): number => (kody.some((c) => wcisniete.has(c)) ? 1 : 0);
    const szybko = (k('ShiftLeft', 'ShiftRight') ? 130 : 38) * dt;
    const przod = (k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown')) * szybko;
    const bok = (k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft')) * szybko;
    const [c, s] = [Math.cos(this.obrot), Math.sin(this.obrot)];
    this.x += c * przod - s * bok;
    this.z += s * przod + c * bok;
    this.y += (k('KeyE', 'Space') - k('KeyQ')) * szybko * 0.7;
    const [metr] = this.tor(this.x, this.z);
    this.y = Math.max(v.path.at(metr, 0).y + 1.6, Math.min(this.y, 600));
    const q = Math.cos(this.pochyl);
    const od = new THREE.Vector3(this.x, this.y, this.z);
    const na = new THREE.Vector3(this.x + c * q * 60, this.y + Math.sin(this.pochyl) * 60, this.z + s * q * 60);
    v.aimAt(od, na, 58, 0.3, { distance: metr, lateral: 0, id: 'x' });
  }
}

/** Dwa ujęcia, których nie ma w zwykłej grze: tuż za bolidem i przelot nad całym torem. */
class Ujecie {
  private readonly game: Game;
  private readonly L: number;
  private co: 'za' | 'przelot' | null = null;
  private s = 0;
  private przed = 0;
  private readonly oko = new THREE.Vector3();
  private readonly cel = new THREE.Vector3();
  private swieze = true;
  constructor(game: Game, pack: TrackPack) {
    this.game = game;
    this.L = getTrack(pack.id as Parameters<typeof getTrack>[0]).length;
  }
  wlacz(co: 'za' | 'przelot' | null): void {
    this.co = co;
    this.swieze = true;
    this.przed = performance.now();
    const v = (this.game as unknown as { view: (Widok & Auta) | null }).view;
    if (!v) return;
    delete (v as Partial<Widok>).applyCamera;
    // poświata tylnych świateł jest dobrana do kamery z góry, a tuż za autem zasłaniałaby cały bolid
    const lampy = v.rearLights;
    delete (lampy as Partial<Lampy>).end;
    if (co === 'za') lampy.end = (px, wys, skala) => Object.getPrototypeOf(lampy).end.call(lampy, px, wys, skala * 0.3);
    if (!co) return;
    this.game.skipIntro();
    this.game.setAngle('heli');
    v.applyCamera = () => this.kadr(v);
  }
  private kadr(v: Widok & Auta): void {
    const teraz = performance.now();
    const dt = Math.min(0.1, (teraz - this.przed) / 1000);
    this.przed = teraz;
    const punkt = (s: number, wBok: number, wGore: number): THREE.Vector3 => {
      const p = v.path.at(s, wBok);
      return new THREE.Vector3(p.x, p.y + wGore, p.z);
    };
    let [oko, cel, fov] = [punkt(this.s, 0, 34), punkt(this.s + 95, 0, 2), 58];
    if (this.co === 'przelot') this.s = (this.s + 62 * dt) % this.L;
    else {
      const auto = v.cars.get((this.game as unknown as { follow: string }).follow) ?? [...v.cars.values()][0];
      if (!auto) return;
      const g = auto.model.g;
      [oko, cel, fov] = [
        g.localToWorld(new THREE.Vector3(-8.2, 2.9, 0)),
        g.localToWorld(new THREE.Vector3(9, 0.4, 0)),
        60,
      ];
    }
    // kamera lekko się spóźnia, więc nie powtarza drgań auta
    const k = this.swieze ? 1 : 1 - Math.exp(-(this.co === 'za' ? 14 : 3) * dt);
    this.swieze = false;
    this.oko.lerp(oko, k);
    this.cel.lerp(cel, k);
    v.aimAt(this.oko, this.cel, fov, 0.3, { distance: this.s, lateral: 0, id: 'x' });
  }
}
interface Lampy {
  end(px: number, wysokosc: number, skala: number): void;
}
interface Auta {
  readonly rearLights: Lampy;
  readonly cars: ReadonlyMap<string, { readonly model: { readonly g: THREE.Object3D } }>;
}

/** Budynki z własnymi modelami, boksy i start: do nich przenosi lista miejsc. */
const miejsca = (pack: TrackPack): Miejsce[] => {
  const t = getTrack(pack.id as Parameters<typeof getTrack>[0]);
  const wysoko = (x: number, z: number): number =>
    pack.scena.sights?.find((q) => Math.hypot(q.x - x, q.z - z) < 3)?.height ?? 18;
  const boksy = pack.swiat.obiekty.find((o) => o.rodzaj === 'kontrola') ?? pack.swiat.obiekty[0];
  const srodek = (r: readonly number[]): { x: number; z: number } => {
    let [x, z, a, b] = [0, 0, 0, 0];
    for (let i = 0; i < r.length; i += 2) [x, z] = [(a += r[i]!) + x, (b += r[i + 1]!) + z];
    return { x: x / (r.length * 5), z: z / (r.length * 5) };
  };
  // z map wchodzą też ronda daleko od toru: liczą się tylko te, przez które się jedzie
  const ronda = pack.swiat.ulice.ronda.flatMap((r): Miejsce[] => {
    const c = srodek(r.wyspa);
    const blisko = Array.from({ length: t.n }, (_, i) => Math.hypot(t.x[i]! - c.x, t.z[i]! - c.z));
    return r.nazwa && Math.min(...blisko) < 40
      ? [{ nazwa: r.nazwa[0]!.toUpperCase() + r.nazwa.slice(1), ...c, wysoko: 4, zGory: true }]
      : [];
  });
  const aleja = (nazwa: string, k: number): Miejsce[] => {
    const q = pack.pit?.points.at(k);
    return q ? [{ nazwa, x: q[0], z: q[1], wysoko: 4, zGory: true }] : [];
  };
  return [
    { nazwa: 'Linia startu', x: t.x[0]!, z: t.z[0]!, wysoko: 6 },
    ...(boksy ? [{ nazwa: 'Boksy i padok', x: boksy.x, z: boksy.z, wysoko: 26 }] : []),
    ...[...aleja('Wjazd do boksów', 12), ...aleja('Wyjazd z boksów', -12), ...ronda],
    ...(pack.swiat.miejsca ?? []),
    ...pack.swiat.modele
      .filter((m) => !m.tlo)
      .map((m) => ({ nazwa: m.nazwa, x: m.x, z: m.z, wysoko: wysoko(m.x, m.z), budynek: true }))
      .sort((a, b) => a.nazwa.localeCompare(b.nazwa, 'pl')),
  ];
};

export function uruchom(root: HTMLElement, pack: TrackPack, p: Proba, powrot?: () => void): Game {
  registerTrack(pack);
  document.title = pack.nazwa;
  const game = new Game();
  window.pitwall = game;
  createRoot(root).render(<App game={game} />);
  const setup: Partial<RaceSetup> = {
    track: pack.id as RaceSetup['track'],
    cars: p.auta,
    laps: p.okrazenia,
    timeOfDay: p.noc ? 'night' : 'day',
    weather: p.deszcz ? 'rain' : 'dry',
  };
  const pasek = document.createElement('div');
  pasek.className = 'zw';
  document.body.append(pasek);
  const przycisk = (tekst: string, akcja: () => void, klasa = ''): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = tekst;
    b.className = klasa;
    // spacja i Enter należą potem do gry, a nie do ostatnio klikniętego przycisku
    b.onclick = () => (b.blur(), akcja());
    return b;
  };
  /** Rozwijana lista budynków: trzydzieści przycisków zasłoniłoby miasto. */
  const lista = (co: readonly Miejsce[]): HTMLSelectElement => {
    const s = document.createElement('select');
    s.setAttribute('aria-label', 'Budynki do obejrzenia');
    s.append(new Option('Budynki…', ''), ...co.map((m, i) => new Option(m.nazwa, String(i))));
    s.onchange = () => {
      const m = co[Number(s.value)];
      s.blur();
      if (m) z.pokaz(m);
    };
    return s;
  };
  const z = (zwiedza = new Zwiedzanie(game, pack, rysuj));
  function rysuj(wl: boolean): void {
    document.body.classList.toggle('zwiedzanie', wl);
    document.body.classList.remove('bez-menu');
    pasek.replaceChildren(
      ...(wl
        ? [
            przycisk('Wróć do wyścigu', () => z.przelacz(false), 'glowny'),
            ...miejsca(pack)
              .filter((m) => !m.budynek)
              .map((m) => przycisk(m.nazwa, () => z.pokaz(m))),
            lista(miejsca(pack).filter((m) => m.budynek)),
            Object.assign(document.createElement('p'), {
              textContent:
                'Lot: W A S D lub strzałki. Wyżej i niżej: E i Q. Szybciej: Shift. Rozglądanie: przeciągnij myszą. H chowa to menu. Koniec: Esc.',
            }),
          ]
        : [
            przycisk('Zwiedzaj miasto', () =>
              z.pokaz(miejsca(pack).find((m) => /bazylika|ratusz/i.test(m.nazwa)) ?? miejsca(pack)[0]!),
            ),
            ...(powrot ? [przycisk('Mapa i warianty', powrot)] : []),
          ]),
    );
  }
  rysuj(false);
  let trzyma = false;
  window.addEventListener('pointerdown', (e) => (trzyma = e.target instanceof HTMLCanvasElement), true);
  window.addEventListener('pointerup', () => (trzyma = false), true);
  window.addEventListener(
    'pointermove',
    (e) => {
      if (z.wlaczone && trzyma) z.rozejrzyj(e.movementX, e.movementY);
    },
    true,
  );
  const ujecie = new Ujecie(game, pack);
  const kamera = (k: string): void => {
    z.przelacz(false);
    ujecie.wlacz(k === 'za' || k === 'przelot' ? k : null);
    const angle = ANGLES.find((a) => a === k) as Angle | undefined;
    if (angle) game.setAngle(angle);
  };
  // zatrzymanie próby zostawia ruchomą kamerę, więc można obejść miejsce, na które się patrzy
  let stoi = false;
  const krok = game.update.bind(game);
  game.update = (dt) => krok(stoi ? 0 : dt);
  window.podglad = {
    kamera,
    pauza: () => (stoi = !stoi),
    miejsce: (s) => {
      ujecie.wlacz(null);
      z.pokazTor(s);
      // w edytorze przyciski ujęć są obok, więc menu nie zasłania miejsca
      document.body.classList.add('bez-menu');
    },
  };
  if (p.jedz !== false) document.body.classList.add('wczytuje');
  // widok gry powstaje dopiero, gdy strona pokaże płótno
  setTimeout(() => {
    game.prepare(setup);
    if (p.jedz === false) return;
    game.start(setup);
    // ujęcie da się ustawić dopiero, gdy miasto jest wczytane
    const czekaj = (): void => {
      if (game.getSnapshot().building || !(game as unknown as { view: unknown }).view)
        return void setTimeout(czekaj, 150);
      document.body.classList.remove('wczytuje');
      if (p.kamera) kamera(p.kamera);
    };
    czekaj();
  }, 200);
  return game;
}
