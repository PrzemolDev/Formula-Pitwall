/**
 * Blokada koła przy hamowaniu. Decyduje o niej wyścig, a widok tylko ją pokazuje.
 *
 * Jedno losowanie daje wszystko: czy koło się blokuje, jak mocno i na jak długo. Krótka blokada to sam dym, a długa
 * osłabia hamulce i skręt (motion.ts), więc auto wjeżdża szerzej i później wraca do gazu. Czasu nikt nie dolicza.
 *
 * Kierowca losuje raz na zakręt, gdy na końcu hamowania naprawdę mocno hamuje. Każde auto ma własny ciąg liczb,
 * zależny od ziarna wyścigu i kierowcy, więc wynik nie zależy od kolejności aut ani od tego, co robią inni.
 */
import type { Handling } from './damage.ts';
import { textMark } from './mark.ts';
import { DT, LOCK, SLIP, TYRES } from './params.ts';
import { brakeLimit, resistance } from './profile.ts';
import { mod, sample, type Track } from './track.ts';
import type { CarState } from './types.ts';
import { tyreGrip, tyreLoad, type Tyres } from './tyres.ts';

type Wheel = CarState['locked'];
type LockState = Pick<CarState, 'locked' | 'lockFor' | 'lockForce' | 'lockFade' | 'lockLuck' | 'lockCorner'>;

/** Początek ciągu losowego jednego auta. */
export const lockSeed = (seed: number, driverId: string): number => textMark(`${seed}/${driverId}/blokady`);

/** Następna liczba ciągu, 32 bity bez znaku. Mnożenie całkowite daje to samo w każdej przeglądarce i w Node.js. */
export function nextLuck(luck: number): number {
  let x = (luck + 0x6d2b79f5) >>> 0;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return (x ^ (x >>> 14)) >>> 0;
}

/** Szansa na blokadę: rośnie z siłą hamowania, a na zużytych i zimnych oponach jeszcze bardziej. */
export function lockChance(tyres: Tyres, speed: number, acceleration: number, hold = 1): number {
  const used = -(acceleration + resistance(speed)) / (brakeLimit(speed) * tyreGrip(tyres) * hold);
  if (used <= LOCK.safe) return 0;
  const { cold } = TYRES.compounds[tyres.compound];
  const cool = tyres.temperature < cold ? Math.min((cold - tyres.temperature) / LOCK.coldRange, 1) : 0;
  return LOCK.chance * (used - LOCK.safe) * (1 + LOCK.worn * (1 - tyres.wear) + LOCK.cold * cool);
}

export function nextLock(
  track: Track,
  car: CarState,
  now: { readonly speed: number; readonly acceleration: number },
  /** Jaką część przyczepności zostawia kałuża pod kołami. */
  wet = 1,
): LockState {
  const { lockLuck, lockCorner } = car;
  // przegrzany bieżnik odzyskuje przyczepność stopniowo, a nie w jednej chwili
  const fade = car.lockFade - DT / LOCK.fade;
  const free: LockState = { locked: -1, lockFor: 0, lockForce: 0, lockFade: fade > 0 ? fade : 0, lockLuck, lockCorner };
  if (car.trouble) return { ...free, lockFade: 0 };
  // raz zablokowane koło trzyma, dopóki kierowca nie popuści hamulca: od siły zależy, jak długo to trwa
  if (car.locked >= 0) {
    const lockFor = car.lockFor - DT;
    const { locked, lockForce, lockFade } = car;
    return lockFor > 0 && now.acceleration < -LOCK.release ? { ...free, locked, lockFor, lockForce, lockFade } : free;
  }
  if (now.acceleration > -LOCK.braking) return free;
  const s = mod(car.distance, track.length);
  const { corners } = track;
  let corner = 0;
  while (corner < corners.length && !(corners[corner]!.s - s <= LOCK.from && corners[corner]!.s - s >= LOCK.to))
    corner++;
  if (corner === corners.length) return free;
  const number = Math.round((car.distance - s) / track.length) * corners.length + corner;
  // los zapadł już na początku tego hamowania
  if (number === lockCorner) return free;
  const luck = nextLuck(lockLuck);
  const drawn = luck / 4294967296;
  const chance = lockChance(car.tyres, now.speed, now.acceleration, wet);
  const done = { ...free, lockLuck: luck, lockCorner: number };
  const wheel = drawn < chance ? unloaded(track, s, corners[corner]!.s) : -1;
  if (wheel < 0) return done;
  // kto hamuje za innym autem, trzyma zapas i szybciej popuszcza hamulec, więc blokuje koło lżej
  const lockForce = (1 - drawn / chance) * (car.held ? LOCK.following : 1);
  const lockFor = LOCK.shortest + (LOCK.longest - LOCK.shortest) * lockForce;
  return { ...done, locked: wheel, lockForce, lockFor, lockFade: lockEffect(lockForce) };
}

