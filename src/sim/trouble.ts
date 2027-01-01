/**
 * Auto, nad którym kierowca chwilowo nie panuje: wyjazd poza linię jazdy albo obrót. Ruch wynika z prędkości
 * w chwili zdarzenia, a powrót na tor z tego, czy nikt nie nadjeżdża. Potem auto znów prowadzi zwykły kierowca.
 */
import { zoneAhead } from './corners.ts';
import { clamp } from './motion.ts';
import { BURST, CAR, CRASH, DT, TROUBLE } from './params.ts';
import { brakeLimit, profileSpeed, resistance, type SpeedProfile } from './profile.ts';
import type { Move } from './queue.ts';
import { around, type Seen } from './seen.ts';
import { halfAt, sample, wallAt, type Track } from './track.ts';

export interface Trouble {
  readonly kind: 'wide' | 'spin';
  /**
   * late: kierowca sam zahamował za późno, slide: nie opanował uślizgu, contact: skutek uderzenia, burst: pękła opona,
   * crash: wypadek ze scenariusza.
   */
  readonly cause: 'late' | 'slide' | 'contact' | 'burst' | 'crash';
  readonly since: number;
  /** Strona, na którą wyjeżdża. */
  readonly side: -1 | 1;
  /** Położenie w bok na początku: tam jeszcze przez chwilę widzą to auto inni. */
  readonly from: number;
  /** Prędkość na początku. */
  readonly entry: number;
  /** Przyspieszenie, z którym wynosi auto na zewnątrz (m/s²), a po pęknięciu opony i w obrocie z uślizgu część prędkości uciekająca w bok. */
  readonly push: number;
  /** Strefa, w której się zaczęło: przez ściętą szykanę auto przejeżdża całe pobocze. */
  readonly zone: number;
  /** Kto był z przodu, gdy kierowca się przeliczył: tym autom trzeba oddać pozycję zdobytą poza torem. */
  readonly ahead: readonly string[];
  /** Obrót nadwozia w radianach, dodatni w prawo. */
  readonly yaw: number;
  /** Chwila, od której obrócone auto ustawia się przodem do jazdy, albo null. */
  readonly turning: number | null;
  /** Jak duża była pomyłka kierowcy (0..1): po większej dłużej zbiera się na poboczu. */
  readonly rough?: number;
  /** Tylko rozbite auto: obraca się do końca, aż stanie prawie wzdłuż bariery, a nie nosem w niej. */
  readonly rest?: Rest;
}

/** Obrót w chwili uderzenia i na końcu (rad, bez znaku) i prędkość, przy której się zaczął. */
interface Rest {
  readonly from: number;
  readonly to: number;
  readonly speed: number;
}

const PI2 = 6.283185307179586;
/** Pod takim kątem do pełnego obrotu auto się zatrzymuje. */
const REST = 1.9;
/** Rozbite auto staje pod takim kątem do bariery. */
const ASKEW = 0.22;

/** Najbliższe ustawienie wzdłuż bariery w tym kierunku, w którym auto już się obraca. */
export function restOf(yaw: number, speed: number): Rest {
  const from = Math.abs(yaw);
  return { from, to: from < PI2 / 2 - ASKEW ? PI2 / 2 - ASKEW : PI2 - ASKEW, speed };
}

/** Tyle miejsca w poprzek toru zajmuje obrócone auto: od jego środka do najdalszego narożnika (m). */
export function halfAcross(yaw: number): number {
  // kąt sprowadzony do ćwiartki, bo liczy się tylko wielkość sinusa i cosinusa
  const half = Math.abs(yaw) % (PI2 / 2);
  const angle = Math.min(half, PI2 / 2 - half);
  return (CAR.length * sine(angle) + CAR.width * sine(PI2 / 4 - angle)) / 2;
}

