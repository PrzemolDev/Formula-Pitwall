/** Ruch auta wzdłuż toru: ile może przyspieszyć i zahamować oraz jak szybko działa pedał. Wspólne dla każdego stylu jazdy. */
import { BATTLE, CAR, DT, type TempoParams } from './params.ts';
import { brakeLimit, gripLeft, resistance } from './profile.ts';

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export interface Limits {
  /** Największe przyspieszenie: mniejsza z wartości moc / prędkość i przyczepność kół, minus opory. */
  readonly accel: number;
  readonly brake: number;
}

/** tow: o jaką część cień aerodynamiczny zmniejsza opór powietrza. grip: przyczepność opon, od niej zależą hamulce.
 * extra: o ile moc różni się teraz od typowej (W/kg), czyli wsparcie z baterii. */
export function limits(v: number, curvature: number, params: TempoParams, tow = 0, grip = 1, extra = 0): Limits {
  const left = gripLeft(v, curvature, params.lateral);
  const fromPower = (params.power * CAR.power + extra) / (v > 5 ? v : 5);
  const fromTyres = params.traction * (CAR.traction + CAR.tractionAero * v * v) * left;
  const drag = resistance(v) - tow * CAR.drag * v * v;
  return { accel: (fromPower < fromTyres ? fromPower : fromTyres) - drag, brake: brakeLimit(v) * grip + drag };
}

/** Jeden krok pedałów: nowa prędkość i przyspieszenie. Pedał ma skończoną szybkość działania. */
export function press(
  wanted: number,
  speed: number,
  acceleration: number,
  { accel, brake }: Limits,
): { speed: number; acceleration: number } {
  const w = clamp(wanted, -brake, accel > 0 ? accel : wanted < 0 ? wanted : 0);
  const change = clamp(
    w - acceleration,
    -CAR.brakeRate * DT,
    (acceleration < 0 ? CAR.brakeRate : CAR.throttleRate) * DT,
  );
  const a = acceleration + change;
  const next = speed + a * DT;
  return next < 0 ? { speed: 0, acceleration: 0 } : { speed: next, acceleration: a };
}

/**
 * Jaka część cienia działa za jednym autem: gap to metry od środka do środka wzdłuż toru, side odstęp w bok. Liczy się
 * najbliższy cień, a nie suma kilku.
 */
export function slipstream(gap: number, side: number): number {
  if (gap <= 0 || gap >= BATTLE.towEnd) return 0;
  const along = gap < BATTLE.towFull ? 1 : (BATTLE.towEnd - gap) / (BATTLE.towEnd - BATTLE.towFull);
  return along * clamp((BATTLE.towAside - Math.abs(side)) / (BATTLE.towAside - BATTLE.towBehind), 0, 1);
}

/** Łączny spadek oporu z cienia i otwartego skrzydła: skrzydło działa na to, co zostało po cieniu. */
export const lessDrag = (tow: number, drs: number): number => (drs === 0 ? tow : 1 - (1 - tow) * (1 - drs));

/** Czy to już hamulec, a nie samo odjęcie gazu: opóźnienie jest większe niż wszystkie opory. */
export const braking = (speed: number, acceleration: number): boolean => acceleration < -(resistance(speed) + 0.5);

export function scaled(p: TempoParams, pace: number): TempoParams {
  return pace === 1
    ? p
    : { lateral: p.lateral * pace, brake: p.brake * pace, traction: p.traction * pace, power: p.power * pace };
}
