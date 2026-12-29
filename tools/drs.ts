/**
 * Ten sam przejazd prostą z DRS i bez: prędkość na końcu prostej, prędkość na wejściu w zakręt i skutek ataku.
 * Uruchomienie: npm run drs
 */
import { chase } from './poscig.ts';

const NAME = { normal: 'Normalnie', attack: 'Atakuj' } as const;
const metres = (v: number): string => `${v > 0 ? '+' : ''}${v.toFixed(0)} m`;

console.log(
  '| Zakręt | Tempo | Odstęp | Bez DRS: najwyżej / wejście (km/h) | Z DRS | Bez DRS: skutek | Z DRS: skutek |',
);
console.log('|---|---|---|---|---|---|---|');
for (const place of ['Rettifilo', 'Ascari'] as const)
  for (const me of ['normal', 'attack'] as const)
    for (const gap of [0.25, 0.4, 0.55, 0.7, 0.85]) {
      const [off, on] = [false, true].map((drs) => chase({ place, gap, me, drs })) as [
        ReturnType<typeof chase>,
        ReturnType<typeof chase>,
      ];
      const speeds = (r: typeof off): string => `${r.top.toFixed(0)} / ${r.entry.toFixed(0)}`;
      const effect = (r: typeof off): string => `${r.passed ? 'wyprzedza' : 'za rywalem'}, ${metres(r.lead)}`;
      console.log(
        `| ${place} | ${NAME[me]} | ${gap.toFixed(2).replace('.', ',')} s | ${speeds(off)} | ${speeds(on)} | ${effect(off)} | ${effect(on)} |`,
      );
    }
