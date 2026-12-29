/**
 * Energia: jeden zapas na auto. Rośnie wyłącznie przy prawdziwym hamowaniu, a wydają go automat i Boost, z tych samych
 * jednostek. Moc auta bez wsparcia jest trochę mniejsza od typowej (CAR.power), więc oszczędzanie też coś kosztuje.
 * Kierowcy przewidują ruch innych według mocy typowej, dlatego nagły Boost rywala zawsze jest dla nich nowością.
 */
import { clamp } from './motion.ts';
import { CAR, DT, ENERGY } from './params.ts';
import { resistance } from './profile.ts';

/** To, co z całego stanu energii potrzebuje kierowca w jednym kroku. */
export interface EnergyOrder {
  readonly store: number;
  readonly boosting: boolean;
  /** Ostatnie okrążenie: automat nie musi już niczego zostawiać. */
  readonly last: boolean;
}

export interface EnergyUse {
  /** Moc ze wsparcia naprawdę użyta w tym kroku (W/kg). */
  readonly spent: number;
  /** Moc odzyskana przy hamowaniu (W/kg). */
  readonly gained: number;
}

/**
 * Moc wsparcia, z której auto może teraz skorzystać (W/kg). Automat daje najwięcej na wyjściu z zakrętu, gdy do
 * hamowania jest daleko, mało tuż przed hamowaniem i mniej przy bardzo dużej prędkości, gdzie prawie nic by nie dała.
 */
export function support(e: EnergyOrder, speed: number, toBrake: number, fighting: boolean): number {
  if (e.store <= 0) return 0;
  if (e.boosting) return ENERGY.boost;
  const floor = e.last ? 0 : ENERGY.autoFloor;
  const full = clamp((e.store - floor) / ENERGY.autoRamp, 0, 1);
  const time = clamp((toBrake / Math.max(speed, 10) - ENERGY.autoUntil) / ENERGY.autoFade, 0, 1);
  const pace = 1 - (1 - ENERGY.fastShare) * clamp((speed - ENERGY.fastFrom) / ENERGY.fastOver, 0, 1);
  const rate = fighting && e.store > ENERGY.fightFrom ? ENERGY.fight : 1;
  return ENERGY.auto * full * time * pace * rate;
}

/** Ile wsparcia auto naprawdę zużyło, skoro przyspieszyło tak, a nie inaczej, i ile odzyskało z hamulców. */
export function energyUse(
  speed: number,
  acceleration: number,
  lessDrag: number,
  base: number,
  given: number,
): EnergyUse {
  const drag = resistance(speed);
  const push = (acceleration + drag - lessDrag * CAR.drag * speed * speed) * speed;
  const brakes = (-acceleration - drag) * speed;
  return {
    spent: given > 0 ? clamp(push - base, 0, given) : 0,
    gained: brakes > 0 ? Math.min(brakes * ENERGY.recovery, ENERGY.recoveryMost) : 0,
  };
}

/** Zapas po jednym kroku. Zawsze mieści się między pustą a pełną baterią. */
export const nextStore = (store: number, { spent, gained }: EnergyUse): number =>
  clamp(store + ((gained - spent) * DT) / ENERGY.capacity, 0, 1);

/** Ile pełnych impulsów mieści się w zapasie. */
export const impulses = (store: number): number => Math.floor(store / ENERGY.impulse + 1e-9);
