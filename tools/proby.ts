/**
 * 200 prób pościgu w czterech wersjach: rywal nie reaguje, rywal broni się w porę albo za późno (Q), gracz rezygnuje z ataku.
 * Uruchomienie: npm run proby
 */
import { TEMPOS } from '../src/sim/params.ts';
import { chase, PLACES, type Place, type Trial } from './poscig.ts';

const places = Object.keys(PLACES) as Place[];
const gaps = [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6];
/** Przewaga tempa gracza: od zera do 0,8%. */
const paces = [1, 1.002, 1.004, 1.006, 1.008];
const trials: Trial[] = places.flatMap((place) =>
  gaps.flatMap((gap) => paces.map((paceMe) => ({ place, gap, paceMe, further: 700 }))),
);

const VARIANTS = {
  'atak, rywal nie reaguje': {},
  'atak, obrona Q w porę': { defence: 150 },
  'atak, obrona Q w ostatniej chwili': { defence: 0 },
  'rezygnacja z ataku': { backOff: true },
} as const;

const average = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
const comma = (v: number, digits = 2): string => v.toFixed(digits).replace('.', ',');

console.log(`Prób w każdej wersji: ${trials.length}\n`);
console.log(
  '| Wersja | Wyprzedzeń | Wewnętrzna / zewnętrzna | Śr. czas gracza | Śr. czas rywala | Najbliżej (m) | Najszerzej (m) |',
);
console.log('|---|---|---|---|---|---|---|');
const byPlace: string[] = [];
for (const [name, extra] of Object.entries(VARIANTS)) {
  const results = trials.map((t) => ({ t, r: chase({ ...t, ...extra }) }));
  const passed = results.filter(({ r }) => r.passed);
  const inside = passed.filter(({ r }) => r.events.filter((e) => e.kind === 'attack').at(-1)?.inside).length;
  console.log(
    `| ${name} | ${passed.length} z ${trials.length} (${comma((100 * passed.length) / trials.length, 1)}%) | ${inside} / ${passed.length - inside} | ${comma(average(results.map(({ r }) => r.timeMe)))} s | ${comma(average(results.map(({ r }) => r.timeRival)))} s | ${comma(Math.min(...results.map(({ r }) => r.closest)))} | ${comma(Math.max(...results.map(({ r }) => r.widest)))} |`,
  );
  byPlace.push(
    `| ${name} | ${places.map((p) => `${passed.filter(({ t }) => t.place === p).length} z ${trials.length / places.length}`).join(' | ')} |`,
  );
}
console.log(`\n| Wersja | ${places.join(' | ')} |\n|---|${places.map(() => '---|').join('')}`);
console.log(byPlace.join('\n'));

// obrona działa z każdym tempem: rywal może jednocześnie oszczędzać i osłaniać wewnętrzną
const NAME = { save: 'Oszczędzaj', normal: 'Normalnie', attack: 'Atakuj' } as const;
console.log(
  '\n| Tempo broniącego | Wyprzedzeń bez Q | Wyprzedzeń z Q w porę | w tym po zewnętrznej |\n|---|---|---|---|',
);
for (const rival of TEMPOS) {
  const [open, defended] = [{}, { defence: 150 }].map((extra) =>
    trials.map((t) => chase({ ...t, ...extra, rival })).filter((r) => r.passed),
  ) as [ReturnType<typeof chase>[], ReturnType<typeof chase>[]];
  const outside = defended.filter((r) => r.events.filter((e) => e.kind === 'attack').at(-1)?.inside === false).length;
  console.log(`| ${NAME[rival]} | ${open.length} z 200 | ${defended.length} z 200 | ${outside} |`);
}