/** Sinus kąta od 0 do 90 stopni z szeregu Taylora: ostatni bit Math.sin zależy od przeglądarki. */
function sine(x: number): number {
  const q = x * x;
  return x * (1 - (q / 6) * (1 - (q / 20) * (1 - (q / 42) * (1 - (q / 72) * (1 - (q / 110) * (1 - q / 156))))));
}

/** Wolne pobocze jest po stronie, po której auto już jedzie; tylko ze środka toru decyduje kierunek uderzenia. */
export function escapeSide(lateral: number, pushed: -1 | 1): -1 | 1 {
  return lateral > 2 ? 1 : lateral < -2 ? -1 : pushed;
}

/** Czy powrót na tor nie zmusi nikogo do hamowania. waited: ile sekund auto już czeka. */
export function mayRejoin(me: Seen, seen: readonly Seen[], length: number, waited: number): boolean {
  return seen.every((o) => {
    if (o.driverId === me.driverId) return true;
    const gap = around(me.distance, o.distance, length);
    if (gap > CAR.length + 3 || gap < -400) return true;
    // kto sam stoi albo toczy się z tyłu, ten czeka na to auto
    if (o.speed < 5 && gap < 0) return true;
    // na wysokości tego auta nikt nie może jechać po tej samej stronie toru
    if (gap > -CAR.length - 3) return Math.abs(o.lateral - me.lateral) > 6.5;
    const faster = Math.max(o.speed - me.speed, 0);
    if (faster < 0.5) return gap < -14;
    const need = 1.2 + clamp(faster / 20, 0, 2.6);
    return (-gap - CAR.length) / faster > (waited > TROUBLE.patience ? need * 0.5 : need);
  });
}

export interface Recovery {
  readonly move: Move;
  /** null: kierowca znów panuje nad autem i wraca na tor. */
  readonly trouble: Trouble | null;
}

