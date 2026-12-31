/**
 * Prawdziwa gra w przeglądarce, prowadzona krok po kroku: start z podanymi ustawieniami i ziarnem, zatrzymanie w wybranym
 * kroku, własna kamera i zrzut. Korzysta z window.pitwall, które gra udostępnia próbom, i niczego w niej nie zmienia.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETUP, type RaceSetup } from '../../src/sim/setup.ts';
import type { Recording } from '../../src/sim/replay.ts';
import type { Command, GridEntry } from '../../src/sim/types.ts';
import { Browser } from './browser.ts';
import { GAME_HTML, SCENARIOS } from './env.ts';

export interface Camera {
  readonly id: string;
  readonly about: string;
  /** Chwila zdjęcia: krok symulacji, ten sam w każdym wariancie pogody i pory dnia. */
  readonly step: number;
  /** Miejsce auta w kolejności na torze, licząc od 1. */
  readonly follow: number;
  /** Punkt, na który patrzy kamera: metry przed autem i w bok od niego. Bez tych pól zostaje zwykła kamera gry. */
  readonly ahead?: number;
  readonly side?: number;
  /** Kierunek patrzenia względem kierunku jazdy (°), pochylenie od pionu (°) i odległość (m). */
  readonly turn?: number;
  readonly tilt?: number;
  readonly dist?: number;
  readonly hud: boolean;
  /** Ile procent punktów może się różnić od wzorca, zanim próba zgłosi zmianę obrazu. */
  readonly tolerance?: number;
}
/**
 * Krótki ruch zamiast jednej chwili: kolejne klatki z jednego wyścigu. Praca kół, przełączanie dokładności bolidu, iskry
 * i powrót z całego toru są widoczne dopiero jedna po drugiej.
 */
export interface Sequence {
  readonly id: string;
  readonly about: string;
  readonly track: string;
  /** Scenariusz z porą dnia i pogodą. */
  readonly scenario: string;
  readonly step: number;
  readonly count: number;
  /** Ile kroków między klatkami. 0: czas stoi, a rusza się tylko kamera. */
  readonly every: number;
  readonly camera?: Omit<Camera, 'id' | 'about' | 'step'>;
  /** Odległość kamery w ostatniej klatce; zmienia się równo od dist. */
  readonly distTo?: number;
  /** Kamera gry w kolejnych klatkach: cały tor albo własne auto. */
  readonly shots?: readonly ('full' | 'own')[];
  /** Próbne przesunięcie auta z miejsca follow na obrazie, na przykład na tarkę. Wyścig o nim nie wie. */
  readonly lateral?: number;
}
export const loadSequences = (): Sequence[] =>
  JSON.parse(readFileSync(join(SCENARIOS, 'sekwencje.json'), 'utf8')) as Sequence[];

export const loadCameras = (): Camera[] => JSON.parse(readFileSync(join(SCENARIOS, 'kamery.json'), 'utf8')) as Camera[];

export type Renderer = 'sprzętowy' | 'programowy' | 'brak';
export interface Graphics {
  readonly kind: Renderer;
  readonly name: string;
  readonly size: string;
  readonly quality: string;
  readonly browser: string;
}

/** Dostęp do wnętrza gry z poziomu strony; nazwy pól są takie jak w src/app/game.ts i src/render/view.ts. */
declare const window: { pitwall: any }; // eslint-disable-line

export interface GameOptions {
  readonly width?: number;
  readonly height?: number;
  readonly quality?: 'low' | 'medium' | 'high';
  /** Prawdziwy czas i widoczna animacja zamiast klatek na żądanie. */
  readonly live?: boolean;
  readonly unlimited?: boolean;
  readonly visible?: boolean;
  /** Plik gry, gdy nie chodzi o tę zbudowaną obok. */
  readonly html?: string;
}

export class GameWindow {
  readonly browser: Browser;
  readonly graphics: Graphics;
  readonly width: number;
  readonly height: number;

  private constructor(browser: Browser, graphics: Graphics, width: number, height: number) {
    this.browser = browser;
    this.graphics = graphics;
    this.width = width;
    this.height = height;
  }

