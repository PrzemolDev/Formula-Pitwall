/** Wspólne części ekranów menu: rama ekranu, ikony, znaki opon, obrys toru, kierowca i bolid z góry. */
import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { Game } from '../../app/game.ts';
import type { ResultRow } from '../../app/history.ts';
import type { Person } from '../../app/people.ts';
import type { Route } from '../../app/route.ts';
import type { Flag } from '../../look/look.ts';
import { compoundName } from '../../sim/pit/names.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { getTrack } from '../../sim/track.ts';
import { outline } from '../map/geometry.ts';

// ---- rozmiar ----
type Layout = 'wide' | 'mid' | 'land' | 'port';
const sizeNow = (): string => `${innerWidth}x${innerHeight}`;
const onResize = (fn: () => void): (() => void) => {
  addEventListener('resize', fn);
  return () => removeEventListener('resize', fn);
};
/** Układ i wielkość pisma z prototypu: ekran 1920×1080, laptop 1366×768 oraz telefon poziomo i pionowo. */
function useLayout(scale: number): { layout: Layout; font: number } {
  useSyncExternalStore(onResize, sizeNow);
  const [w, h] = [innerWidth, innerHeight];
  const zoom = scale / 100;
  if (h > w) return { layout: 'port', font: 15 * zoom };
  if (h <= 520) return { layout: 'land', font: 15 * zoom };
  if (w >= 1500) return { layout: 'wide', font: Math.max(14, Math.min(w / 96, h / 54)) * zoom };
  return { layout: 'mid', font: Math.max(13, Math.min(w / 88.1, h / 49.5)) * zoom };
}

/** Rama ekranu. Zdjęcie leży pod przyciemnieniem z prototypu, a garaż zamiast zdjęcia pokazuje obraz 3D. */
export function Screen(p: {
  id?: 'start' | 'results' | 'pauza';
  name: Route | 'pauza';
  scale: number;
  picture?: string;
  live?: boolean;
  label?: string;
  children: ReactNode;
}) {
  const { layout, font } = useLayout(p.scale);
  const style: CSSProperties = { fontSize: `${font.toFixed(2)}px` };
  if (p.picture)
    style.backgroundImage = `linear-gradient(90deg, #0e0f11d9, #0e0f1173 60%, #0e0f1140), url("${p.picture}")`;
  const id = p.id ?? 'start';
  const className = `ekran X-${p.name} L-${layout}${p.live ? ' live' : ''}`;
  return id === 'start' ? (
    <main id={id} className={className} style={style}>
      {p.children}
    </main>
  ) : (
    <section id={id} className={className} style={style} role="dialog" aria-modal="true" aria-label={p.label}>
      {p.children}
    </section>
  );
}

export const Foot = ({ children }: { children: ReactNode }) => <footer className="nx">{children}</footer>;

// ---- ikony ----
const ICONS = {
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0zM12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2',
  rain: 'M7 13h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 4.5 4.3 4.3 0 0 0 7 13zM8 16l-1 5M12 16l-1 5M16 16l-1 5',
  shift:
    'M8 2v2M2 8h2M3.800 3.800l1.400 1.400M12.200 3.800l-1.400 1.400M5 10a3.500 3.500 0 0 1 6-3.500M9 17h9a3.500 3.500 0 0 0 .4-7 5 5 0 0 0-9.500 1A3.200 3.200 0 0 0 9 17zM11 19.500l-.8 3M16 19.500l-.8 3',
  night: 'M19 15A8 8 0 0 1 9 5a8 8 0 1 0 10 10z',
  dry: 'M8.2 3 4 21M15.8 3 20 21M12 4v3M12 10.5v3M12 17v3',
  map: 'M4 17c0-8 4-12 9-12 7 0 8 6 3 7-6 1-2 8-7 8-3 0-5-1-5-3z',
  tip: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
  flag: 'M5 22V3h13l-3 5 3 5H5',
  check: 'M4 12l6 6L20 6',
  link: 'M10 14a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l1-1',
} as const;
export const Ic = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

/** Opona: litera i kolor zawsze razem. */
export const Ty = ({ c, big }: { c: Compound; big?: boolean }) => (
  <span className={`ty ${c}${big ? ' big' : ''}`} title={`Opony: ${compoundName(c)}`}>
    {c}
  </span>
);

/** Obrys toru z danych, po których jadą auta. */
export function Outline({ track, big }: { track: string; big?: boolean }) {
  const { d, box } = shape(track);
  const size = Math.max(...box.split(' ').slice(2).map(Number));
  return (
    <svg className={`ol${big ? ' xl' : ''}`} viewBox={box} aria-hidden="true">
      <path d={d} strokeWidth={size * 0.05} className="o1" />
      <path d={d} strokeWidth={size * 0.022} className="o2" />
    </svg>
  );
}
const shapes = new Map<string, ReturnType<typeof outline>>();
function shape(track: string): ReturnType<typeof outline> {
  let found = shapes.get(track);
  if (!found) shapes.set(track, (found = outline(getTrack(track), 10)));
  return found;
}

