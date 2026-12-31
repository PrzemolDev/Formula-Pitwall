import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import type { Game } from '../app/game.ts';
import { loadSafetyCar } from '../render/safety-car/safety-car.ts';
import { loadCar, loadCloseUp } from '../render/scene/car.ts';
import { GraphicsUnavailable } from '../render/view.ts';
import { BugReport } from './BugReport.tsx';
import { Diagnostics } from './Diagnostics.tsx';
import { Intro, Podium } from './broadcast/Ceremony.tsx';
import { Replay } from './broadcast/Replay.tsx';
import { Hud } from './Hud.tsx';
import { Lost } from './Lost.tsx';
import { Results } from './menu/Finish.tsx';
import { MenuScreen } from './menu/MenuScreen.tsx';
import { Pause } from './menu/Pause.tsx';

/** Tyle pikseli zajmują pod górnym paskiem komunikat i napis radia na niskim ekranie. */
const MESSAGES = 92;
/** Tyle zajmuje tam numer auta pod samym dołem toru. */
const NUMBER = 16;

type Status = 'loading' | 'ready' | 'no-graphics' | 'error';

export function App({ game }: { game: Game }) {
  const s = useSyncExternalStore(game.subscribe, game.getSnapshot);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>('loading');

  /** Mówi kamerze, która część ekranu nie jest zasłonięta panelami. */
  const measure = useCallback(() => {
    const root = stage.current;
    if (!root) return;
    const W = root.clientWidth;
    const H = root.clientHeight;
    const boxes = (edge: string): DOMRect[] =>
      [...root.querySelectorAll(`[data-edge="${edge}"]`)]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0);
    const portrait = H > W;
    const list = root.querySelector('#powtorka .chwile')?.getBoundingClientRect();
    const form = root.querySelector('.gf')?.getBoundingClientRect();
    if (form) {
      // garaż: bolid stoi obok formularza, a na telefonie w pionie nad nim
      const free = portrait
        ? { x: 0, y: 0, w: W, h: Math.max(120, form.top) }
        : { x: W * 0.03, y: 0, w: Math.max(120, form.left - W * 0.05), h: H * 0.92 };
      return game.setFree(free);
    }
    const left = portrait ? 0 : Math.max(0, ...boxes('left').map((r) => r.right));
    // telefon poziomo: w widoku całego toru auto pod samą górą ekranu chowałoby się za komunikatem i napisem radia
    const messages = !portrait && H <= 520 && root.classList.contains('shot-full') ? MESSAGES : 0;
    const top = Math.max(0, ...boxes('top').map((r) => r.bottom)) + messages;
    // na niskim ekranie pasek boksów leży na obrazie: podnoszenie dla niego kamery zabrałoby za dużo toru
    const low = H <= 520 ? '#cmds' : '[data-edge="bottom"]';
    const floor = [...root.querySelectorAll(low)].map((e) => e.getBoundingClientRect().top);
    // w pionie pasek boksów podnosi licznik, więc kamera ustępuje o połowę jego wysokości
    const board = portrait && root.querySelector('#pit') ? root.querySelector('#board') : null;
    if (board) floor.push((board.getBoundingClientRect().top + Math.min(...floor)) / 2);
    const bottom = Math.min(H, ...floor) - (messages && NUMBER);
    game.setFree({
      x: left,
      y: top,
      w: Math.max(120, (list?.width ? list.left : W) - left),
      h: Math.max(120, bottom - top),
    });
  }, [game]);

  useEffect(() => game.followAddress(), [game]);
  useEffect(() => {
    let alive = true;
    let observer: ResizeObserver | undefined;
    const begin = async (): Promise<void> => {
      // napisy na bolidach są rysowane krojem Archivo, więc najpierw krój, potem scena
      const model = Promise.all([loadCar(), loadSafetyCar()]);
      // błąd wczytania pokaże się niżej, po krojach
      model.catch(() => undefined);
      await Promise.race([
        Promise.all([
          document.fonts.load('900 40px "Archivo Variable"', 'ąA7'),
          document.fonts.load('400 16px "Archivo Variable"', 'ąA7'),
        ]),
        new Promise((r) => setTimeout(r, 2500)),
      ]).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 30));
      try {
        const [car, safetyCar] = await model;
        if (!alive) return;
        game.attach(canvas.current!, tags.current!, car, safetyCar);
        // gra już działa, a wersja na zbliżenia doczytuje się w tle; bez niej zostaje wyścigowa
        void loadCloseUp(car).catch((e: unknown) => console.warn('Brak dokładnego bolidu', e));
      } catch (e) {
        console.error(e);
        setStatus(e instanceof GraphicsUnavailable ? 'no-graphics' : 'error');
        return;
      }
      if (!alive) return;
      observer = new ResizeObserver(() => {
        const root = stage.current;
        if (!root) return;
        game.resize(root.clientWidth, root.clientHeight, { x: 0, y: 0, w: root.clientWidth, h: root.clientHeight });
        measure();
      });
      observer.observe(stage.current!);
      setStatus('ready');
    };
    void begin();
    return () => {
      alive = false;
      observer?.disconnect();
      game.detach();
    };
  }, [game, measure]);

  useLayoutEffect(measure, [
    measure,
    status,
    s.building,
    s.screen,
    s.showroom,
    s.route,
    s.prefs.scale,
    s.prefs.advanced,
    s.hud,
    s.shot,
    s.results,
    !!s.replay?.ready,
    s.intro === null,
    s.lights > 0,
    !!s.pit,
  ]);

  // podpowiedź o dźwięku ustępuje wszystkiemu, co dotyczy wyścigu
  const busy =
    s.message ||
    s.notice ||
    s.card ||
    s.giveBack ||
    s.yellowHere ||
    s.control ||
    s.net?.status === 'lost' ||
    s.net?.status === 'refused';
  const race = s.screen === 'race' || s.replay !== null;
  const hint =
    race && s.sound.waiting && !s.results && !s.replay && !s.intro && !s.held && !s.podium && !s.panel && !busy;
  if (status === 'no-graphics' || status === 'error' || s.broken)
    return <Problem noGraphics={status === 'no-graphics'} />;
  return (
    <div
      id="stage"
      ref={stage}
      className={`${race ? 'race' : 'start'} shot-${s.shot}${s.showroom ? ' showroom' : ''}${s.prefs.calm ? ' calm' : ''}${s.held ? ' waiting' : ''}`}
      style={{ '--hud': s.prefs.scale / 100 } as CSSProperties}
    >
      <canvas ref={canvas} aria-label="Widok wyścigu z helikoptera" />
      <div id="tags" ref={tags} hidden={!s.hud || !race || s.building !== null} aria-hidden="true" />
      {!race ? (
        <MenuScreen game={game} s={s} />
      ) : status === 'loading' || s.building ? (
        <div id="loading" role="status">
          <b>Formula Pitwall</b>
          <span>Buduję tor {s.building ?? s.track.name}</span>
          <i>
            <u />
          </i>
        </div>
      ) : s.replay ? (
        <Replay game={game} s={s} r={s.replay} />
      ) : s.podium ? (
        <Podium game={game} s={s} />
      ) : s.intro && !s.intro.live ? (
        <Intro game={game} s={s} />
      ) : s.results ? (
        <Results game={game} s={s} />
      ) : (
        <>
          <Hud game={game} s={s} />
          {s.intro && <Intro game={game} s={s} />}
          {s.held && (
            <p id="czekamy" role="status">
              Start, gdy wszyscy będą gotowi
            </p>
          )}
          {s.panel && <Pause game={game} s={s} />}
        </>
      )}
      {!race && s.building && (
        <p id="building" role="status">
          Buduję tor {s.building}
        </p>
      )}
      {race && s.net && <Lost game={game} net={s.net} />}
      {hint && <p id="soundhint">Kliknij albo naciśnij klawisz, aby włączyć dźwięk</p>}
      {s.diagnostics && <Diagnostics game={game} s={s} />}
      {s.reporting && <BugReport game={game} net={s.net !== null} />}
    </div>
  );
}

function Problem({ noGraphics }: { noGraphics: boolean }) {
  return (
    <main id="problem">
      <h1>{noGraphics ? 'Przeglądarka nie udostępnia grafiki 3D' : 'Nie udało się uruchomić gry'}</h1>
      <p>
        {noGraphics
          ? 'Gra rysuje wyścig przez WebGL 2, a ta przeglądarka go nie włączyła.'
          : 'Odśwież stronę. Jeśli to nie pomoże, sprawdź poniższe punkty.'}
      </p>
      <ul>
        <li>Użyj aktualnej wersji Chrome, Edge albo Firefoksa.</li>
        <li>W ustawieniach przeglądarki włącz akcelerację sprzętową i uruchom ją ponownie.</li>
        <li>Zaktualizuj sterownik karty graficznej.</li>
      </ul>
      <button className="primary" onClick={() => location.reload()}>
        Spróbuj ponownie
      </button>
    </main>
  );
}
