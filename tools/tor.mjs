/**
 * Jedno wejście do pracy nad torami. Cały opis krok po kroku: docs/NOWY-TOR.md.
 *
 *   npm run tor -- pobierz <tor> [mapa] [wysokosci] [satelita]    dane źródłowe do tory/<tor>/zrodla (potrzebna sieć)
 *   npm run tor -- nitka <tor> [--sprawdz]                        nitka dla symulacji z punktów GPS w tory/<tor>/zrodla
 *   npm run tor -- buduj <tor> [--sprawdz]                        plik otoczenia dla gry, raport i profil wysokości
 *   npm run tor -- sprawdz [tor]                                  kontrola: nitka, wysokości, licencje, kolizje, wiadukty
 *   npm run tor -- bandy <tor> [--sprawdz]                        prawdziwe bariery z mapy, gdy tor ma je w zrodla/osm.geojson
 *   npm run tor -- makieta <tor> <plik.html>                      jeden plik z widokiem toru z góry, z warstwami i pomiarem
 *   npm run tor -- podglad <tor> [plik.png] [od_s] [do_s]         widok z góry bez uruchamiania gry
 *   npm run tor -- widok <tor> <folder> "<nazwa>:<ujęcie>" …      zdjęcia w prawdziwej grze (najpierw npm run build:plik)
 *   npm run tor -- sciany                                         ściany domów przy torach ulicznych
 *
 * Budowanie i podgląd potrzebują Pythona z pakietami z tools/tory/wymagania.txt. Inny program niż python3 wskazuje
 * zmienna PYTHON.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const PYTHON = { pobierz: 'pobierz.py', nitka: 'nitka.py', buduj: 'buduj.py', podglad: 'podglad.py' };
const NODE = {
  bandy: 'bandy.ts',
  makieta: 'makieta.ts',
  sprawdz: 'kontrola.mjs',
  widok: 'widok.mjs',
  sciany: 'sciany.mjs',
};
const [command, ...args] = process.argv.slice(2);

const run = (program, list) => {
  const { status, error } = spawnSync(program, list, { cwd: root, stdio: 'inherit' });
  if (error) console.error(`Nie da się uruchomić ${program}: ${error.message}`);
  process.exit(status ?? 1);
};
if (command in PYTHON) run(process.env.PYTHON ?? 'python3', [`tools/tory/${PYTHON[command]}`, ...args]);
if (command in NODE)
  run(process.execPath, [
    ...['--experimental-strip-types', '--disable-warning=ExperimentalWarning'],
    ...[`tools/tory/${NODE[command]}`, ...args],
  ]);
console.error(`Nieznane polecenie: ${command ?? '(brak)'}. Są: ${Object.keys({ ...PYTHON, ...NODE }).join(', ')}.`);
process.exit(2);
