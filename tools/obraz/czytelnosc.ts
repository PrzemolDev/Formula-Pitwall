/**
 * Z ilu metrów da się odczytać znaki ze zwykłej kamery wyścigowej.
 *
 *   node --experimental-strip-types tools/obraz/czytelnosc.ts <gra.html> <tor> <folder> [warunki] [od-do …]
 *
 * Gra jedzie klatka po klatce (60 na sekundę) na drugim okrążeniu, a narzędzie zapisuje dla każdego znaku, kiedy cały
 * mieści się na ekranie i nie zasłania go panel, jak wysokie są cyfry i ile zjada smuga ruchu. Podane odcinki (m od
 * mety) dostają też serię klatek, żeby odległość dało się potwierdzić okiem. Warunki: dzien-sucho, noc-ulewa.
 * Przy pierwszym pełnym widoku i w połowie dojazdu promienie z kamery sprawdzają, jaką część znaku coś zasłania.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETUP } from '../../src/sim/setup.ts';
import { Browser } from '../dev/browser.ts';
import { GameWindow } from '../dev/picture.ts';

declare const window: any; // eslint-disable-line

/** Starsze tablice nie mówiły, jaką część ich wysokości zajmuje cyfra: było to około 0,66. Kreska to 0,22 cyfry. */
const GLYPH = 0.66;
const STROKE = 0.22;
/** Najniższa cyfra (px) i największa smuga w grubościach kreski, przy których napis czyta się bez powiększania. */
const LEAST = 13;
const SMEAR = 1.6;

const [html, track, out, conditions = 'dzien-sucho', ...ranges] = process.argv.slice(2) as string[];
const [time, weather] = conditions.split('-');
const setup = { timeOfDay: time === 'noc' ? 'night' : 'day', weather: weather === 'ulewa' ? 'rain' : 'dry' };
const [width, height] = [1920, 1080];
mkdirSync(out!, { recursive: true });

interface Seen {
  readonly key: string;
  readonly ahead: number;
  readonly speed: number;
  /** Wysokość cyfr na ekranie (px). */
  readonly high: number;
  readonly smear: number;
  readonly whole: boolean;
  /** Zasłonięta część znaku i to, co go zasłania; tylko w dwóch sprawdzanych chwilach. */
  readonly hidden: readonly [number, string] | null;
}