// ---- kierowcy ----
export const FLAG_NAMES: Readonly<Record<Flag, string>> = {
  pl: 'Polska',
  cz: 'Czechy',
  ua: 'Ukraina',
  lt: 'Litwa',
  de: 'Niemcy',
  at: 'Austria',
  hu: 'Węgry',
  it: 'Włochy',
  fr: 'Francja',
  be: 'Belgia',
  nl: 'Holandia',
  ie: 'Irlandia',
};
/** Kraje torów: flagi kierowców i te, które mają tylko tory. */
export type Country = Flag | 'mc' | 'br';
const COUNTRY_NAMES: Readonly<Record<Country, string>> = { ...FLAG_NAMES, mc: 'Monako', br: 'Brazylia' };
/** Pasy flagi: pierwszy znak mówi, czy leżą poziomo (=), czy stoją pionowo (|). */
const STRIPES: Readonly<Record<Country, readonly [dir: '=' | '|', ...colors: string[]]>> = {
  pl: ['=', '#ffffff', '#dc143c'],
  cz: ['=', '#ffffff', '#d7141a'],
  ua: ['=', '#0057b7', '#ffd700'],
  lt: ['=', '#fdb913', '#006a44', '#c1272d'],
  de: ['=', '#1a1a1a', '#dd0000', '#ffce00'],
  at: ['=', '#c8102e', '#ffffff', '#c8102e'],
  hu: ['=', '#cd2a3e', '#ffffff', '#436f4d'],
  it: ['|', '#008c45', '#f4f5f0', '#cd212a'],
  fr: ['|', '#0055a4', '#ffffff', '#ef4135'],
  be: ['|', '#1a1a1a', '#fae042', '#ed2939'],
  nl: ['=', '#ae1c28', '#ffffff', '#21468b'],
  ie: ['|', '#169b62', '#ffffff', '#ff883e'],
  mc: ['=', '#ce1126', '#ffffff'],
  br: ['=', '#009739'],
};
export function FlagMark({ flag }: { flag: Country | null | undefined }) {
  if (!flag) return null;
  const [dir, ...colors] = STRIPES[flag];
  const part = 12 / colors.length;
  return (
    <svg className="fl" viewBox="0 0 18 12" role="img" aria-label={COUNTRY_NAMES[flag]}>
      {colors.map((c, i) =>
        dir === '=' ? (
          <rect key={i} y={i * part} width="18" height={part + 0.05} fill={c} />
        ) : (
          <rect key={i} x={i * part * 1.5} width={part * 1.5 + 0.05} height="12" fill={c} />
        ),
      )}
      {flag === 'cz' && <path d="M0 0l9 6-9 6z" fill="#11457e" />}
      {flag === 'br' && (
        <>
          <path d="M9 1.4L16.2 6 9 10.6 1.8 6z" fill="#fedd00" />
          <circle cx="9" cy="6" r="2.5" fill="#012169" />
        </>
      )}
    </svg>
  );
}

export const colorsOf = (c1: string, c2: string): CSSProperties => ({ '--a': c1, '--b': c2 }) as CSSProperties;
type Shown = Pick<ResultRow, 'name' | 'number' | 'c1' | 'c2'> & {
  readonly human?: boolean;
  readonly flag?: Flag | null;
};
export const shown = ({ name, number, look, flag }: Person, human: boolean): Shown => ({
  ...{ name, number, human, flag },
  c1: look.c1,
  c2: look.c2,
});
/** Numer w barwach bolidu i nazwa. SI przy autach, które prowadzi gra. */
export function Drv({ d }: { d: Shown }) {
  return (
    <span className="drv">
      <i style={colorsOf(d.c1, d.c2)}>{d.number}</i>
      <b>{d.name}</b>
      <FlagMark flag={d.flag} />
      {d.human === false && <sup title="Tym bolidem jedzie komputer">AI</sup>}
    </span>
  );
}

/** Obrazki sponsorów dochodzą chwilę po zmianie wyglądu, więc bolid rysuje się wtedy jeszcze raz. */
const PICTURES = 700;
/** Prawdziwy bolid z gry, widziany z góry. width: w em. */
export function CarTop({ game, id, person, width }: { game: Game; id: string; person: Person; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { look, number } = person;
  useEffect(() => {
    const draw = (): boolean => !!canvas.current && game.drawCar(id, canvas.current);
    const images = Object.values(look.sponsors).some((x) => x && 'image' in x);
    let timer = 0;
    const wait = (): void => {
      // zaraz po otwarciu strony grafika jeszcze się wczytuje
      if (!draw()) timer = window.setTimeout(wait, 200);
      else if (images) timer = window.setTimeout(draw, PICTURES);
    };
    wait();
    return () => clearTimeout(timer);
  }, [game, id, look, number]);
  return (
    <canvas
      ref={canvas}
      className="top"
      width={Math.round(width * 40)}
      height={Math.round(width * 16)}
      style={{ width: `${width}em` }}
      aria-hidden="true"
    />
  );
}
