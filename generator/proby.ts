/**
 * Próby wyścigu na torze z generatora, bez obrazu: npm run generator:proby -- rybnik AB [wyścigi na próbę]
 * To pełna symulacja gry, a nie animacja: te same auta, kierowcy, opony i przepisy co w zwykłym wyścigu.
 */
import { sessionRules } from '../src/sim/quali.ts';
import { bodyGap } from '../tools/poscig.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig, type RaceSetup } from '../src/sim/setup.ts';
import { sample } from '../src/sim/track.ts';
import type { CarState } from '../src/sim/types.ts';
import * as dysk from './dysk.ts';
import { wGrze } from './rdzen/przejazd.ts';
import { podklad, zbudujTor, type GotowyTor } from './rdzen/tor.ts';

const [id = 'rybnik', litery = 'A', ile = '3'] = process.argv.slice(2);
const projekt = dysk.projekt(id);
const po = podklad(projekt, await dysk.dane(id));
const ZIARNA = Array.from({ length: Number(ile) }, (_, i) => 101 + i);

/** Zlicza miejsca po 50 m, żeby było widać, gdzie coś się powtarza. */
class Miejsca {
  private readonly ile = new Map<string, number>();
  private readonly g: GotowyTor;
  constructor(g: GotowyTor) {
    this.g = g;
  }
  dodaj(s: number): void {
    const L = this.g.track.length;
    const m = ((s % L) + L) % L;
    const k = `${this.g.ulica(m)} ${Math.round(m / 50) * 50} m`;
    this.ile.set(k, (this.ile.get(k) ?? 0) + 1);
  }
  get razem(): number {
    return [...this.ile.values()].reduce((a, b) => a + b, 0);
  }
  tekst(n = 5): string {
    const lista = [...this.ile].sort((a, b) => b[1] - a[1]).slice(0, n);
    return lista.length ? lista.map(([k, v]) => `${k} (${v})`).join(', ') : 'nigdzie';
  }
}
interface Przebieg {
  readonly race: Race;
  /** Auta wolniejsze niż 20 km/h poza aleją, w sekundach. */
  readonly stoi: Miejsca;
  readonly bariery: Miejsca;
  readonly kontakty: Miejsca;
  readonly wyprzedzenia: Miejsca;
  /** Sekundy, w których dwa auta jechały obok siebie, i najmniejszy odstęp nadwozi (m). */
  readonly obok: Miejsca;
  readonly odstep: number;
}
function jedz(g: GotowyTor, race: Race, krok?: (r: Race) => void, granica = 2400): Przebieg {
  const m = { stoi: new Miejsca(g), bariery: new Miejsca(g), kontakty: new Miejsca(g), obok: new Miejsca(g) };
  const wyprzedzenia = new Miejsca(g);
  let [widziane, odstep] = [0, Infinity];
  while (race.phase !== 'finished' && race.time < granica) {
    race.advance();
    krok?.(race);
    for (; widziane < race.events.length; widziane++) {
      const e = race.events[widziane]!;
      const s = race.cars.find((c) => c.driverId === e.driverId)?.distance ?? 0;
      if (e.kind === 'wall') m.bariery.dodaj(s);
      if (e.kind === 'contact') m.kontakty.dodaj(s);
      if (e.kind === 'pass') wyprzedzenia.dodaj(s);
    }
    if (race.step % 60) continue;
    const jada = race.cars.filter((c) => !c.pit && !c.out && c.finishTime === null);
    for (const [i, a] of jada.entries()) {
      if (a.speed < 5.5 && race.time > 15) m.stoi.dodaj(a.distance);
      for (const b of jada.slice(i + 1)) {
        if (Math.abs(a.distance - b.distance) > 4) continue;
        m.obok.dodaj(a.distance);
        odstep = Math.min(odstep, bodyGap(a, b, race.track.length));
      }
    }
  }
  return { race, ...m, wyprzedzenia, odstep };
}
const s1 = (v: number): string => v.toFixed(1).replace('.', ',');
const liczba = (r: Race, kind: string): number => r.events.filter((e) => e.kind === kind).length;
/** Kto nie dojechał do mety i nie jest rozbity: takie auto gdzieś utknęło. */
const utkneli = (r: Race): string[] =>
  r.cars.filter((c) => c.finishTime === null && !c.out).map((c) => `${c.driverId} na okrążeniu ${c.lap}`);