  static async open({
    width = 1280,
    height = 720,
    quality = 'high',
    live = false,
    unlimited = false,
    visible = false,
    html = GAME_HTML,
  }: GameOptions = {}): Promise<GameWindow> {
    const browser = await Browser.open({ width, height, visible, unlimited });
    try {
      await browser.before(`(() => {
        localStorage.setItem('pitwall-jakosc', '${quality}');
        // dym i iskry mają na każdym przebiegu te same losy, żeby obrazy dało się porównać
        let number = 1;
        Math.random = () => (number = (number * 16807) % 2147483647) / 2147483647;
        if (${live}) return;
        window.requestAnimationFrame = () => 1;
        // bez karty graficznej narysowanie klatki trwa sekundę, a droga do ujęcia to dziesiątki klatek, których nikt nie ogląda
        window.probaRysuje = (on) => {
          const { renderer } = window.pitwall.view;
          const gl = renderer.getContext();
          // własne tekstury gry, na przykład malowanie bolidu, powstają raz i zostają na później, więc rysują się zawsze
          const passing = () => {
            const to = renderer.getRenderTarget();
            return !to || (to.width === gl.drawingBufferWidth && to.height === gl.drawingBufferHeight);
          };
          for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
            delete gl[n];
            const draw = gl[n];
            if (!on) gl[n] = (...args) => (passing() ? undefined : draw.apply(gl, args));
          }
        };
      })()`);
      await browser.goto(html);
      await browser.until('ekran startowy gry', () => !!document.querySelector('#start, #problem'), 90);
      const found = await browser.run(() => {
        if (document.querySelector('#problem')) return null;
        const gl = document.querySelector('canvas')!.getContext('webgl2');
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null;
      });
      const { product } = (await browser.send('Browser.getVersion', {}, false)) as { product: string };
      const software = /swiftshader|llvmpipe|softpipe|basic render|software/i;
      const kind = !found ? 'brak' : software.test(found) ? 'programowy' : 'sprzętowy';
      const graphics = {
        kind,
        name: found ?? 'brak WebGL',
        size: `${width}×${height}`,
        quality,
        browser: product,
      } as const;
      return new GameWindow(browser, graphics, width, height);
    } catch (e) {
      await browser.close();
      throw e;
    }
  }

  /** Jaka to przeglądarka i kto rysuje obraz, bez zaczynania wyścigu. */
  static async probe(html: string): Promise<Graphics> {
    const game = await GameWindow.open({ width: 320, height: 240, quality: 'low', html });
    await game.close();
    return game.graphics;
  }

  /** Start bez menu. Polecenia z zapisu wyścigu bez obrazu trafiają do kolejki i działają w swoich krokach. */
  async start(setup: RaceSetup, seed: number, commands: readonly Command[] = []): Promise<void> {
    // dokładny bolid doczytuje się w tle i zużywa losy tak samo jak mgła, więc budowa toru rusza dopiero po nim
    await this.browser.until('dokładny bolid', () => window.pitwall.view && window.pitwall.view.assets?.close !== null);
    await this.browser.run(
      ({ setup, seed, commands }) => {
        const g = window.pitwall;
        // gra losuje ziarno przez Math.random, więc na chwilę startu podajemy właśnie to
        const random = Math.random;
        Math.random = () => seed / 4294967296;
        try {
          g.start(setup);
        } finally {
          Math.random = random;
        }
        for (const c of commands) g.session.race.submit(c);
      },
      { setup, seed, commands },
    );
    await this.browser.until('budowa toru', () => !window.pitwall.getSnapshot().building && !!window.pitwall.view);
    await this.browser.run(() => document.fonts.ready.then(() => undefined));
  }

  /** Ustawia na starcie wyścig z zapisu, z tą samą stawką i tymi samymi poleceniami, i pokazuje jego tor. */
  async replay({ config, commands }: Recording, me: string, follow: string): Promise<void> {
    const { trackId: track, timeOfDay = 'day', weather = 'dry', laps } = config;
    const cars = config.grid.length === 10 ? 10 : 5;
    await this.start({ ...DEFAULT_SETUP, cars, track, timeOfDay, weather, laps }, config.seed ?? 0);
    await this.browser.run(
      ({ config, commands, me, follow }) => {
        const g = window.pitwall;
        g.setPlayer(me, {});
        g.session = new g.session.constructor(config, g.session.seats);
        for (const c of commands) g.session.race.submit(c);
        g.setup = { ...g.setup, ...config };
        g.remember();
        g.resetRaceView();
        g.follow = follow;
      },
      { config, commands, me, follow },
    );
  }

