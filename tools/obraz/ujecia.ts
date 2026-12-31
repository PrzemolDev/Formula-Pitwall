/**
 * Pary obrazów z tej samej chwili wyścigu: bez dodatków graficznych i z nimi.
 *
 *   node --experimental-strip-types tools/obraz/ujecia.ts <gra.html> <plan.json> <folder>
 *
 * Plan to lista wyścigów z ujęciami; wzór: tools/obraz/plan-*.json. Każde ujęcie zapisuje obraz PNG dla każdego
 * wariantu, a na końcu ujecia.json z kamerą, krokiem, pogodą, rozdzielczością, liczbą aut, wywołań i trójkątów.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Race as Simulation } from '../../src/sim/race.ts';
import { DEFAULT_SETUP, PLAYER_ID, setupConfig, withPlayers } from '../../src/sim/setup.ts';
import { Browser } from '../dev/browser.ts';
import { GameWindow } from '../dev/picture.ts';

declare const window: any; // eslint-disable-line

type Camera = Parameters<GameWindow['aim']>[0];
interface Shot {
  readonly id: string;
  readonly step?: number;
  /** Ile ostatnich sekund rysować klatka po klatce. */
  readonly drawn?: number;
  /** Własna kamera; bez niej kamera gry z podanym przybliżeniem. */
  readonly camera?: Partial<Camera>;
  readonly zoom?: number;
  readonly shot?: 'own' | 'track';
  /** Cała strona razem z panelami, tak jak widzi ją gracz. */
  readonly panels?: boolean;
  readonly only?: readonly string[];
  /** Zamiast kroku: chwila, w której auto gracza stoi na stanowisku od tylu sekund. */
  readonly stopped?: number;
  /** Zamiast kroku: chwila, w której auto gracza mija to miejsce toru (m od mety) na tym okrążeniu; kamera pilnuje gracza. */
  readonly at?: { readonly lap: number; readonly s: number };
  /** Zamiast toru: bolid gracza w hali garażu, z kamerą na tym kącie, wysokości i odległości. */
  readonly garage?: { readonly turn: number; readonly lift: number; readonly dist: number };
  /** Bez rozmycia ruchu, żeby było widać samą jezdnię. */
  readonly sharp?: boolean;
  /**
   * Próbne ułożenie aut tylko na obrazie, na przykład kołem na tarce. Wyścig o tym nie wie, a w spisie ujęć jest to
   * zapisane, żeby nikt nie wziął takiego zdjęcia za chwilę z gry.
   */
  readonly poses?: Readonly<Record<string, Readonly<Record<string, number>>>>;
}
interface Race {
  readonly setup: Record<string, unknown>;
  readonly seed?: number;
  /** Polecenia gracza, na przykład zjazd do boksów. */
  readonly commands?: readonly unknown[];
  readonly shots: readonly Shot[];
}
interface Plan {
  readonly width?: number;
  readonly height?: number;
  readonly variants: Readonly<Record<string, Readonly<Record<string, number>> | null>>;
  readonly races: readonly Race[];
}

const [html, planFile, out] = process.argv.slice(2) as [string, string, string];
const plan = JSON.parse(readFileSync(planFile, 'utf8')) as Plan;
const { width = 1280, height = 720 } = plan;
mkdirSync(out, { recursive: true });
const all: unknown[] = [];

/** Krok, w którym auto gracza mija to miejsce: ten sam wyścig policzony osobno, bez obrazu. */
const passing = ({ setup, seed, commands }: Race, { lap, s }: { lap: number; s: number }): number => {
  const config = setupConfig({ ...DEFAULT_SETUP, track: 'monza', laps: 3, ...setup } as never, seed ?? 5);
  const race = new Simulation(withPlayers(config, new Set([PLAYER_ID])));
  for (const c of commands ?? []) race.submit(c as never);
  const goal = (lap - 1) * race.track.length + s;
  while (race.phase !== 'finished' && race.car(PLAYER_ID).distance < goal) race.advance();
  return race.step;
};

