/**
 * Klatki z postoju w alei: ta sama chwila wyścigu w dwóch wersjach gry albo krótka sekwencja ruchu.
 *
 *   node --experimental-strip-types tools/obraz/postoj.ts <gra.html> <plan.json> <folder> [id ...]
 *
 * Plan to lista postojów; wzór: tools/obraz/plan-postoj.json. Czas klatki to metry do stanowiska (`metres`) albo
 * sekundy od zatrzymania (`seconds`), albo krok wyścigu (`steps`). Bez `eye` zostaje kamera gry. Obok klatek powstaje
 * postoj.json z krokiem, harmonogramem i kosztem rysowania.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Damage } from '../../src/sim/damage.ts';
import type { Command } from '../../src/sim/types.ts';
import { DEFAULT_SETUP } from '../../src/sim/setup.ts';
import { GameWindow } from '../dev/picture.ts';

declare const window: any; // eslint-disable-line

type V3 = readonly [ahead: number, up: number, side: number];
interface View {
  /** Oko i cel w metrach od środka stanowiska albo auta: do przodu, w górę, w stronę garaży. */
  readonly eye: V3;
  readonly look: V3;
  readonly fov?: number;
  readonly on?: 'stall' | 'car';
  /** Uszkodzenia tylko na czas tego zdjęcia, według id kierowcy: ta sama chwila w kilku stanach auta. */
  readonly damage?: Readonly<Record<string, Partial<Damage>>>;
}
interface Stop {
  readonly id: string;
  /** Gotowa próba z menu albo zwykły wyścig z ustawieniami i ziarnem. */
  readonly trial?: string;
  readonly setup?: Record<string, unknown>;
  readonly seed?: number;
  readonly commands?: readonly Command[];
  /** Wezwanie gracza w pierwszym kroku próby. */
  readonly call?: { readonly compound: string; readonly lap: number; readonly wing?: boolean };
  /** Zderzenie na życzenie: w tym kroku auto gracza jest tuż za rywalem i o tyle m/s szybsze. Resztę liczy symulacja. */
  readonly bump?: { readonly step: number; readonly into: string; readonly faster: number; readonly aside: number };
  readonly metres?: readonly number[];
  readonly seconds?: readonly number[];
  readonly steps?: readonly number[];
  readonly views: Readonly<Record<string, View | null>>;
  readonly hud?: boolean;
  /** Ile klatek na sekundę liczy gra w drodze między zdjęciami: wynik nie może od tego zależeć. */
  readonly fps?: number;
}
interface Plan {
  readonly width?: number;
  readonly height?: number;
  readonly stops: readonly Stop[];
}

const [html, planFile, out, ...only] = process.argv.slice(2) as [string, string, string, ...string[]];
const { width = 1280, height = 720, stops } = JSON.parse(readFileSync(planFile, 'utf8')) as Plan;
mkdirSync(out, { recursive: true });
const all: unknown[] = [];

