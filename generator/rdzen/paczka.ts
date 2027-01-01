/** Paczka toru dla gry: ten sam tor, który pokazuje edytor, zapisany w jednym pliku. */
import type { TrackPack } from '../../src/own-track/pack.ts';
import type { Sight } from '../../src/render/scene/path.ts';
import { WERSJA_GENERATORA, type Wariant } from './format.ts';
import { mod } from './pomoc.ts';
import { budujSwiat, scianyDomow } from './swiat.ts';
import type { GotowyTor, Podklad } from './tor.ts';
import { naTorze } from './weekend.ts';

export const WERSJA_PACZKI = 2;
export function zrobPaczke(
  g: GotowyTor,
  w: Wariant,
  p: Podklad,
  modele: Readonly<Record<string, string>> = {},
): TrackPack {
  const swiat = budujSwiat(g, w, p);
  const m = p.u.metry;
  const L = g.track.length;
  return {
    ...{
      format: 'formula-pitwall/paczka-toru',
      wersja: WERSJA_PACZKI,
      generator: WERSJA_GENERATORA,
      id: g.id,
      nazwa: g.nazwa,
    },
    ...{ source: g.source, info: g.info, pit: g.pit, wysokosci: g.wysokosci, poziom: g.poziom },
    scena: {
      ...{
        city: true,
        open: true,
        film: !!g.pit,
        measured: true,
        pitIn: Math.round(g.aleja?.wjazd ?? L),
        pitOut: Math.round(g.aleja?.wyjazd ?? 0),
      },
      pitSide: g.pit?.side ?? 1,
      sights: widoki(g, w, p, modele),
      // odcinki, na których słychać publiczność
      stands: w.otoczenie.trybuny.map((t) => {
        const s = naTorze(g.track, m(t.gdzie))[0];
        return [
          Math.round(mod(s - t.dlugosc / 2, L)),
          Math.round(mod(s + t.dlugosc / 2, L)),
          t.strona === 'prawa' ? 1 : -1,
          t.rzedy,
        ] as const;
      }),
    },
    swiat,
    domy: scianyDomow(swiat, g),
    modele,
  };
}

/** Odcinki toru, z których dobrze widać znany budynek. Środek i wysokość modelu czyta się z jego pliku. */
function widoki(g: GotowyTor, w: Wariant, p: Podklad, modele: Readonly<Record<string, string>>): Sight[] {
  const { track: t } = g;
  const miejsca = [
    ...w.otoczenie.modele
      .filter((q) => q.widok !== false && !q.bezKamery)
      .map((q) => ({ gdzie: q.gdzie, wysokosc: (wysokoscGlb(modele[q.plik]) ?? 20) * q.skala })),
    ...(w.otoczenie.widoki ?? []),
  ];
  return miejsca.flatMap(({ gdzie, wysokosc }) => {
    const [x, z] = p.u.metry(gdzie);
    const [srodek, d] = naTorze(t, [x, z]);
    if (d > 170) return [];
    // od najbliższego punktu w obie strony, dopóki budynek jest blisko
    const zasieg = (kier: 1 | -1): number => {
      let k = 0;
      const i = Math.round(srodek / t.ds);
      while (k * t.ds < 110) {
        const j = mod(i + k * kier, t.n);
        if (Math.hypot(t.x[j]! - x, t.z[j]! - z) > d + 45) break;
        k++;
      }
      return k * t.ds;
    };
    const L = t.length;
    return [
      {
        ...{ from: Math.round(mod(srodek - zasieg(-1) - 25, L)), to: Math.round(mod(srodek + zasieg(1), L)) },
        ...{ x: Math.round(x), z: Math.round(z), height: Math.round(wysokosc) },
      },
    ];
  });
}
interface WezelGlb {
  readonly mesh?: number;
  readonly children?: readonly number[];
  readonly translation?: readonly number[];
  readonly scale?: readonly number[];
  readonly matrix?: readonly number[];
}
interface OpisGlb {
  readonly scene?: number;
  readonly scenes?: ReadonlyArray<{ readonly nodes?: readonly number[] }>;
  readonly nodes?: readonly WezelGlb[];
  readonly meshes?: ReadonlyArray<{
    readonly primitives: ReadonlyArray<{ readonly attributes: Readonly<Record<string, number>> }>;
  }>;
  readonly accessors?: ReadonlyArray<{
    readonly max?: readonly number[];
    readonly normalized?: boolean;
    readonly componentType: number;
  }>;
}
/** Dzielnik liczb całkowitych, w których zapisane są punkty pomniejszonego modelu. */
const ZAKRES: Readonly<Record<number, number>> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
/** Najwyższy punkt modelu z nagłówka pliku GLB (zapis base64), w metrach po skali węzłów. Obrotów węzłów nie liczy. */
export function wysokoscGlb(tekst: string | undefined): number | null {
  if (!tekst) return null;
  const poczatek = atob(tekst.slice(0, 28));
  const ile = [0, 1, 2, 3].reduce((s, i) => s + poczatek.charCodeAt(12 + i) * 256 ** i, 0);
  const opis = JSON.parse(atob(tekst.slice(0, Math.ceil((20 + ile) / 3) * 4)).slice(20, 20 + ile)) as OpisGlb;
  let szczyt = -Infinity;
  const wezel = (k: number, skala: number, dol: number): void => {
    const w = opis.nodes?.[k];
    if (!w) return;
    const s = skala * (w.matrix?.[5] ?? w.scale?.[1] ?? 1);
    const d = dol + skala * (w.matrix?.[13] ?? w.translation?.[1] ?? 0);
    for (const { attributes } of opis.meshes?.[w.mesh ?? -1]?.primitives ?? []) {
      const a = opis.accessors?.[attributes['POSITION'] ?? -1];
      if (a?.max?.length !== 3) continue;
      szczyt = Math.max(szczyt, d + (s * a.max[1]!) / (a.normalized ? (ZAKRES[a.componentType] ?? 1) : 1));
    }
    for (const c of w.children ?? []) wezel(c, s, d);
  };
  for (const k of opis.scenes?.[opis.scene ?? 0]?.nodes ?? []) wezel(k, 1, 0);
  return Number.isFinite(szczyt) ? szczyt : null;
}