/** Jaka część skutków blokady działa na jazdę: słaba blokada to sam dym, najmocniejsza działa w całości. */
export const lockEffect = (force: number): number =>
  force <= LOCK.harmless ? 0 : (force - LOCK.harmless) / (1 - LOCK.harmless);

type SlipState = Pick<CarState, 'slipFor' | 'slipForce' | 'slipSide' | 'slipLuck' | 'slipCorner'>;

/**
 * Lekki uślizg tyłu przy dodawaniu gazu, gdy koła są jeszcze skręcone. Losowanie jest jedno na wyjście z zakrętu
 * i z osobnego ciągu, więc nie zmienia blokad ani pęknięć opon. Kierowca sam odejmuje gaz, a siła i czas są w wyniku.
 */
export function nextSlip(
  track: Track,
  car: CarState,
  now: { readonly speed: number; readonly acceleration: number; readonly bend: number },
  /** Uszkodzone tylne skrzydło: o uślizg jest łatwiej. */
  { loose, traction, hold }: Pick<Handling, 'loose' | 'traction' | 'hold'> = { loose: 1, traction: 1, hold: 1 },
  wet = 1,
): SlipState {
  const { slipLuck, slipCorner } = car;
  const free: SlipState = { slipFor: 0, slipForce: 0, slipSide: 0, slipLuck, slipCorner };
  if (car.trouble) return free;
  if (car.slipFor > 0) {
    const slipFor = car.slipFor - DT;
    return slipFor > 0 ? { ...free, slipFor, slipForce: car.slipForce, slipSide: car.slipSide } : free;
  }
  if (now.acceleration < SLIP.throttle || now.speed > SLIP.fastest || now.bend < SLIP.bend) return free;
  const s = mod(car.distance, track.length);
  const { corners } = track;
  const corner = corners.findIndex((c) => s >= c.s && s - c.s < SLIP.after);
  if (corner < 0) return free;
  const number = Math.round((car.distance - s) / track.length) * corners.length + corner;
  if (number === slipCorner) return free;
  const load = tyreLoad(now, tyreGrip(car.tyres) * hold * traction * wet);
  // dopiero mocny gaz przy skręconych kołach rozstrzyga o tym wyjściu
  if (load < SLIP.from) return free;
  const { cold } = TYRES.compounds[car.tyres.compound];
  const cool = car.tyres.temperature < cold ? Math.min((cold - car.tyres.temperature) / LOCK.coldRange, 1) : 0;
  const chance = loose * SLIP.chance * (load - SLIP.from) * (1 + SLIP.worn * (1 - car.tyres.wear) + SLIP.cold * cool);
  const luck = nextLuck(slipLuck);
  const drawn = luck / 4294967296;
  const done: SlipState = { ...free, slipLuck: luck, slipCorner: number };
  if (drawn >= chance) return done;
  const slipForce = 1 - drawn / chance;
  // tył ucieka na zewnątrz łuku
  const slipSide = sample(track, track.curvature, car.distance) > 0 ? -1 : 1;
  return { ...done, slipForce, slipSide, slipFor: SLIP.shortest + (SLIP.longest - SLIP.shortest) * slipForce };
}

/** Kąt nadwozia przy uślizgu tyłu (rad), dodatni w prawo: narasta i wraca do zera razem z uślizgiem. */
export function slipYaw({
  slipFor,
  slipForce,
  slipSide,
}: Pick<CarState, 'slipFor' | 'slipForce' | 'slipSide'>): number {
  if (slipFor <= 0) return 0;
  const left = slipFor / (SLIP.shortest + (SLIP.longest - SLIP.shortest) * slipForce);
  return -slipSide * SLIP.angle * slipForce * 4 * left * (1 - left);
}

/** Blokuje się odciążone koło wewnętrzne. Szykana ma dwa łuki, więc liczy się pierwszy wyraźny przed autem. */
function unloaded(track: Track, from: number, to: number): Wheel {
  for (let s = from; s < to; s += track.ds) {
    const bend = sample(track, track.curvature, s);
    if (bend > 0.006 || bend < -0.006) return bend > 0 ? 1 : 0;
  }
  return -1;
}