  /** Dokłada do bieżącego wyścigu próbne auta. Tylko do pomiaru: gra ma na razie pięć bolidów. */
  async crowd(more: readonly GridEntry[]): Promise<number> {
    return this.browser.run(async (more) => {
      const g = window.pitwall;
      const { view } = g;
      // spis kierowców jest zamknięty w pliku gry, więc podpatrujemy go, gdy gra sama w nim szuka
      const find = Array.prototype.find;
      const known = await new Promise<Record<string, unknown>[]>((resolve) => {
        Array.prototype.find = function (this: Record<string, unknown>[], ...a: [never]) {
          if (this[0]?.code && this[0].team !== undefined && this[0].id) resolve(this);
          return find.apply(this, a);
        } as typeof find;
      });
      Array.prototype.find = find;
      const { race, seats } = g.session;
      const own = race.config.grid;
      // opony i pozostałe pola jak u prawdziwych rywali, bo zależą od pogody
      const grid = [
        ...own,
        ...more.map((m, i) => ({ ...own[1 + (i % (own.length - 1))], ...m, slot: own.length + i })),
      ];
      // widok zna tylko prawdziwych kierowców: dodatkowe auto rysujemy jako kopię rywala i zapisujemy pod nową nazwą
      const people = { ...g.people };
      more.forEach(({ driverId }, i) => {
        const like = own[1 + (i % (own.length - 1))].driverId;
        const code = `#${own.length + i + 1}`;
        known.push({ ...known.find((d) => d.id === like), id: driverId, number: own.length + i + 1, code });
        people[driverId] = { ...people[like], name: `Próbny ${i + 1}`, code };
        const [car, label] = [view.cars.get(like), view.labels.get(like)];
        view.addCar({ id: like, number: own.length + i + 1, code, name: `Próbny ${i + 1}` });
        view.cars.set(driverId, view.cars.get(like));
        view.labels.set(driverId, view.labels.get(like));
        view.cars.set(like, car);
        view.labels.set(like, label);
      });
      g.people = people;
      g.session = new g.session.constructor({ ...race.config, grid }, seats);
      // przy setkach klatek na sekundę pierwsza klatka wypada przed pierwszym krokiem i potrzebuje położeń wszystkich aut
      g.remember();
      return g.session.race.cars.length as number;
    }, more);
  }

  /**
   * Przewija bez rysowania do chwili, którą chcemy zmierzyć. „zjazd”: wszystkie auta mają wezwanie na to samo okrążenie
   * i pierwsze jest już w alei. „restart”: auto stojące na torze wywołuje Safety Car, a lider właśnie mija linię po jego
   * zjeździe. Obie chwile są wymuszone, więc nadają się tylko do pomiaru.
   */
  async until(moment: 'zjazd' | 'restart'): Promise<void> {
    await this.browser.run((moment) => {
      const { race } = window.pitwall.session;
      if (moment === 'zjazd')
        for (const { driverId, tyres } of race.cars)
          race.submit({ type: 'pit', step: race.step, driverId, compound: tyres.compound, lap: 2 });
    }, moment);
    for (let left = 60 * 400; left > 0; left -= 600) {
      const there = await this.browser.run((moment) => {
        const g = window.pitwall;
        const { view, session } = g;
        const { race } = session;
        const reached = (): boolean =>
          moment === 'zjazd' ? race.cars.some((c: { pit: unknown }) => c.pit) : race.control?.state.phase === 'restart';
        g.view = null;
        for (let i = 0; i < 600 && !reached(); i++) {
          g.update(1 / 60);
          if (moment === 'zjazd' || race.time < 50 || race.cars.some((c: { out: unknown }) => c.out)) continue;
          const last = race.order().at(-1);
          const trouble = {
            ...{ kind: 'spin', cause: 'burst', since: race.time, side: 1, from: last.lateral, entry: 0, push: 0 },
            ...{ zone: 0, ahead: [], yaw: 1, turning: null },
          };
          Object.assign(last, { trouble, burst: null, box: null, speed: 0, acceleration: 0, lateralSpeed: 0 });
          last.out = { at: race.time, corner: 'próba', hit: 9, cleared: false };
        }
        g.view = view;
        g.snapCamera = true;
        return reached();
      }, moment);
      if (there) return;
    }
    throw new Error(`Nie doczekałem się chwili: ${moment}.`);
  }

