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
      .filter((q) => q.widok !== false)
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
/** Najwyższy punkt modelu z nagłówka pliku GLB (zapis base64). */
function wysokoscGlb(tekst: string | undefined): number | null {
  if (!tekst) return null;
  const poczatek = atob(tekst.slice(0, 28));
  const ile = [0, 1, 2, 3].reduce((s, i) => s + poczatek.charCodeAt(12 + i) * 256 ** i, 0);
  const opis = JSON.parse(atob(tekst.slice(0, Math.ceil((20 + ile) / 3) * 4)).slice(20, 20 + ile)) as {
    accessors?: ReadonlyArray<{ max?: readonly number[] }>;
  };
  const szczyty = (opis.accessors ?? []).flatMap((a) => (a.max?.length === 3 ? [a.max[1]!] : []));
  return szczyty.length ? Math.max(...szczyty) : null;
}
