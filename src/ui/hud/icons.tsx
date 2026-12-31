/** Znaki HUD-u: małe ikony, znaki poleceń, emblematy drużyn, opony i znak gry. Wszystko narysowane dla tej gry. */
import type { CSSProperties, ReactNode } from 'react';
import { compoundName } from '../../sim/pit/names.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { TYRES } from '../../render/scene/tyre.ts';

const PATHS = {
  save: 'M5 19c0-8 5-13 14-14 0 9-5 14-12 14M5 21c1-5 4-9 8-11',
  normal: 'M5 9h14M5 15h14',
  attack: 'M5 6l6 6-6 6M13 6l6 6-6 6',
  defend: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  tyre: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z',
  radio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1zM17 20c0 1-2 1.500-4 1.500',
  camera: 'M4 7h11v10H4zM15 11l5-3v8l-5-3',
  check: 'M5 12.500l4.500 4.500L19 7',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  back: 'M9 6l-5 5 5 5M4 11h10a6 6 0 0 1 6 6v2',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  pause: 'M8 5v14M16 5v14',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  again: 'M5 12a7 7 0 1 0 2-5M5 4v4h4',
  swap: 'M7 4v14M4 15l3 3 3-3M17 20V6M14 9l3-3 3 3',
  close: 'M6 6l12 12M18 6L6 18',
  map: 'M6 19c-3-1-3-5-1-7l5-6c1-2 4-2 5 0s4 1 5 3-1 4-3 4-3 2-3 4-4 3-8 2z',
  car: 'M12 3v18M8 4h8M9 9h6v7H9zM8 20h8M5 6v3M19 6v3M5 14v4M19 14v4',
  wrench: 'M14 6a4 4 0 0 1 5 5l-9 9-4-4 9-9M6 16l2 2',
  rain: 'M7 14a4 4 0 0 1 0-8 5 5 0 0 1 9.500 1A3.500 3.500 0 0 1 17 14zM8 17l-1 3M12.500 17l-1 3M17 17l-1 3',
  flag: 'M6 21V4M6 5h12l-3 4 3 4H6',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  sound: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11',
  muted: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5',
  warn: 'M12 4l9 16H3zM12 10v5M12 17.500v.5',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ n, s = 20 }: { n: IconName; s?: number }) => (
  <svg className="hi" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[n]} />
  </svg>
);