  /** Czasy kolejnych klatek (ms) w grze, która jedzie sama. */
  async frames(warmUp: number, seconds: number): Promise<number[]> {
    return this.browser.run(
      ({ warmUp, seconds }) =>
        new Promise<number[]>((resolve) => {
          const all: number[] = [];
          let last = 0;
          const begin = performance.now() + warmUp * 1000;
          const tick = (now: number): void => {
            if (now > begin && last) all.push(now - last);
            last = now;
            if (now > begin + seconds * 1000) resolve(all);
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
      { warmUp, seconds },
    );
  }

  /**
   * Dojeżdża do podanego kroku. Ostatnie sekundy (drawn) rysuje klatka po klatce, żeby dym, ślady, a później deszcz
   * i mgła wodna zdążyły powstać. Zwraca krok, na którym stanęła gra.
   */
  async advance({ step }: { step: number }, drawn = 0, fps = 20): Promise<number> {
    const quietly = step - Math.round(drawn * 60);
    for (;;) {
      const state = await this.browser.run(
        ({ step, quietly, parts }) => {
          const g = window.pitwall;
          const { race } = g.session;
          const { view } = g;
          const quiet = race.step < quietly;
          if (quiet) g.view = null;
          const to = quiet ? quietly : step;
          for (let i = 0; i < (quiet ? 4000 : 8) && race.step < to && !race.over; i++)
            g.update(Math.min(quiet ? 1 : parts, to - race.step) / 60);
          g.view = view;
          return { done: race.over || race.step >= step, step: race.step as number };
        },
        { step, quietly, parts: Math.max(1, Math.round(60 / fps)) },
      );
      if (state.done) return state.step;
    }
  }

  /**
   * Czy klatki trafiają na ekran. Dym, mgła, ślady i kamera liczą się tak samo także bez rysowania, a malowania
   * i cienie rysują się dalej, więc zdjęcie na końcu drogi jest co do punktu takie samo.
   */
  async drawing(on: boolean): Promise<void> {
    await this.browser.run((on: boolean) => (window as any).probaRysuje(on), on); // eslint-disable-line
  }

  /** Jazda do kroku nierównymi klatkami, jak na przeciążonym komputerze. Co dwusetna klatka jest naprawdę rysowana. */
  async unevenly(step: number): Promise<void> {
    for (;;) {
      const done = await this.browser.run((step: number) => {
        const g = window.pitwall;
        const { race } = g.session;
        const { view } = g;
        const lengths = [1 / 60, 1 / 30, 0.05, 0.007, 0.1, 1 / 144, 0.021];
        for (let i = 0; i < 1000 && race.step < step && !race.over; i++) {
          const left = (step - race.step) / 60;
          g.view = i % 200 === 7 ? view : null;
          g.update(Math.min(lengths[i % lengths.length]!, left));
        }
        g.view = view;
        return race.over || race.step >= step;
      }, step);
      if (done) return;
    }
  }
  async progress(): Promise<{ step: number; over: boolean }> {
    return this.browser.run(() => {
      const { race } = window.pitwall.session;
      return { step: race.step, over: race.over };
    });
  }

  /** Obraz z wybranej kamery w bieżącej chwili wyścigu. Czas stoi, a kamera nie płynie. */
  async shot(camera: Camera, sparing = false): Promise<Buffer> {
    await this.aim(camera, sparing);
    return this.browser.shot();
  }
  /** Kamera gry na cały tor albo na auto gracza, tak jak po naciśnięciu przycisku „Cały tor”. Dalej płynie z czasem. */
  async gameShot(shot: 'full' | 'own'): Promise<void> {
    await this.browser.run((shot) => {
      const g = window.pitwall;
      delete g.view.rig.update;
      g.setShot(shot);
      g.follow = g.me;
    }, shot);
  }
  /** Próbne przesunięcie jednego auta tylko na obrazie; null przywraca prawdziwe miejsce. */
  async pose(follow: number, lateral: number | null): Promise<void> {
    await this.browser.run(
      ({ follow, lateral }) => {
        const { view, session } = window.pitwall;
        delete view.render;
        delete view.where;
        if (lateral === null) return;
        const id = session.race.order()[follow - 1].driverId;
        const { render, where } = view;
        const placed = (p: { id: string }): unknown => (p.id === id ? { ...p, lateral } : p);
        view.where = (p: { id: string }) => where.call(view, placed(p));
        view.render = (racing: { id: string }[], ...rest: unknown[]) => render.call(view, racing.map(placed), ...rest);
      },
      { follow, lateral },
    );
  }
  /** Obraz taki, jaki widzi gracz: jego kamera i panele. */
  async view(): Promise<Buffer> {
    await this.browser.run(() => {
      window.pitwall.update(0);
      window.pitwall.publish();
      return new Promise<void>((r) => setTimeout(r, 120));
    });
    return this.browser.shot();
  }
  /** Panele widoczne na stronie i materiały, których obraz się nie wczytał. */
  async health(): Promise<{ panels: string[]; missing: string[] }> {
    return this.browser.run(() => {
      const panels = [...document.querySelectorAll<HTMLElement>('#root [id]')]
        .filter((e) => {
          const { width, height } = e.getBoundingClientRect();
          const { visibility, opacity } = getComputedStyle(e);
          return width > 1 && height > 1 && visibility === 'visible' && +opacity > 0.05 && !e.querySelector('canvas');
        })
        .map((e) => e.id)
        .sort();
      const missing = new Set<string>();
      window.pitwall.view.scene.traverse((o: any) => {
        for (const m of [o.material ?? []].flat())
          for (const [key, t] of Object.entries<any>(m))
            if (t?.isTexture && !(t.image?.width > 0) && !t.isRenderTargetTexture)
              missing.add(`${o.name || o.type}: ${m.name || m.type}.${key}`);
      });
      return { panels, missing: [...missing] };
    });
  }
  /** sparing: rysuje tylko ostatnią klatkę, bo wcześniejsze tylko ustawiają kamerę. follow 0 to auto, za którym jest gra. */
  async aim(camera: Camera, sparing = false): Promise<void> {
    await this.browser.run(
      (c: Camera & { sparing: boolean }) => {
        const g = window.pitwall;
        const { race } = g.session;
        const { view } = g;
        const car = c.follow ? race.order()[Math.min(c.follow, race.cars.length) - 1] : race.car(g.follow);
        g.follow = car.driverId;
        g.hud = c.hud;
        const { rig } = view;
        delete rig.update;
        if (c.dist !== undefined) {
          const own = rig.update.bind(rig);
          const rad = Math.PI / 180;
          rig.update = (...args: unknown[]) => {
            own(...args);
            const at = view.where({ distance: car.distance, lateral: car.lateral, pit: null, id: car.driverId });
            const next = view.where({ distance: car.distance + 3, lateral: car.lateral, pit: null, id: car.driverId });
            const heading = Math.atan2(next.z - at.z, next.x - at.x);
            const [ahead, side] = [c.ahead ?? 0, c.side ?? 0];
            return Object.assign(rig.state, {
              x: at.x + Math.cos(heading) * ahead - Math.sin(heading) * side,
              y: at.y + 0.4,
              z: at.z + Math.sin(heading) * ahead + Math.cos(heading) * side,
              ...{ dist: c.dist, tilt: (c.tilt ?? 45) * rad, head: heading + (c.turn ?? 0) * rad },
            });
          };
        }
        // własna kamera patrzy na środek obrazu, a nie na środek miejsca wolnego od paneli
        if (c.dist !== undefined) view.free = { x: 0, y: 0, w: innerWidth, h: innerHeight };
        g.snapCamera = false;
        g.publish();
        // bez paneli zostaje sam obraz 3D, także bez podpowiedzi o dźwięku
        let style = document.querySelector('#proba-styl');
        if (!style)
          document.head.append((style = Object.assign(document.createElement('style'), { id: 'proba-styl' })));
        const hint = [...document.querySelectorAll('body *')].find(
          (e) => !e.children.length && /włączyć dźwięk/.test(e.textContent ?? ''),
        );
        hint?.setAttribute('data-proba', 'ukryj');
        style.textContent = c.hud
          ? '[data-proba=ukryj]{display:none!important}'
          : '#root *:not(canvas):not(:has(canvas)){visibility:hidden!important}';
        for (let i = 0; i < 3; i++) {
          if (c.sparing) (window as any).probaRysuje(i === 2); // eslint-disable-line
          g.update(0);
        }
      },
      { ...camera, sparing },
    );
    // dwie klatki przeglądarki: panele i obraz trafiają na ekran razem. Panel, który właśnie wjeżdża, staje na swoim miejscu,
    // bo inaczej to samo zdjęcie wychodzi za każdym razem trochę inne
    await this.browser.run(async () => {
      await new Promise<void>((r) => setTimeout(r, 60));
      for (const a of document.getAnimations()) if (a.effect?.getTiming().iterations === 1) a.finish();
      await new Promise<void>((r) => setTimeout(r, 60));
    });
  }

  /** Skrót stanu i zapis wyścigu z wnętrza gry. */
  async recording(): Promise<Recording> {
    return this.browser.run(() => JSON.parse(window.pitwall.diagnosticsText()).zapis as Recording);
  }
  async stats(): Promise<{ calls: number; triangles: number }> {
    return this.browser.run(() => window.pitwall.view.stats);
  }
  close(): Promise<void> {
    return this.browser.close();
  }
}
