/**
 * Auto, które zatrzymało się tuż za rozbitym autem, nie ma jak skręcić. Kierowca cofa kawałek, ustawia się obok wraku
 * i jedzie dalej. Bez tego stałby do końca wyścigu, a za nim cała kolejka.
 */
import { CAR, DT, STUCK } from './params.ts';
import type { Move } from './queue.ts';
import { around, type Seen } from './seen.ts';
import type { Track } from './track.ts';

/** Auto, które wypadło z ręki i stoi. */
export const stopped = (car: Seen): boolean => car.loose !== 0 && car.speed < 1;

/**
 * Po której stronie toru stoi, więc omija się je po drugiej, gdzie jest więcej miejsca. Po odbiciu od bariery to nie
 * musi być strona, na którą wypadło; ta liczy się tylko na środku.
 */
export const standsOn = (car: Seen): -1 | 1 => ((Math.abs(car.lateral) > 0.5 ? car.lateral : car.loose) < 0 ? -1 : 1);

/** wrecks: rozbite auta, których służby jeszcze nie zabrały. Null, gdy nic nie blokuje i prowadzi zwykły kierowca. */
export function backOut(track: Track, me: Seen, seen: readonly Seen[], wrecks: ReadonlySet<string>): Move | null {
  if (me.speed > STUCK.still || wrecks.size === 0) return null;
  const others = seen.filter((o) => o.driverId !== me.driverId);
  const ahead = (o: Seen): number => around(me.distance, o.distance, track.length) - CAR.length;
  const wreck = others.find((o) => {
    const gap = ahead(o);
    return (
      wrecks.has(o.driverId) &&
      o.speed === 0 &&
      gap > 0.3 - CAR.length &&
      gap < STUCK.reach &&
      beside(o, me.lateral) < STUCK.clear
    );
  });
  if (!wreck) return creep(track, me, others, wrecks);
  const side = -standsOn(wreck);
  const lateral = me.lateral + side * STUCK.sideways * DT;
  // kto właśnie przejeżdża obok, ma pierwszeństwo
  const passing = others.some((o) => {
    const gap = ahead(o) + CAR.length;
    return (
      o.speed > 1 &&
      gap < CAR.length + 3 &&
      gap > -CAR.length - 2 - o.speed * 2 &&
      beside(o, me.lateral + side * 2) < STUCK.clear
    );
  });
  // obok stoi drugi wrak: najpierw trzeba go minąć, dopiero potem skręcać
  const tight = others.some(
    (o) =>
      o !== wreck &&
      wrecks.has(o.driverId) &&
      along(track, me, o) < CAR.length + 0.5 &&
      beside(o, lateral) < STUCK.clear,
  );
  const behind = others.some((o) => {
    const gap = -ahead(o) - 2 * CAR.length;
    const room = wrecks.has(o.driverId) ? beside(o, me.lateral + side * 1.2) : beside(o, me.lateral);
    return gap > -CAR.length && gap < STUCK.behind && room < CAR.width + 0.3;
  });
  const gap = ahead(wreck);
  const back = gap < STUCK.room && !behind && !tight;
  const speed = passing ? 0 : back ? -STUCK.speed : gap > (tight ? 1.5 : STUCK.least) ? STUCK.speed : 0;
  // gdy z tyłu też ktoś stoi, zostaje wykręcanie prawie w miejscu
  const share = passing || tight ? 0 : speed === 0 ? STUCK.tight : 1;
  return parkedMove(me.distance + speed * DT, me.lateral + (lateral - me.lateral) * share);
}

/** Pierwszy wrak już nie zagradza drogi, ale zaraz za nim stoi drugi, po innej stronie: auto powoli przejeżdża między nimi. */
function creep(track: Track, me: Seen, others: readonly Seen[], wrecks: ReadonlySet<string>): Move | null {
  const near = others.map((o) => ({ o, gap: around(me.distance, o.distance, track.length) }));
  const next = near.find(
    ({ o, gap }) =>
      wrecks.has(o.driverId) && o.speed === 0 && gap > 0 && gap < STUCK.between && beside(o, me.lateral) < STUCK.clear,
  );
  if (!next) return null;
  // przed zderzakiem musi być miejsce, a obok nikt nie może właśnie przejeżdżać
  if (near.some(({ o, gap }) => gap > 0 && gap < CAR.length + 1.5 && beside(o, me.lateral) < CAR.width + 0.2))
    return null;
  if (
    near.some(({ o, gap }) => o.speed > 1 && Math.abs(gap) < CAR.length + 2 && beside(o, me.lateral) < CAR.width + 0.4)
  )
    return null;
  const lateral = me.lateral - standsOn(next.o) * STUCK.sideways * DT;
  // wrak po drodze trzyma auto przy swojej stronie, aż będzie za nim
  const tight = near.some(
    ({ o, gap }) => gap > -CAR.length - 0.5 && gap < next.gap && o !== next.o && beside(o, lateral) < STUCK.clear,
  );
  return parkedMove(me.distance + STUCK.speed * DT, tight ? me.lateral : lateral);
}

const parkedMove = (distance: number, lateral: number): Move => ({
  ...{ distance, lateral, lateralSpeed: 0, speed: 0, acceleration: 0 },
  ...{ held: false, heldAt: -Infinity, bend: 0, dirty: 0 },
});

const along = (track: Track, me: Seen, o: Seen): number => Math.abs(around(me.distance, o.distance, track.length));

function beside(o: Seen, lateral: number): number {
  return Math.abs(o.lateral - lateral);
}