const wynik = (nazwa: string, dobrze: boolean, opis: string): void => {
  if (!dobrze) process.exitCode = 1;
  console.log(`${dobrze ? 'OK  ' : 'ŹLE '} ${nazwa.padEnd(30)} ${opis}`);
};
/** Auto staje rozbite na linii jazdy, jak po poślizgu. */
function rozbij(race: Race, kto: CarState): void {
  const lateral = sample(race.track, race.track.lineLat, kto.distance);
  const trouble = {
    ...{ kind: 'spin', cause: 'burst', since: race.time, side: lateral > 0 ? 1 : -1, from: lateral, entry: 0 },
    ...{ push: 0, zone: 0, ahead: [], yaw: 1, turning: null },
  };
  Object.assign(kto, { trouble, burst: null, box: null, speed: 0, acceleration: 0, lateralSpeed: 0, lateral });
  kto.out = { at: race.time, corner: 'próba', hit: 9, cleared: false };
}

for (const klucz of litery) {
  const g = zbudujTor(projekt, klucz, po);
  wGrze(g.source, g.info, g.pit);
  const start = performance.now();
  const ustaw = (u: Partial<RaceSetup>): RaceSetup => ({ ...DEFAULT_SETUP, track: g.id, cars: 10, laps: 5, ...u });
  const wyscig = (seed: number, u: Partial<RaceSetup> = {}): Race => new Race(setupConfig(ustaw(u), seed, new Set()));
  const seria = (u: Partial<RaceSetup>): Przebieg[] => ZIARNA.map((z) => jedz(g, wyscig(z, u)));
  const suma = (p: readonly Przebieg[], co: 'stoi' | 'bariery' | 'kontakty' | 'wyprzedzenia' | 'obok'): number =>
    p.reduce((v, q) => v + q[co].razem, 0);
  console.log(`\n${klucz}: ${projekt.warianty[klucz]!.nazwa}, ${Math.round(g.track.length)} m`);

  const sam = jedz(g, wyscig(1, { cars: 5, laps: 3, layout: 'spread' }));
  const czasy = sam.race.cars.flatMap((c) => c.lapTimes.filter((t) => t > 0));
  wynik('okrążenie kierowcy gry', !utkneli(sam.race).length, `najszybsze ${s1(Math.min(...czasy))} s`);

  const ruszyli = ZIARNA.map((z) => {
    const r = wyscig(z);
    const przed = r.cars.map((c) => c.distance);
    const p = jedz(g, r, undefined, 45);
    return { p, kto: r.cars.filter((c, i) => c.distance - przed[i]! > 700).length };
  });
  const naStarcie = ruszyli.map((v) => v.p);
  wynik(
    'start 10 aut, 45 s',
    ruszyli.every((v) => v.kto === 10),
    `ruszyło ${ruszyli.map((v) => v.kto).join(', ')}, kontakty ${suma(naStarcie, 'kontakty')}, bariery ${suma(naStarcie, 'bariery')}`,
  );

  for (const [nazwa, u] of [
    ['wyścig na sucho', {}],
    ['wyścig w ulewie', { weather: 'rain' }],
    ['wyścig w nocy, zmienna pogoda', { weather: 'dynamic', timeOfDay: 'night' }],
  ] as const) {
    const p = seria(u);
    const zle = p.flatMap((q) => utkneli(q.race));
    const odpadli = p.reduce((v, q) => v + q.race.cars.filter((c) => c.out).length, 0);
    wynik(
      nazwa,
      !zle.length,
      `wyprzedzenia ${suma(p, 'wyprzedzenia')}, obok siebie ${suma(p, 'obok')} s, kontakty ${suma(p, 'kontakty')}, bariery ${suma(p, 'bariery')}, postoje na torze ${suma(p, 'stoi')} s, rozbici ${odpadli}${zle.length ? `, UTKNĘLI: ${zle.join('; ')}` : ''}`,
    );
    const razem = (co: 'stoi' | 'bariery' | 'kontakty' | 'wyprzedzenia' | 'obok'): string => p[0]![co].tekst(4);
    console.log(`       pierwszy wyścig: wyprzedzanie ${razem('wyprzedzenia')}`);
    console.log(`       obok siebie ${razem('obok')}; bariery ${razem('bariery')}; postoje ${razem('stoi')}`);
  }

  // kwalifikacje: kto nie walczy o czas, ma przepuścić szybszego
  const kw = new Race(
    setupConfig(ustaw({}), 7, new Set(), undefined, {
      session: sessionRules('quali', g.info.lap, 10),
      ...{ tyreLaps: g.info.laps, skyLaps: 14 },
    }),
  );
  const q = jedz(g, kw, undefined, 4800);
  const proby = liczba(kw, 'lap-done');
  wynik(
    'kwalifikacje Q1, Q2, Q3',
    kw.phase === 'finished' && proby > 10,
    `pomiary ${proby}, skasowane ${liczba(kw, 'lap-void')}, ruch zabrał czas ${liczba(kw, 'run-traffic')} razy, kary za blokowanie ${liczba(kw, 'impeding')}, kontakty ${q.kontakty.razem}`,
  );

  // dziesięć aut wezwanych do boksów w tej samej chwili
  const wAlei = new Map<string, number>();
  let wezwani = false;
  const pit = jedz(g, wyscig(5, { laps: 4, stops: 'none' }), (r) => {
    if (!wezwani && Math.max(...r.cars.map((c) => c.distance)) > r.track.length * 1.6) {
      wezwani = true;
      for (const c of r.cars) r.callToBox(c.driverId, c.tyres.compound);
    }
    for (const c of r.cars) if (c.pit) wAlei.set(c.driverId, (wAlei.get(c.driverId) ?? 0) + 1 / 60);
  });
  wynik(
    'wspólny zjazd 10 aut',
    wAlei.size === 10 && !utkneli(pit.race).length,
    `zjechało ${wAlei.size}, najdłużej w alei ${s1(Math.max(0, ...wAlei.values()))} s`,
  );

  // Safety Car: rozbite auto na linii jazdy w trzech miejscach okrążenia
  for (const czesc of [0.2, 0.55, 0.85]) {
    let lezy: { ulica: string } | null = null;
    const r = jedz(g, wyscig(9, { laps: 7, stops: 'none' }), (w) => {
      const c = w.cars.at(-1)!;
      if (lezy || c.distance < w.track.length * (1 + czesc)) return;
      lezy = { ulica: g.ulica(c.distance % w.track.length) };
      rozbij(w, c);
    });
    const sc = liczba(r.race, 'sc');
    const vsc = liczba(r.race, 'vsc');
    wynik(
      `wypadek: ${(lezy as { ulica: string } | null)?.ulica ?? 'brak'}`,
      sc + vsc > 0 && liczba(r.race, 'sc-end') === sc && !utkneli(r.race).length,
      `${sc ? 'Safety Car wyjechał, zebrał stawkę i zjechał' : vsc ? 'wirtualny Safety Car' : 'bez neutralizacji'}, kontakty ${r.kontakty.razem}`,
    );
  }

  const [a, b] = [jedz(g, wyscig(3, { laps: 3 })), jedz(g, wyscig(3, { laps: 3 }))].map((v) => stateHash(v.race));
  wynik('powtórka wyścigu', a === b, `dwa przebiegi z tego samego ziarna: ${a}, ${b}`);
  console.log(`       policzone w ${s1((performance.now() - start) / 1000)} s`);
}