/** Zegar tempa: trzy odcinki i wskazówka. */
function dial(on: 0 | 1 | 2): ReactNode {
  const spot = (deg: number, r: number): string => {
    const a = (deg * Math.PI) / 180;
    return `${(16 + r * Math.cos(a)).toFixed(2)} ${(20 + r * Math.sin(a)).toFixed(2)}`;
  };
  const parts = [
    [180, 230],
    [242, 298],
    [310, 360],
  ] as const;
  const to = [205, 270, 335][on]!;
  return (
    <>
      {parts.map(([from, end], i) => (
        <path
          key={from}
          d={`M${spot(from, 12)}A12 12 0 0 1 ${spot(end, 12)}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          opacity={i <= on ? 1 : 0.3}
        />
      ))}
      <path d={`M${spot(to + 90, 2.6)}L${spot(to, 9.5)}L${spot(to - 90, 2.6)}Z`} />
      <circle cx="16" cy="20" r="3.4" />
    </>
  );
}
const SIGNS = {
  save: dial(0),
  normal: dial(1),
  attack: dial(2),
  defend: (
    <>
      <path d="M16 2l12 4.500v8.500c0 8-5 12.500-12 15.500C9 27.500 4 23 4 15V6.500z" opacity=".34" />
      <path d="M16 2l12 4.500v8.500c0 8-5 12.500-12 15.500zM8 12l8-3v5l-8 3z" />
    </>
  ),
  boost: (
    <>
      <path d="M3 11h8v3H3zM1 17h8v3H1zM4 23h6v3H4z" opacity=".5" />
      <path d="M21 2L9 18h7l-3 12 15-18h-8z" />
    </>
  ),
  drs: (
    <>
      <path d="M3 5h4v23H3zM25 5h4v23h-4z" opacity=".42" />
      <path d="M7 21c6-2 12-2 18 1v5c-6-3-12-3-18-1zM7 6l18 5v4L7 10z" />
    </>
  ),
  pit: (
    <>
      <path
        d="M16 2a14 14 0 1 0 0 28 14 14 0 0 0 0-28zm0 6.500a7.500 7.500 0 1 1 0 15 7.500 7.500 0 0 1 0-15z"
        fillRule="evenodd"
      />
      <path
        d="M16 10.500l1.700 3.300 3.800.4-2.600 2.700.6 3.800-3.500-1.700-3.500 1.700.6-3.800-2.600-2.700 3.800-.4z"
        opacity=".85"
      />
    </>
  ),
  lock: (
    <>
      <path d="M10 14V10a6 6 0 0 1 12 0v4" fill="none" stroke="currentColor" strokeWidth="3.400" />
      <rect x="6" y="14" width="20" height="14" rx="2" />
    </>
  ),
} as const;
export type SignName = keyof typeof SIGNS;
/** Znak polecenia w dwóch tonach. */
export const Sign = ({ n }: { n: SignName }) => (
  <svg className="sg" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
    {SIGNS[n]}
  </svg>
);

/** Znaki drużyn w kolejności z tabeli TEAMS (src/render/teams.ts). */
const GLYPHS: readonly ReactNode[] = [
  // Kometa GP
  <>
    <path d="M17 11.500L2 27l9.500-4.500z" opacity=".55" />
    <path d="M14.500 9L4 17.500l7.500-1.500zM20.500 17L13 28.500l1.200-7.600z" opacity=".8" />
    <path d="M21.500 3l2.100 4.600 5 .5-3.700 3.500 1 5-4.400-2.500-4.400 2.500 1-5-3.700-3.500 5-.5z" />
  </>,
  // Cytrus Racing: plaster owocu
  <>
    <path d="M4 12a13 13 0 0 0 24 0z" transform="rotate(-24 16 16)" opacity=".45" />
    <path
      d="M7 12h7.500l-4.200 7.200A10 10 0 0 1 7 12zM17.500 12H25a10 10 0 0 1-3.300 7.200zM16 13.200l4 7.300a10 10 0 0 1-8 0z"
      transform="rotate(-24 16 16)"
    />
  </>,
  // Nordvik
  <>
    <path d="M4 28V4l6 5v19z" />
    <path d="M4 4h6l18 24h-6z" opacity=".55" />
    <path d="M22 4h6v24l-6-7z" />
  </>,
  // Halcyon
  <>
    <path d="M2 8c9 0 13 3 14 9-6 1-11-2-14-9z" opacity=".55" />
    <path d="M31 3C21 4 16 9 16 17c0 5-3 9-9 11 14 2 22-7 24-25z" />
  </>,
  // Orbita
  <>
    <circle cx="16" cy="16" r="6" />
    <path d="M6 22C-1 13 10 3 22 5c9 2 4 13-4 18 5-6 7-13 1-14.500C11 7 4 14 6 22z" opacity=".6" />
    <circle cx="26" cy="24" r="2.600" />
  </>,
  // Taiga Racing
  <>
    <path d="M16 2v26h-3v-4H4l6-8H6l6-7H9z" />
    <path d="M16 2v26h3v-4h9l-6-8h4l-6-7h3z" opacity=".55" />
  </>,
  // Mistral GP
  <>
    <path d="M2 8c7-5 10 4 17 0 4-2 7-2 11 0-5 0-8 1-11 3C12 15 8 8 2 12z" />
    <path d="M2 16c7-5 10 4 17 0 4-2 7-2 11 0-5 0-8 1-11 3-7 4-11-3-17 1z" opacity=".75" />
    <path d="M2 24c7-5 10 4 17 0 4-2 7-2 11 0-5 0-8 1-11 3-7 4-11-3-17 1z" opacity=".5" />
  </>,
  // Obsidian
  <>
    <path d="M16 2l11 7-11 6z" opacity=".5" />
    <path d="M16 2L5 9l11 6zM5 9v14l11-8z" />
    <path d="M5 23l11 7V15zM27 9v14l-11-8z" opacity=".7" />
    <path d="M16 30l11-7-11-8z" opacity=".35" />
  </>,
  // Dune Autosport: dwie wydmy pod słońcem
  <>
    <circle cx="22" cy="8" r="4" />
    <path d="M2 24c6-10 11-10 15 0z" />
    <path d="M11 17c7-5 13-2 19 7H17z" opacity=".55" />
  </>,
  // Boreas
  <>
    <path d="M14 2h4v28h-4z" />
    <path d="M2.900 10.700l2-3.400 24.200 14-2 3.400z" />
    <path d="M27.100 7.300l2 3.400-24.200 14-2-3.400z" opacity=".6" />
  </>,
  // Rapid Nova: gwiazda z pędem
  <>
    <path d="M20 4l2.300 8.700L31 15l-8.700 2.300L20 26l-2.300-8.700L9 15l8.700-2.300z" />
    <path d="M1 10h9l-2 3H1zM3 17h6l2 3H3zM1 24h11l1 2.500H1z" opacity=".55" />
  </>,
];

/** Jasny czy ciemny znak na barwie drużyny: ten, który mocniej się od niej odcina. */
export function inkOn(color: string): string {
  const n = parseInt(color.slice(1), 16);
  return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255) > 125 ? '#14171b' : '#ffffff';
}
export interface Livery {
  /** Numer drużyny w tabeli barw: od niego zależy znak. Kolor wybiera gracz. */
  readonly team: number;
  readonly color: string;
  readonly name: string;
}
export const Emblem = ({ of: { team, color, name }, small }: { of: Livery; small?: boolean }) => (
  <span
    className={small ? 'emb xs' : 'emb'}
    style={{ '--tc': color, color: inkOn(color) } as CSSProperties}
    title={name}
  >
    <svg viewBox="0 0 32 32" role="img" aria-label={name} fill="currentColor">
      {GLYPHS[team % GLYPHS.length]}
    </svg>
  </span>
);

/** Opona: litera i pierścień w kolorze mieszanki. */
export const TyreIcon = ({ t, big }: { t: Compound; big?: boolean }) => (
  <span
    className={big ? 'ty big' : 'ty'}
    style={{ '--ty': TYRES[t].color } as CSSProperties}
    title={`Opony: ${compoundName(t)}`}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.500" fill="#0e0f11" />
      <path d="M5.500 5.500a9.200 9.200 0 0 1 13 0M5.500 18.500a9.200 9.200 0 0 0 13 0" />
    </svg>
    <b>{t}</b>
  </span>
);
/** Kara do odbycia w alei: wykrzyknik w miejscu opony. */
export const PassIcon = () => (
  <span className="ty big pass" title="Kara do odbycia w alei">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.500" fill="#0e0f11" />
      <circle cx="12" cy="12" r="9.200" />
    </svg>
    <b>!</b>
  </span>
);

/** Znak gry: litera P, w której pionowa kreska to prosta startowa, a brzuszek to aleja serwisowa. */
export const Brand = () => (
  <>
    <svg className="mark" viewBox="0 0 40 48" aria-hidden="true">
      <path d="M8 2v44" stroke="#fff" strokeWidth="9" />
      <path d="M8 6h13c8 0 14 4.500 14 11.500S29 29 21 29H8" stroke="var(--acc)" strokeWidth="5" fill="none" />
      <path d="M3.500 37h4.500v4.500h4.500V46H8v-4.500H3.500z" fill="#14171b" />
    </svg>
    <h1 aria-label="Formula Pitwall">
      <svg viewBox="0 0 220 47" aria-hidden="true">
        <text x="0" y="19" textLength="219" className="l1">
          FORMULA
        </text>
        <text x="0" y="45" textLength="219" className="l2">
          PITWALL
        </text>
      </svg>
    </h1>
  </>
);