export function recover(
  track: Track,
  me: Seen,
  seen: readonly Seen[],
  t: Trouble,
  profile: SpeedProfile,
  endTime: number,
  /** Auto jest rozbite: zatrzymuje się i już nie wraca. */
  wrecked = false,
): Recovery {
  const { speed: v, distance: s, lateral, lateralSpeed } = me;
  const age = endTime - t.since;
  const spin = t.kind === 'spin';
  // rozbite auto już się nie odwraca, nawet gdy uderzenie zastało je w połowie powrotu na tor
  let turning = wrecked ? null : t.turning;
  // kierowca widzi barierę także kawałek przed sobą i zostawia do niej zapas
  const wall = Math.min(wallAt(track, s, t.side), wallAt(track, s + v * TROUBLE.wallLook, t.side)) - TROUBLE.wallGap;
  const target = t.side * Math.min(halfAt(track, s) + (spin ? TROUBLE.spinOut : TROUBLE.wideOut), wall);

  // 1. w bok: najpierw wynosi z siłą zależną od błędu, a przed celem kierowca już hamuje ten ruch
  const far = target - lateral;
  const fastest = Math.min(TROUBLE.lateralSpeed, v * 0.35);
  const wantedRate = clamp(far * 2, -fastest, fastest);
  const outward = far * t.side > 0;
  const crash = t.cause === 'crash';
  const loose =
    (t.cause === 'burst' || (t.cause === 'slide' && t.push > 0) || crash) && turning === null && v > TROUBLE.spinSpeed;
  let rate =
    lateralSpeed +
    clamp((wantedRate - lateralSpeed) * 6, outward ? -14 : -9, outward ? 14 : 9) * DT * share(t, outward);

  // auto z pękniętą oponą nie słucha kierowcy: leci dalej tam, gdzie ruszyło, aż zwolni albo zatrzyma je bariera
  if (loose) {
    const away = crash && t.push > 0 ? Math.max(t.push * v, CRASH.sideways) : t.push * v;
    rate = lateralSpeed + clamp((t.side * away - lateralSpeed) * 6, -BURST.push, BURST.push) * DT;
  }
  // rozbite auto odbija się od bariery i staje przed nią
  if (t.rest) {
    rate = lateralSpeed - clamp(lateralSpeed, -CRASH.settle * DT, CRASH.settle * DT);
    // na wąskiej ulicy, gdy już ustawia się wzdłuż bandy, sunie tuż przy niej, żeby zostawić miejsce innym
    const near = lateral < 0 ? -1 : 1;
    const limit = wallAt(track, s, near) - halfAcross(t.yaw) + halfAcross(0) - CRASH.beside;
    if (limit < halfAt(track, s) && v < t.rest.speed * CRASH.along && lateral * near < limit)
      rate = lateralSpeed + clamp(near * CRASH.drift - lateralSpeed, -CRASH.pull * DT, CRASH.pull * DT);
  }

  // 2. wzdłuż toru
  let yaw = t.yaw;
  let wanted: number;
  let done = false;
  if (spin) {
    if (v > TROUBLE.spinSpeed && turning === null) {
      wanted = loose ? -(BURST.slide + BURST.slideAero * v * v) : -(TROUBLE.slide + TROUBLE.slideAero * v * v);
      // w scenariuszu bariera zawsze jest na końcu tej drogi
      if (crash && t.push > 0) wanted = Math.max(wanted, (CRASH.carries - v) * 3);
      const lost = clamp((t.entry - v) / Math.max(t.entry - TROUBLE.spinSpeed, 1), 0, 1);
      yaw = t.side * (PI2 - REST) * lost * (2 - lost);
    } else if (turning === null) {
      // najpierw stacza się poza tor, żeby nie blokować drogi, a dopiero tam staje
      wanted = Math.abs(far) > 0.6 && !wrecked ? (TROUBLE.spinSpeed - v) * 3 : -8;
      if (!wrecked && mayRejoin(me, seen, track.length, age)) turning = endTime;
    } else {
      const part = clamp((endTime - turning) / TROUBLE.turnTime, 0, 1);
      wanted = (4 - v) * 3;
      const from = PI2 - REST;
      yaw = t.side * (from + (PI2 - from) * part * part * (3 - 2 * part));
      done = part >= 1;
    }
    if (t.rest) {
      const lost = clamp(1 - v / Math.max(t.rest.speed, 1), 0, 1);
      yaw = t.side * (t.rest.from + (t.rest.to - t.rest.from) * lost * (2 - lost));
    }
  } else {
    const top = profileSpeed(track, profile, s + v * 0.15) * TROUBLE.widePace * (1 - TROUBLE.rough * (t.rough ?? 0));
    wanted = clamp((top - v) * 5, -(TROUBLE.wideBrake * brakeLimit(v) * me.grip + resistance(v)), 4);
    const chicane = track.corners.find((c) => c.name === zoneAhead(track, s).zone.name)!.turns.length > 1;
    const through = t.cause === 'contact' || !chicane || zoneAhead(track, s).index !== t.zone;
    done = through && age > TROUBLE.wideTime && mayRejoin(me, seen, track.length, age);
  }
  const step = CAR.brakeRate * DT;
  const acceleration = clamp(wanted, me.acceleration - step, me.acceleration + step);
  const next = Math.max(0, v + acceleration * DT);
  const moved = ((v + next) / 2) * DT;
  const distance = s + moved / clamp(1 - sample(track, track.curvature, s) * lateral, 0.6, 1.5);
  const still = next < 0.5;
  return {
    move: {
      distance,
      lateral: still ? lateral : lateral + rate * DT,
      lateralSpeed: still ? 0 : rate,
      speed: next,
      acceleration: next === 0 ? 0 : acceleration,
      held: false,
      heldAt: -Infinity,
      bend: Math.abs(sample(track, track.curvature, s)),
    },
    trouble: done && !wrecked ? null : { ...t, yaw, turning },
  };
}

const share = (t: Trouble, outward: boolean): number => (outward ? Math.min(1, t.push / 14) : 1);
