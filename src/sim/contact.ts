/**
 * Zderzenia: rozsuwa auta, które weszłyby na siebie, i oddaje pęd. Działa na położeniach wyliczonych w tym kroku,
 * zanim trafią do wyścigu, więc żadne auto ani razu nie przejedzie przez inne. O sile decyduje wyłącznie
 * prędkość i kierunek zbliżania. Nic nie jest losowane.
 */
import { CAR, CONTACT, DT } from './params.ts';
import { around } from './seen.ts';

export interface Body {
  distance: number;
  lateral: number;
  lateralSpeed: number;
  speed: number;
  acceleration: number;
}

/** 1: otarcie, 2: uderzenie, 3: mocne uderzenie. */
export type Level = 1 | 2 | 3;

export interface Touch {
  /** Auto, które uderzyło: z tyłu przy najechaniu, a z boku to, które mocniej ruszyło w stronę drugiego. */
  readonly striker: number;
  readonly struck: number;
  /** true: najechanie na tył, false: uderzenie bokiem. */
  readonly rear: boolean;
  /** Prędkość zbliżania się w chwili dotknięcia (m/s). */
  readonly closing: number;
  readonly level: Level;
  /** Strona, z której auto uderzone dostało cios: -1 z lewej, 1 z prawej. */
  readonly from: -1 | 1;
}

/** Luz zostawiany między nadwoziami, żeby zaokrąglenia nie dały kontaktu w następnym kroku. */
const SLACK = 1e-6;
/** Zwykle wystarcza jedna runda. W ciasnej kolejce 22 aut rozsuwanie zbiega się w kilkunastu. */
const ROUNDS = 80;

export function levelOf(rear: boolean, closing: number): Level {
  const [hit, heavy] = rear ? CONTACT.rear : CONTACT.side;
  return closing >= heavy ? 3 : closing >= hit ? 2 : 1;
}

/**
 * before: położenia z początku kroku, moves: wyliczone na jego koniec (zmieniane na miejscu).
 * order: numery aut w kolejności identyfikatorów, żeby wynik nie zależał od miejsca w tablicy.
 */
export function resolveContacts(
  before: readonly Readonly<Body>[],
  moves: readonly Body[],
  order: readonly number[],
  length: number,
  /** Jak daleko od osi toru może być środek auta w tym miejscu, z lewej (-1) i z prawej (1). */
  wall: (distance: number, side: -1 | 1) => number,
): Touch[] {
  const touches = new Map<number, Touch>();
  for (let round = 0; round < ROUNDS; round++) {
    let found = false;
    for (let p = 0; p < order.length; p++)
      for (let q = p + 1; q < order.length; q++) {
        const i = order[p]!;
        const j = order[q]!;
        const gap = around(moves[i]!.distance, moves[j]!.distance, length);
        if (gap >= CAR.length || gap <= -CAR.length) continue;
        const side = moves[j]!.lateral - moves[i]!.lateral;
        if (side >= CAR.width || side <= -CAR.width) continue;
        found = true;
        const touch = separate(before, moves, i, j, gap, side, length, wall);
        const key = i * 1000 + j;
        const known = touches.get(key);
        if (!known || touch.closing > known.closing) touches.set(key, touch);
      }
    if (!found) break;
  }
  return [...touches.values()];
}

/** Co jest z boku toru: jak daleko może wyjechać środek auta i czy stoi tam banda. */
export interface Edge {
  readonly limit: (distance: number, side: -1 | 1) => number;
  readonly open: (distance: number, side: -1 | 1) => boolean;
}

/**
 * Banda: auto nie wyjedzie dalej niż do niej. Zwraca prędkość uderzenia (m/s), a 0, gdy auto jej nie dotyka. Liczy się
 * prędkość prostopadła do bandy, więc banda ustawiona skosem do kierunku jazdy boli mocniej. Uderzenie zabiera część
 * prędkości i odbija. Prawie stojącego auta banda nie hamuje, bo zwężające się pobocze trzymałoby je w miejscu: każdy krok
 * naprzód byłby nowym uderzeniem. Gdzie bandy nie ma, auto samo wytraca prędkość w bok i zatrzymuje się bez uderzenia.
 */
