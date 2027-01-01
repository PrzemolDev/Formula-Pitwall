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
  /** Ustawia kamerę po tej stronie budynku, po której biegnie tor. */
  pokaz(m: Miejsce): void {
    const v = this.widok;
    if (!v) return;
    const [s] = this.tor(m.x, m.z);
    const p = v.path.at(s, 0);
    const l = Math.hypot(p.x - m.x, p.z - m.z) || 1;
    const daleko = 48 + m.wysoko * 1.2;
    this.x = m.x + ((p.x - m.x) / l) * daleko;
    this.z = m.z + ((p.z - m.z) / l) * daleko;
    this.y = p.y + 10 + m.wysoko * 0.55;
    this.obrot = Math.atan2(m.z - this.z, m.x - this.x);
    this.pochyl = -0.16;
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

/** Budynki z własnymi modelami, boksy i start: do nich przenosi lista miejsc. */
const miejsca = (pack: TrackPack): Miejsce[] => {
  const t = getTrack(pack.id as Parameters<typeof getTrack>[0]);
  const wysoko = (x: number, z: number): number =>
    pack.scena.sights?.find((q) => Math.hypot(q.x - x, q.z - z) < 3)?.height ?? 18;
  const boksy = pack.swiat.obiekty.find((o) => o.rodzaj === 'kontrola') ?? pack.swiat.obiekty[0];
  return [
    { nazwa: 'Linia startu', x: t.x[0]!, z: t.z[0]!, wysoko: 6 },
    ...(boksy ? [{ nazwa: 'Boksy i padok', x: boksy.x, z: boksy.z, wysoko: 26 }] : []),
    ...(pack.swiat.miejsca ?? []),
    ...pack.swiat.modele
      .filter((m) => !m.tlo)
      .map((m) => ({ nazwa: m.nazwa, x: m.x, z: m.z, wysoko: wysoko(m.x, m.z) })),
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
  const z = (zwiedza = new Zwiedzanie(game, pack, rysuj));
  function rysuj(wl: boolean): void {
    document.body.classList.toggle('zwiedzanie', wl);
    pasek.replaceChildren(
      ...(wl
        ? [
            przycisk('Wróć do wyścigu', () => z.przelacz(false), 'glowny'),
            ...miejsca(pack).map((m) => przycisk(m.nazwa, () => z.pokaz(m))),
            Object.assign(document.createElement('p'), {
              textContent:
                'Lot: W A S D lub strzałki. Wyżej i niżej: E i Q. Szybciej: Shift. Rozglądanie: przeciągnij myszą. Koniec: Esc.',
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
  // widok gry powstaje dopiero, gdy strona pokaże płótno
  setTimeout(() => {
    game.prepare(setup);
    if (p.jedz === false) return;
    game.start(setup);
    const angle = ANGLES.find((a) => a === p.kamera) as Angle | undefined;
    if (angle) game.setAngle(angle);
  }, 200);
  return game;
}
/** Do użycia przez edytor, w którym gra działa w ramce. */
export const pokazTor = (s: number): void => zwiedza?.pokazTor(s);
