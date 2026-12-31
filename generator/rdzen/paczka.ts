/** Paczka toru dla gry: ten sam tor, który pokazuje edytor, zapisany w jednym pliku. */
import type { TrackPack } from '../../src/own-track/pack.ts';
import { WERSJA_GENERATORA, type Wariant } from './format.ts';
import { mod } from './pomoc.ts';
import { budujSwiat, scianyDomow } from './swiat.ts';
import type { GotowyTor, Podklad } from './tor.ts';
import { naTorze } from './weekend.ts';

export const WERSJA_PACZKI = 1;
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
