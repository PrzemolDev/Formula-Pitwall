/**
 * Otoczenie toru złożone bez przeglądarki: te same klasy co w grze, tylko zamiast rysowania napisów jest puste płótno.
 * Dzięki temu kontrola i testy widzą prawdziwe położenia tablic, paneli i ekranów w ułamku sekundy.
 */
import { scenePath, type ScenePath } from '../../src/render/scene/path.ts';
import { problems, type Problem } from '../../src/render/trackside/check.ts';
import { Trackside } from '../../src/render/trackside/index.ts';
import { pitLane } from '../../src/sim/pit/lane.ts';
import { wallFace, type Track } from '../../src/sim/track.ts';

/** Płótno, które przyjmuje każde polecenie rysowania i nic nie robi. */
function blankCanvas(): object {
  const pen: object = new Proxy(
    {},
    {
      get: (_, name) =>
        name === 'measureText'
          ? () => ({ width: 10 })
          : name === 'getImageData' || name === 'createImageData'
            ? (_x: number, _y: number, w = 1, h = 1) => ({
                data: new Uint8ClampedArray(w * h * 4),
                width: w,
                height: h,
              })
            : (): object => pen,
      set: () => true,
    },
  );
  return { width: 1, height: 1, style: {}, getContext: () => pen };
}

/** Udaje stronę: puste płótna i obrazy, które od razu są wczytane. */
export function blankPage(): void {
  const page = globalThis as { document?: unknown; Image?: unknown };
  page.document ??= { createElement: blankCanvas };
  page.Image ??= class {
    decode = (): Promise<void> => Promise.resolve();
  };
}

export interface Built {
  readonly path: ScenePath;
  readonly trackside: Trackside;
  readonly notes: readonly Problem[];
}

/** shape: zmiany nitki przed zbudowaniem, na przykład wysokości toru, którego nie ma w danych gry. */
export function buildTrackside(track: Track, shape?: (path: ScenePath) => void): Built {
  blankPage();
  const path = scenePath(track);
  // bandy z danych symulacji: powstały z narysowanego świata, więc stoją tam, gdzie widać je w grze
  const walls = ([-1, 1] as const).map((side) =>
    Float32Array.from({ length: path.N }, (_, i) => wallFace(track, i * path.ds, side)),
  );
  path.BD = [walls[0]!, walls[1]!];
  shape?.(path);
  const trackside = new Trackside(path, track, pitLane(track));
  trackside.setDrs(track.drs);
  return { path, trackside, notes: problems(track, path, trackside.list, trackside.spots) };
}
