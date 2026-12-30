/**
 * Kontrola otoczenia toru: ile czego stoi, czego nie ma i dlaczego, co wystaje nad jezdnię, co stoi za ciasno albo bez
 * podpory i co trzeba poprawić ręcznie, z metrami toru. Działa bez przeglądarki dla każdego toru z danych gry:
 *
 *   npm run otoczenie                      wszystkie tory
 *   npm run otoczenie -- monza             jeden tor
 *   npm run otoczenie -- monza --wszystko  razem z listą nazw do poprawek `fix` i `off`
 *
 * Budynki i drzewa zasłaniające znaki sprawdza na narysowanej scenie tools/obraz/czytelnosc.ts, a wszystko, co wchodzi
 * nad jezdnię: npm run czysty-tor.
 */
import { counts, metres } from '../../src/render/trackside/check.ts';
import { planFor } from '../../src/render/trackside/places.ts';
import { getTrack, TRACKS } from '../../src/sim/track.ts';
import { buildTrackside } from './bez-ekranu.ts';

const args = process.argv.slice(2);
const all = args.includes('--wszystko');
const wanted = args.filter((a) => !a.startsWith('--'));
const ids = TRACKS.map((t) => t.id);
const unknown = wanted.filter((id) => !ids.includes(id));
if (unknown.length) {
  console.error(`Nieznany tor: ${unknown.join(', ')}. Do wyboru: ${ids.join(', ')}.`);
  process.exit(2);
}
let blocking = 0;
for (const id of wanted.length ? wanted : ids) {
  const track = getTrack(id);
  const { trackside, notes } = buildTrackside(track);
  const { list } = trackside;
  const plan = planFor(track);
  console.log(
    `\n${track.name} (${id}), ${Math.round(track.length)} m, plan ${plan.automatic ? 'automatyczny' : 'z ręcznymi danymi'}`,
  );
  console.log(
    `  ${counts(list)
      .map(([kind, n]) => `${kind} ${n}`)
      .join(', ')}`,
  );
  console.log(
    `  razem ${list.objects.length}, poprawki ręczne: ${Object.keys(plan.fix).length}, wyłączone: ${plan.off.length}`,
  );
  if (list.omitted.length) console.log('  Pominięte:');
  for (const { id, reason } of list.omitted) console.log(`    ${id}: ${reason}`);
  console.log(notes.length ? '  Do sprawdzenia:' : '  Bez uwag.');
  for (const n of notes) {
    if (n.kind !== 'tłok' && n.kind !== 'widok') blocking++;
    console.log(`    [${n.kind}] ${n.s === null ? '' : `${Math.round(n.s)} m, `}${n.id}: ${n.text}`);
  }
  if (all) {
    console.log('  Nazwy i miejsca:');
    for (const o of [...list.objects].sort((a, b) => a.s - b.s))
      console.log(`    ${metres(track, o.s, o.side).padStart(6)}  ${o.id}`);
  }
  trackside.dispose();
}
if (blocking) {
  console.log(`\nDo poprawy: ${blocking}. Uwagi [tłok] i [widok] to miejsca do obejrzenia, a nie błędy.`);
  process.exitCode = 1;
}