const one = async (race: Race): Promise<void> => {
  const browser = await Browser.open({ width, height, timeout: 200 });
  const w = Object.assign(Object.create(GameWindow.prototype) as GameWindow, { browser, width, height });
  try {
    await browser.before(`(() => {
      localStorage.setItem('pitwall-jakosc', 'high');
      let n = 1; Math.random = () => (n = (n * 16807) % 2147483647) / 2147483647;
      window.requestAnimationFrame = () => 1;
    })()`);
    await browser.goto(html);
    await browser.until(
      'ekran startowy',
      () => !!document.querySelector('#start, #problem') && !!window.pitwall?.view,
      90,
    );
    await w.start(
      { ...DEFAULT_SETUP, track: 'monza', laps: 3, ...race.setup } as never,
      race.seed ?? 5,
      race.commands as never,
    );
    // droga do ujęcia liczy się bez rysowania: dym, ślady i krople powstają, a czeka się tylko na gotowy obraz
    const drawing = (on: boolean): Promise<void> =>
      browser.run((on: boolean) => {
        const gl = window.pitwall.view.renderer.getContext();
        for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])
          if (on) delete gl[n];
          else gl[n] = () => undefined;
      }, on);
    for (const shot of race.shots) {
      await drawing(false);
      const { stopped, at } = shot;
      const goal = at
        ? passing(race, at)
        : stopped === undefined
          ? shot.step!
          : await browser.run((stopped: number) => {
              const g = window.pitwall;
              const { race } = g.session;
              const { view } = g;
              g.view = null;
              for (let i = 0; i < 9000 && !race.car(g.me).pit?.stop; i++) g.update(0.1);
              g.view = view;
              return Math.round(race.step + stopped * 60);
            }, stopped);
      const step = await w.advance({ step: goal }, shot.drawn ?? 1.5);
      await browser.run((poses: Record<string, Record<string, number>> | null) => {
        const { view } = window.pitwall;
        delete view.render;
        delete view.where;
        if (!poses) return;
        const { render, where } = view;
        const placed = (p: { id: string }): unknown => ({ ...p, ...poses[p.id] });
        // kamera też celuje w próbne miejsce
        view.where = (p: { id: string }) => where.call(view, placed(p));
        view.render = (racing: { id: string }[], ...rest: unknown[]) => render.call(view, racing.map(placed), ...rest);
      }, shot.poses ?? null);
      if (shot.camera) {
        const mine = (): number => {
          const g = window.pitwall;
          return 1 + g.session.race.order().findIndex((c: { driverId: string }) => c.driverId === g.me);
        };
        await w.aim({ follow: at ? await browser.run(mine) : 1, hud: false, ...shot.camera } as Camera);
      } else
        await browser.run(
          ({ zoom, shot }) => {
            const g = window.pitwall;
            const { rig } = g.view;
            delete rig.update;
            rig.setShot(shot);
            if (zoom) rig.zoom[shot] = zoom;
            g.follow = g.me;
            g.snapCamera = true;
            // skok kamery czyści cząstki, a na zdjęciu mają zostać: woda spod kół, dym i ślady powstały w drodze
            const { spray, smoke, skids, sparks, debris } = g.view;
            const kept = [spray, smoke, skids, sparks, debris];
            for (const k of kept) k.clear = () => undefined;
            for (let i = 0; i < 3; i++) g.update(0);
            for (const k of kept) delete k.clear;
          },
          { zoom: shot.zoom ?? 0, shot: shot.shot ?? 'own' },
        );
      await drawing(true);
      // malowania, które powstały w drodze bez rysowania, są puste
      await browser.run(() => {
        for (const { model } of window.pitwall.view.cars.values()) model.restore();
      });
      await browser.run((on: boolean) => (window.pitwall.view.blurOn = on), !shot.sharp);
      for (const [name, levels] of Object.entries(plan.variants)) {
        if (shot.only && !shot.only.includes(name)) continue;
        const result = await browser.run(
          ({ levels, posed, garage }: { levels: Record<string, number> | null; posed: boolean; garage: unknown }) => {
            const g = window.pitwall;
            if (levels) window.pitwallObraz?.setLevels(levels);
            // próbne ułożenie zaczyna się od razu w spoczynku
            g.snapCamera ||= posed;
            // przy zatrzymanym czasie rozmycie z poprzedniej chwili nie zdążyłoby zniknąć w alei
            if (g.session.race.car(g.follow)?.pit) g.view.streak = 0;
            const { view } = g;
            if (garage) {
              Object.assign(view.showroom.now, garage);
              Object.assign(view.showroom.want, garage);
              // malowanie może powstać dopiero przy pierwszym rysowaniu
              for (let i = 0; i < 2; i++) {
                view.renderer.info.reset();
                view.renderStudio(g.me, 0);
              }
            } else g.update(0);
            const canvas = view.renderer.domElement as HTMLCanvasElement;
            const { x, y, z, dist, tilt, head } = view.rig.state;
            return {
              picture: canvas.toDataURL('image/png'),
              facts: {
                ...{ krok: g.session.race.step, auta: g.session.race.cars.length },
                ...{ kamera: { x, y, z, dist, tilt, head }, obraz: [canvas.width, canvas.height], ...view.stats },
              },
            };
          },
          { levels, posed: !!shot.poses, garage: shot.garage ?? null },
        );
        const page = shot.panels
          ? (await browser.run(() => {
              document.querySelector('#proba-styl')?.remove();
              window.pitwall.hud = true;
            }),
            await w.view())
          : null;
        writeFileSync(
          join(out, `${shot.id}-${name}.png`),
          page ?? Buffer.from(result.picture.split(',')[1]!, 'base64'),
        );
        all.push({
          ujecie: shot.id,
          wariant: name,
          ...race.setup,
          ziarno: race.seed ?? 5,
          zadanyKrok: step,
          probneUlozenie: shot.poses,
          ...result.facts,
        });
      }
    }
    if (browser.errors.length) console.log('BŁĘDY', browser.errors);
  } finally {
    await browser.close();
  }
};
await Promise.all(plan.races.map(one));
writeFileSync(join(out, 'ujecia.json'), JSON.stringify(all, null, 1));
console.log(`${all.length} obrazów w ${out}`);