for (const stop of stops.filter(({ id }) => only.length === 0 || only.includes(id))) {
  const w = await GameWindow.open({ width, height, html });
  const { browser } = w;
  try {
    const setup = { ...DEFAULT_SETUP, track: 'monza', laps: 3, ...stop.setup } as typeof DEFAULT_SETUP;
    await w.start(setup, stop.seed ?? 5, stop.commands);
    if (stop.trial) {
      await browser.run((id: string) => window.pitwall.startTrial(id), stop.trial);
      await browser.until(
        'budowa toru',
        () => !window.pitwall.getSnapshot().building && !!window.pitwall.view && window.pitwall.screen === 'race',
      );
    }
    if (stop.call)
      await browser.run((call: Record<string, unknown>) => {
        const g = window.pitwall;
        const { race } = g.session;
        race.submit({ type: 'pit', step: race.step, driverId: g.me, ...call });
      }, stop.call);
    /** Jedzie małymi krokami, aż chwila nadejdzie; rysuje tylko ostatnie dwie sekundy. */
    const drive = async (kind: 'metres' | 'seconds' | 'steps', goal: number): Promise<void> => {
      for (;;) {
        const done = await browser.run(
          ({ kind, goal, dt }: { kind: string; goal: number; dt: number }) => {
            const g = window.pitwall;
            const { race } = g.session;
            const { view } = g;
            g.paused = false;
            const lane = race.pits?.lane;
            const left = (): number => {
              if (kind === 'steps') return (goal - race.step) / 60;
              const { pit, pits } = race.car(g.me);
              if (kind === 'metres') {
                if (pit?.stop) return 0;
                return pit ? (lane.stalls[pit.box] - pit.u - goal) / 22 : 99;
              }
              const at = pit?.stop?.at ?? (pits.length ? race.step - 60 * goal : null);
              return at === null ? 99 : (at + goal * 60 - race.step) / 60;
            };
            for (let i = 0; i < 400; i++) {
              const time = left();
              if (time <= 1e-6 || race.over) return true;
              g.view = time > 2 ? null : view;
              g.update(Math.min(time > 2 ? 0.1 : dt, time));
              g.view = view;
              if (time <= 2 && i > 20) return false;
            }
            return false;
          },
          { kind, goal, dt: 1 / (stop.fps ?? 30) },
        );
        if (done) return;
      }
    };
    if (stop.bump) {
      await drive('steps', stop.bump.step);
      await browser.run(({ into, faster, aside }: { into: string; faster: number; aside: number }) => {
        const g = window.pitwall;
        const { race } = g.session;
        const { distance, lateral, speed } = race.car(into);
        Object.assign(race.car(g.me), { distance: distance - 6, lateral: lateral + aside, speed: speed + faster });
      }, stop.bump);
    }
    const moments = (['steps', 'metres', 'seconds'] as const).flatMap((kind) =>
      (stop[kind] ?? []).map((goal) => [kind, goal] as const),
    );
    await w.drawing(false);
    for (const [n, [kind, goal]] of moments.entries()) {
      await drive(kind, goal);
      for (const [name, view] of Object.entries(stop.views)) {
        await w.drawing(true);
        const facts = await browser.run(
          ({ view, hud }: { view: View | null; hud: boolean }) => {
            const g = window.pitwall;
            const { view: v } = g;
            delete v.filmed;
            if (view?.eye) v.filmed = () => ({ name: 'change', on: 'stall', fov: 46, ...view });
            const { race } = g.session;
            const real = Object.keys(view?.damage ?? {}).map((id) => [race.car(id), race.car(id).damage] as const);
            for (const [car] of real) {
              const none = { wing: [0, 0], rear: [0, 0], floor: [0, 0], arm: [0, 0], paint: [0, 0] };
              car.damage = { ...none, ...view!.damage![car.driverId] };
            }
            document.querySelector('#root')?.toggleAttribute('data-proba', !hud);
            if (!hud && !document.querySelector('#proba-styl')) {
              const style = document.createElement('style');
              style.id = 'proba-styl';
              style.textContent = '[data-proba] :not(:has(canvas)):not(canvas){visibility:hidden!important}';
              document.head.append(style);
            }
            const free = v.free;
            if (!hud) v.free = { x: 0, y: 0, w: innerWidth, h: innerHeight };
            v.streak = 0;
            g.update(0);
            g.update(0);
            v.free = free;
            const { pit, damage } = race.car(g.me);
            for (const [car, was] of real) car.damage = was;
            return { krok: race.step, pit, damage, ...v.stats };
          },
          { view, hud: stop.hud ?? false },
        );
        const file = `${stop.id}-${name}-${String(n).padStart(2, '0')}.png`;
        writeFileSync(join(out, file), await browser.shot());
        await browser.run(() => delete window.pitwall.view.filmed);
        await w.drawing(false);
        all.push({ plik: file, [kind]: goal, ...facts });
      }
    }
    if (browser.errors.length) console.log(stop.id, 'BŁĘDY', browser.errors);
  } finally {
    await w.close();
  }
}
writeFileSync(join(out, 'postoj.json'), JSON.stringify(all, null, 1));
console.log(`${all.length} klatek w ${out}`);