export function stopAtWall(body: Body, { limit: far, open }: Edge): number {
  const side = body.lateral < 0 ? -1 : 1;
  const limit = far(body.distance, side);
  const room = limit - body.lateral * side;
  if (open(body.distance, side)) {
    const most = Math.sqrt(2 * CONTACT.verge * Math.max(room, 0));
    if (body.lateralSpeed * side > most) body.lateralSpeed = side * most;
    // tam, gdzie wolne miejsce się zwęża, auto wraca stopniowo
    if (room < 0) body.lateral = side * Math.max(limit, body.lateral * side - CONTACT.back * DT);
    return 0;
  }
  if (room >= 0) return 0;
  body.lateral = side * limit;
  const closing = (far(body.distance - body.speed * DT, side) - limit) / DT;
  const hit = Math.max(0, Math.min(body.lateralSpeed * side + Math.max(closing, 0), CONTACT.hitMost));
  body.speed = Math.max(Math.min(body.speed, CONTACT.wallCrawl), body.speed - hit * CONTACT.wallLoss);
  if (hit > 0) body.lateralSpeed = -side * hit * CONTACT.wallBounce;
  return hit;
}

function separate(
  before: readonly Readonly<Body>[],
  moves: readonly Body[],
  i: number,
  j: number,
  gap: number,
  side: number,
  length: number,
  wall: (distance: number, side: -1 | 1) => number,
): Touch {
  const a = moves[i]!;
  const b = moves[j]!;
  const gapBefore = around(before[i]!.distance, before[j]!.distance, length);
  const sideBefore = before[j]!.lateral - before[i]!.lateral;
  const wasBeside = Math.abs(gapBefore) < CAR.length;
  const wasInLine = Math.abs(sideBefore) < CAR.width;
  const deepAlong = CAR.length - Math.abs(gap);
  const deepAcross = CAR.width - Math.abs(side);
  // kierunek wynika z tego, w którą stronę auta były jeszcze rozdzielone; przy rogu liczy się płytsze zachodzenie
  const rear = wasBeside === wasInLine ? deepAlong < deepAcross : wasInLine;
  const from: -1 | 1 = side > 0 ? -1 : 1;
  if (rear) {
    const ahead = gapBefore === 0 ? gap > 0 : gapBefore > 0;
    const [back, front] = ahead ? [a, b] : [b, a];
    const push = (ahead ? CAR.length - gap : CAR.length + gap) / 2 + SLACK;
    back.distance -= push;
    front.distance += push;
    const closing = Math.max(0, back.speed - front.speed);
    const change = ((1 + CONTACT.bounce) / 2) * closing;
    back.speed = Math.max(0, back.speed - change);
    front.speed += change;
    if (back.acceleration > front.acceleration) back.acceleration = front.acceleration;
    const [striker, struck] = ahead ? [i, j] : [j, i];
    return { striker, struck, rear, closing, level: levelOf(true, closing), from: ahead ? from : (-from as -1 | 1) };
  }
  const right = sideBefore === 0 ? side >= 0 : sideBefore > 0;
  const [l, r] = right ? [a, b] : [b, a];
  const push = CAR.width - (right ? side : -side) + 2 * SLACK;
  // przy barierze ustępuje tylko drugie auto
  const roomLeft = Math.max(0, l.lateral + wall(l.distance, -1));
  const roomRight = Math.max(0, wall(r.distance, 1) - r.lateral);
  const goLeft = Math.min(roomLeft, Math.max(push / 2, push - roomRight));
  l.lateral -= goLeft;
  r.lateral += push - goLeft;
  const closing = Math.max(0, l.lateralSpeed - r.lateralSpeed);
  const leftPushes = l.lateralSpeed + r.lateralSpeed >= 0;
  const middle = (l.lateralSpeed + r.lateralSpeed) / 2;
  const away = Math.max((CONTACT.bounce * closing) / 2, 0.15);
  l.lateralSpeed = Math.min(l.lateralSpeed, middle - away);
  r.lateralSpeed = Math.max(r.lateralSpeed, middle + away);
  const leftIndex = right ? i : j;
  const rightIndex = right ? j : i;
  return {
    striker: leftPushes ? leftIndex : rightIndex,
    struck: leftPushes ? rightIndex : leftIndex,
    rear,
    closing,
    level: levelOf(false, closing),
    from: leftPushes ? -1 : 1,
  };
}