const browser = await Browser.open({ width, height, timeout: 300 });
const w = Object.assign(Object.create(GameWindow.prototype) as GameWindow, { browser, width, height });
try {
  await browser.before(`(() => {
    localStorage.setItem('pitwall-jakosc', 'high');
    let n = 1; Math.random = () => (n = (n * 16807) % 2147483647) / 2147483647;
    window.requestAnimationFrame = () => 1;
  })()`);
  await browser.goto(html!);
  await browser.until('ekran startowy', () => !!document.querySelector('#start') && !!window.pitwall?.view, 90);
  await w.start({ ...DEFAULT_SETUP, track, laps: 4, ...setup } as never, 5);
  const drawing = (on: boolean): Promise<void> =>
    browser.run((on: boolean) => {
      const gl = window.pitwall.view.renderer.getContext();
      for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])
        if (on) delete gl[n];
        else gl[n] = () => undefined;
    }, on);
  await drawing(false);
  await browser.run(() => {
    const g = window.pitwall;
    const { view } = g;
    g.view = null;
    const { race } = g.session;
    while (race.car(g.me).distance < race.track.length * 0.985) g.update(0.1);
    g.view = view;
    g.follow = g.me;
    g.snapCamera = true;
    // panele na bokach ekranu są te same przez cały przejazd, więc wystarczy raz spisać, gdzie leżą
    window.__cover = [...document.querySelectorAll('[data-edge]')]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    /** Jaka część z 15 punktów znaku jest za czymś innym: [udział, nazwa grupy]. */
    window.__hidden = (face: number[][]): [number, string] => {
      const { view } = window.pitwall;
      const eye = view.camera.position.toArray() as number[];
      const mix = (a: number[], b: number[], t: number): number[] => a.map((v, i) => v + (b[i]! - v) * t);
      const points = [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((u) =>
        [0.25, 0.5, 0.8].map((v) => mix(mix(face[0]!, face[1]!, u), mix(face[3]!, face[2]!, u), v)),
      );
      const rays = points.map((p) => p.map((v, i) => v - eye[i]!));
      const hit: string[] = points.map(() => '');
      const scan = (root: any, name: string): void =>
        // eslint-disable-line
        root.traverse((m: any) => {
          // eslint-disable-line
          if (!m.isMesh || !m.visible || m.isInstancedMesh || !m.geometry.index || m.material.transparent) return;
          // takie ściany program toru odsłania przed pasem jezdni, więc samo przecięcie jeszcze nic nie znaczy
          const key = String(m.material.customProgramCacheKey?.() ?? '');
          const what = key.includes('reveal()') || key.endsWith('true') ? 'odsłaniany budynek, do obejrzenia' : name;
          const p = m.geometry.attributes.position.array as Float32Array;
          const index = m.geometry.index.array as Uint32Array;
          for (let k = 0; k < index.length; k += 3) {
            const [a, b, c] = [index[k]! * 3, index[k + 1]! * 3, index[k + 2]! * 3];
            if (Math.abs(p[a]! - points[7]![0]!) > 90 || Math.abs(p[a + 2]! - points[7]![2]!) > 90) continue;
            const [e1x, e1y, e1z] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
            const [e2x, e2y, e2z] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
            const [tx, ty, tz] = [eye[0]! - p[a]!, eye[1]! - p[a + 1]!, eye[2]! - p[a + 2]!];
            const [qx, qy, qz] = [ty * e1z - tz * e1y, tz * e1x - tx * e1z, tx * e1y - ty * e1x];
            rays.forEach((ray, i) => {
              if (hit[i] && !hit[i]!.startsWith('odsł')) return;
              const [dx, dy, dz] = ray as [number, number, number];
              const [hx, hy, hz] = [dy * e2z - dz * e2y, dz * e2x - dx * e2z, dx * e2y - dy * e2x];
              const det = e1x * hx + e1y * hy + e1z * hz;
              if (Math.abs(det) < 1e-9) return;
              const u = (tx * hx + ty * hy + tz * hz) / det;
              if (u < 0 || u > 1) return;
              const v = (dx * qx + dy * qy + dz * qz) / det;
              if (v < 0 || u + v > 1) return;
              const t = (e2x * qx + e2y * qy + e2z * qz) / det;
              // promień ma długość drogi od kamery do znaku, więc sam znak leży dokładnie w 1
              if (t > 0.05 && t < 0.997) hit[i] = what;
            });
          }
        });
      scan(view.trackside.group, 'obiekt przy torze');
      scan(view.world.G, 'otoczenie');
      const all = hit.filter(Boolean);
      return [all.length / hit.length, all.find((h) => !h.startsWith('odsł')) ?? all[0] ?? ''];
    };
  });
  /** Kolejne klatki naraz: gra liczy je szybciej, niż trwa samo pytanie do przeglądarki. */
  const look = (steps: number): Promise<{ seen: Array<Seen & { glyph?: number }>; s: number; done: boolean }> =>
    browser.run((steps: number) => {
      const g = window.pitwall;
      const { view } = g;
      const { race } = g.session;
      const { length } = race.track;
      const seen: Record<string, unknown>[] = [];
      const car = race.car(g.me);
      for (let step = 0; step < steps; step++) {
        g.update(1 / 60);
        const s = car.distance % length;
        const cam = view.camera;
        const m = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).elements;
        const [W, H] = [view.size.w, view.size.h];
        const at = ([x, y, z]: number[]): [number, number] => {
          const q = [0, 1, 3].map((i) => m[i] * x! + m[i + 4] * y! + m[i + 8] * z! + m[i + 12]);
          return [((q[0]! / q[2]!) * 0.5 + 0.5) * W, (0.5 - (q[1]! / q[2]!) * 0.5) * H];
        };
        const sharp = view.trackside.sharpSigns === true;
        const { tx, tz } = view.path.at(s);
        for (const spot of view.trackside.spots) {
          const ahead = (((spot.s - s) % length) + length) % length;
          if (ahead > 90) continue;
          const p = spot.face.map(at);
          const whole = p.every(
            ([x, y]: number[]) =>
              x! > 0 &&
              x! < W &&
              y! > 0 &&
              y! < H &&
              !window.__cover.some((r: DOMRect) => x! > r.left && x! < r.right && y! > r.top && y! < r.bottom),
          );
          const high =
            (Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1]) + Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1])) / 2;
          const id = `${spot.id}@${Math.round(spot.s)}`;
          const known = (window.__first ??= {})[id];
          let hidden: [number, string] | null = null;
          if (whole && (!known || (known[1] && ahead < known[0] / 2))) {
            hidden = window.__hidden?.(spot.face) ?? null;
            window.__first[id] = [ahead, !known];
          }
          // smuga liczy się na wysokości jezdni, tak jak w samym rozmyciu
          const c = spot.face[0];
          const half = view.streak / 2;
          const [a, b] = [
            at([c[0] - tx * half, c[1], c[2] - tz * half]),
            at([c[0] + tx * half, c[1], c[2] + tz * half]),
          ];
          const smear = sharp || view.streak < 0.03 ? 0 : Math.min(0.07 * H, Math.hypot(b[0] - a[0], b[1] - a[1]));
          seen.push({
            key: `${spot.id}@${Math.round(spot.s)}${spot.side > 0 ? 'P' : 'L'}`,
            ahead,
            speed: car.speed,
            high,
            smear,
            whole,
            glyph: spot.glyph,
            hidden,
          });
        }
      }
      return { seen, s: car.distance % length, done: car.distance > length * 2.0 };
    }, steps) as never;
  const rows = new Map<string, Seen[]>();
  const wanted = ranges.map((r) => r.split('-').map(Number) as [number, number]);
  let last = 0;
  let shot = -Infinity;
  for (;;) {
    // na odcinku z serią zdjęć trzeba zatrzymać się po każdej klatce
    const near = wanted.some(([a, b]) => last + 40 >= a && last <= b);
    const { seen, s, done } = await look(near ? 1 : 20);
    for (const { glyph, ...sign } of seen) {
      const one = { ...sign, high: sign.high * (glyph ?? GLYPH) };
      rows.set(one.key, [...(rows.get(one.key) ?? []), one]);
    }
    if (wanted.some(([a, b]) => s >= a && s <= b) && Math.abs(s - shot) >= 5) {
      shot = s;
      await drawing(true);
      const url = await browser.run(() => {
        const g = window.pitwall;
        for (const { model } of g.view.cars.values()) model.restore?.();
        g.draw(0);
        return g.view.renderer.domElement.toDataURL('image/jpeg', 0.92) as string;
      });
      await drawing(false);
      writeFileSync(
        join(out!, `${track}-${conditions}-${String(Math.round(s)).padStart(4, '0')}.jpg`),
        Buffer.from(url.split(',')[1]!, 'base64'),
      );
    }
    last = s;
    if (done) break;
  }
  const result = [...rows].map(([key, all]) => {
    const seen = all.filter((r) => r.whole);
    const readable = seen.filter((r) => r.high >= LEAST && r.smear <= SMEAR * STROKE * r.high);
    const first = (list: readonly Seen[]): number | null => (list[0] ? +list[0].ahead.toFixed(1) : null);
    return {
      znak: key,
      widocznyOd: first(seen),
      czytelnyOd: first(readable),
      klatekCzytelnych: readable.length,
      kmh: Math.round((seen[0]?.speed ?? all[0]!.speed) * 3.6),
      cyfraPx: +(seen[0]?.high ?? 0).toFixed(1),
      smugaPx: +(seen[0]?.smear ?? 0).toFixed(1),
      zasloniete: all.flatMap(({ hidden: h }) => (h ? [`${Math.round(h[0] * 100)}%${h[1] && ` (${h[1]})`}`] : [])),
    };
  });
  writeFileSync(join(out!, `czytelnosc-${track}-${conditions}.json`), JSON.stringify(result, null, 1));
  console.log(
    `${track} ${conditions}: znak | widoczny od (m) | czytelny od (m) | klatek | km/h | cyfra px | smuga px | zasłonięte`,
  );
  for (const r of result)
    console.log(
      [
        r.znak,
        r.widocznyOd ?? '-',
        r.czytelnyOd ?? '-',
        r.klatekCzytelnych,
        r.kmh,
        r.cyfraPx,
        r.smugaPx,
        r.zasloniete,
      ].join(' | '),
    );
  if (browser.errors.length) console.log('BŁĘDY', browser.errors);
} finally {
  await browser.close();
}
