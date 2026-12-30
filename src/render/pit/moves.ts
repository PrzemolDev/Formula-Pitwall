/**
 * Kto z mechaników gdzie stoi i co trzyma w danej chwili postoju. Czyste obliczenia: ten sam krok wyścigu daje zawsze ten
 * sam obraz, więc po powrocie do gry albo przy innej liczbie klatek postawa ekipy się zgadza. Niczego nie rozstrzyga.
 *
 * Układ stanowiska: x do przodu auta, y w górę, z w prawo, metry od środka stojącego auta.
 */
import type { Span, Stop, WheelWork } from '../../sim/pit/crew.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { WHEELS } from '../wheels.ts';
import { noseLoose, noseSet } from './nose.ts';

export type V3 = readonly [x: number, y: number, z: number];

export type Role = 'gun' | 'off' | 'on' | 'front' | 'rear' | 'steady' | 'control' | 'newNose' | 'oldNose';

export interface Figure {
  readonly role: Role;
  readonly x: number;
  readonly z: number;
  /** Kierunek twarzy: kąt od osi x w stronę z. */
  readonly face: number;
  /** 0 stoi, 1 klęczy. */
  readonly crouch: number;
  /** Pochylenie tułowia do przodu (rad). */
  readonly lean: number;
  /** Faza biegu w radianach albo null, gdy stoi. */
  readonly stride: number | null;
  /** Lewa i prawa dłoń. */
  readonly hands: readonly [V3, V3];
}
export interface LooseWheel {
  readonly front: boolean;
  readonly side: -1 | 1;
  readonly compound: Compound;
  readonly at: V3;
  /** Numer koła w WHEELS i ile brakuje mu do ustawienia piasty: 1 przy aucie, 0 w rękach. */
  readonly wheel: number;
  readonly aligned: number;
}
/** Przód bolidu ze skrzydłem w rękach mechanika. */
export interface LooseNose {
  readonly fresh: boolean;
  /** Przesunięcie względem miejsca na aucie i obrót wokół pionu, wokół środka nosa. */
  readonly at: V3;
  readonly turn: number;
}
export interface Tool {
  /** Niski podnośnik sięga pod kadłub, gdy przód auta jest zdejmowany. */
  readonly kind: 'gun' | 'jack' | 'lowJack';
  /** Przód (przy aucie) i uchwyt. */
  readonly from: V3;
  readonly to: V3;
}
export interface CrewScene {
  readonly figures: readonly Figure[];
  readonly wheels: readonly LooseWheel[];
  readonly tools: readonly Tool[];
  readonly noses: readonly LooseNose[];
}

export interface CrewInput {
  /** Metry auta do stanowiska: dodatnie, zanim dojedzie. */
  readonly toStall: number;
  /** Z tylu metrów mechanicy wybiegają i tyle metrów przed autem są już na miejscach. */
  readonly runFrom: number;
  readonly runTo: number;
  /** Po której stronie auta są garaże i jak daleko od środka stanowiska. */
  readonly side: -1 | 1;
  readonly garage: number;
  readonly stop: Stop | null;
  /** Krok wyścigu razem z ułamkiem klatki. */
  readonly step: number;
  /** Opony zdejmowane i zakładane. */
  readonly old: Compound;
  readonly fresh: Compound;
  /** Ekipa ma przygotowany nowy przód: skrzydło jest uszkodzone i nikt nie odwołał wymiany. */
  readonly wing?: boolean;
}

const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
const ease = (t: number): number => {
  const v = clamp(t);
  return v * v * (3 - 2 * v);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mix3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const part = ([from, to]: Span, step: number): number => clamp((step - from) / Math.max(to - from, 1));
const within = ([from, to]: Span, step: number): boolean => step >= from && step < to;

/** Jak wysoko podnosi się przód i tył auta (0..1). */
export function lifts(stop: Stop | null, step: number): { front: number; rear: number } {
  if (!stop) return { front: 0, rear: 0 };
  const down = 1 - ease(part(stop.down, step));
  return { front: ease(part(stop.frontUp, step)) * down, rear: ease(part(stop.rearUp, step)) * down };
}

/** Ramię ze światłem nad przodem stanowiska: tyle metrów przed jego środkiem i na takiej wysokości. */
export const LAMP = { ahead: 4.4, up: 3.3 } as const;

/** Koło na aucie: stare do chwili zdjęcia, nowe od założenia, a pomiędzy nie ma żadnego. */
export const fitted = (w: WheelWork, step: number): 'old' | 'none' | 'new' =>
  step < w.off[0] ? 'old' : step >= w.on[1] ? 'new' : 'none';

const HUB = 0.354;
const lift = (stop: Stop | null, step: number, front: boolean): number => {
  const l = lifts(stop, step);
  return RAISED * (front ? l.front : l.rear);
};

/** Droga koła między piastą (t = 0) a rękami mechanika (t = 1): najpierw prosto w bok, potem w stronę człowieka. */
function wheelPath(i: number, along: 1 | -1, t: number, hubY: number): V3 {
  const w = WHEELS[i]!;
  const hub: V3 = [w.x, hubY, w.side * w.z];
  const out: V3 = [w.x, hubY + 0.04, w.side * (w.z + 0.42)];
  const held: V3 = [w.x + along * 0.98, 0.56, w.side * (w.z + 0.86)];
  return t < 0.4 ? mix3(hub, out, ease(t / 0.4)) : mix3(out, held, ease((t - 0.4) / 0.6));
}

/** Człowiek na swoim miejscu, zanim doliczymy dobieg i powrót do garażu. */
interface Post {
  role: Role;
  x: number;
  z: number;
  face: number;
  crouch: number;
  lean: number;
  hands: [V3, V3];
  /** Koło w rękach: idzie razem z człowiekiem. */
  carry: LooseWheel | null;
  tool: Tool | null;
  /** Kolejność wybiegania 0..1. */
  order: number;
  nose?: LooseNose;
  /** Droga przebyta podczas pracy (m), gdy człowiek właśnie idzie. */
  walked?: number | null;
}

/** Środek zdejmowanego nosa względem środka auta. */
export const NOSE: V3 = [2.2, 0.3, 0];
/** Człowiek stoi przed nosem, od strony garażu. */
const NOSE_MAN = { ahead: 0.95, side: 0.62 } as const;
/** Tak wysoko niesie się nos ponad jego miejsce na aucie. */
const CARRIED = 0.42;
/** O tyle podnośniki unoszą auto (m). */
const RAISED = 0.1;
interface Step {
  readonly at: number;
  readonly x: number;
  readonly z: number;
  readonly face: number;
  /** Uniesienie nosa. */
  readonly up: number;
}
/** Marsz po kolejnych punktach: miejsce, kierunek i przebyta droga. */
function march(steps: readonly Step[], now: number): Step & { readonly walked: number | null } {
  let walked = 0;
  for (let i = 1; i < steps.length; i++) {
    const [a, b] = [steps[i - 1]!, steps[i]!];
    const far = Math.hypot(b.x - a.x, b.z - a.z);
    if (now < b.at) {
      const t = clamp((now - a.at) / Math.max(1, b.at - a.at));
      const e = steps.length > 2 ? t : ease(t);
      const moves = far > 0.3 && t > 0;
      return {
        ...{ at: now, x: mix(a.x, b.x, e), z: mix(a.z, b.z, e), up: mix(a.up, b.up, ease(t)) },
        ...{ face: a.face + turn(a.face, b.face) * ease(t), walked: moves ? walked + far * e : null },
      };
    }
    walked += far;
  }
  return { ...steps.at(-1)!, walked: null };
}
/** Nos trzymany przed sobą: razem z człowiekiem tworzy jedną sztywną całość. */
function heldNose(fresh: boolean, { x, z, face, up }: Step, g: -1 | 1): { nose: LooseNose; hands: [V3, V3] } {
  const own = Math.atan2(-NOSE_MAN.side * g, -NOSE_MAN.ahead);
  const far = Math.hypot(NOSE_MAN.ahead, NOSE_MAN.side);
  const [cx, cz] = [x + Math.cos(face) * far, z + Math.sin(face) * far];
  const spin = face - own;
  /** Punkt nosa w układzie auta, gdy nos jest na miejscu. */
  const on = (ahead: number, y: number, side: number): V3 => [
    cx + ahead * Math.cos(spin) - side * Math.sin(spin),
    y + up,
    cz + ahead * Math.sin(spin) + side * Math.cos(spin),
  ];
  return {
    nose: { fresh, at: [cx - NOSE[0], up, cz - NOSE[2]], turn: spin },
    // jedna dłoń na czubku nosa, druga na płycie bocznej skrzydła
    hands: [on(0.55, 0.36, g * 0.02), on(0.3, 0.34, g * 0.88)],
  };
}

const toward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tz - z, tx - x);
export function crewScene(input: CrewInput): CrewScene {
  const { toStall, stop, step, side: g } = input;
  // na miejscach jeszcze przed autem, a tuż przed zatrzymaniem krok do auta
  const present = stop ? 1 : clamp((input.runFrom - toStall) / Math.max(input.runFrom - input.runTo, 1));
  const close = stop ? 1 : ease((2.6 - toStall) / 2.4);
  const gone = stop?.release != null ? (step - stop.release) / 60 : -1;
  // kara: nikt nie dotyka auta, więc ręce czekają obok
  const working = !!stop && step >= stop.service;
  const back = gone < 0 ? 0 : ease(gone / 0.45);
  const posts: Post[] = [];

  const swap = stop?.nose ?? null;
  // przód do wymiany: przy aucie zostaje miejsce dla dwóch osób z nosami. Gdy wymiany nie będzie, wszyscy wracają
  const nose = !input.wing && !swap ? 0 : stop && !swap ? 1 - ease((step - stop.at) / 30) : 1;

  WHEELS.forEach((w, i) => {
    const s = w.side;
    const job = stop?.wheels[i] ?? null;
    const hubY = HUB + lift(stop, step, w.front);
    const step1 = (1 - close) * 0.65 + back * 0.55;
    // klucz pneumatyczny: przy piaście tylko podczas odkręcania i dokręcania
    const spans = job ? [job.gunOff, job.gunOn, ...(job.retry ? [job.retry] : [])] : [];
    const on = working
      ? Math.max(0, ...spans.map(([a, b]) => Math.min(ease((step - a + 4) / 4), ease((b + 4 - step) / 4))))
      : 0;
    const busy = spans.some((x) => within(x, step));
    const reach = mix(0.62, 0.2, on) + (busy ? 0.012 * Math.sin(step * 2.1) : 0);
    const tip: V3 = [w.x, mix(hubY + 0.1, hubY, on), s * (w.z + reach)];
    const grip: V3 = [w.x, tip[1] + 0.03, tip[2] + s * 0.34];
    const ready = !!job && step >= job.done && gone < 0.5;
    const gz = s * (w.z + 1.22 + step1);
    const shift = s * (w.z + 1.22 + step1) - s * (w.z + 1.22);
    const move = (p: V3): V3 => [p[0], p[1], p[2] + shift];
    posts.push({
      role: 'gun',
      x: w.x + 0.05,
      z: gz,
      face: toward(w.x, gz, w.x, 0),
      crouch: mix(0.95, 0.35, ready ? ease((step - job!.done) / 14) : 0),
      lean: 0.5,
      hands: ready
        ? [move(grip), [w.x + 0.12, 1.85, gz]]
        : [move([grip[0] - 0.05, grip[1] - 0.05, grip[2]]), move([grip[0] + 0.06, grip[1] + 0.02, grip[2] - s * 0.16])],
      carry: null,
      tool: { kind: 'gun', from: move(tip), to: move(grip) },
      order: 0.1 + i * 0.05,
    });

    for (const role of ['off', 'on'] as const) {
      const along = role === 'off' ? -1 : 1;
      // t: 0 koło na piaście, 1 w rękach mechanika
      const t = !job || !working ? 1 : role === 'off' ? part(job.off, step) : 1 - part(job.on, step);
      const holds = role === 'off' ? !!job && step >= job.off[0] : !job || step < job.on[1];
      const at = wheelPath(i, along, holds ? t : 0, hubY);
      const aligned = stop ? 1 - ease(t / 0.8) : 0;
      // bez koła w rękach: krok do piasty tuż przed zdjęciem i krok w tył zaraz po założeniu
      const off = holds ? 0 : !job ? 1 : ease((role === 'off' ? job.off[0] - step : step - job.on[1]) / 16);
      // przy wymianie przodu mechanik od przedniego koła schodzi z drogi ludziom z nosem
      const aside = !holds && role === 'on' && w.front && swap ? ease((step - job!.on[1]) / 28) : 0;
      const px = w.x + along * mix(mix(0.92, 1.5, holds ? t : off * (role === 'on' ? 0.35 : 0.2)), 0.42, aside);
      const pz = s * (w.z + mix(mix(0.72, 1.12, holds ? t : off * 0.6), 1.85, aside) + step1);
      const held: V3 = [at[0], at[1], at[2] + s * step1];
      const face = toward(px, pz, held[0], held[2]);
      const idle: V3 = [px + Math.cos(face) * 0.42, 0.62, pz + Math.sin(face) * 0.42];
      const c = mix3(held, idle, off);
      const spread = mix(0.33, 0.2, off);
      const across: V3 = [-Math.sin(face) * spread, 0, Math.cos(face) * spread];
      const fresh = role === 'on';
      posts.push({
        role,
        x: px,
        z: pz,
        face,
        crouch: holds ? mix(0.62, 0.25, t) : mix(0.62, 0.4, off),
        lean: holds ? mix(0.75, 0.42, t) : mix(0.75, 0.5, off),
        hands: [
          [c[0] - across[0], c[1], c[2] - across[2]],
          [c[0] + across[0], c[1], c[2] + across[2]],
        ],
        carry: holds
          ? { front: w.front, side: s, compound: fresh ? input.fresh : input.old, at: held, wheel: i, aligned }
          : null,
        tool: null,
        order: (fresh ? 0 : 0.2) + i * 0.05,
      });
    }
  });

  const l = lifts(stop, step);
  {
    // przedni podnośnik czeka na osi, a po opuszczeniu auta schodzi w stronę garażu
    const away = stop ? ease((step - stop.down[0] - 4) / 42) : 0;
    // spod kadłuba trzeba go najpierw wyciągnąć do przodu
    const aside = nose ? ease((step - (stop?.down[0] ?? Infinity) - 24) / 46) : away;
    const x = 4.15 + away * 0.25 + nose * 0.3;
    const z = g * aside * Math.min(2.5, input.garage - 0.9);
    const reach = mix(2.75, 1.72, nose * (1 - away));
    const handle = 3.72 + away * 0.25 + nose * 0.3;
    posts.push({
      role: 'front',
      x,
      z,
      face: Math.PI,
      crouch: mix(0.2, 0.45, l.front),
      lean: mix(0.25, 0.6, l.front),
      hands: [
        [handle, mix(1.0, 0.62, l.front), z - 0.2],
        [handle, mix(1.0, 0.62, l.front), z + 0.2],
      ],
      carry: null,
      tool: {
        kind: nose > 0.5 ? 'lowJack' : 'jack',
        from: [mix(reach, 3.1, away), 0.1 + l.front * 0.1, z],
        to: [handle, mix(1.0, 0.62, l.front), z],
      },
      order: 0.05,
    });
  }
  {
    // tylny wchodzi na oś dopiero za autem
    const inn = stop ? 0.9 + 0.1 * ease((step - stop.at) / 14) : ease((3.4 - toStall) / 3.2) * 0.9;
    const z = g * 2.6 * (1 - inn) + g * back * 1.4;
    const tail = -2.72 - (1 - inn) * 0.5 - back * 0.5;
    posts.push({
      role: 'rear',
      x: tail - 1.42,
      z,
      face: 0,
      crouch: mix(0.2, 0.45, l.rear),
      lean: mix(0.25, 0.6, l.rear),
      hands: [
        [tail - 1.0, mix(1.0, 0.62, l.rear), z - 0.2],
        [tail - 1.0, mix(1.0, 0.62, l.rear), z + 0.2],
      ],
      carry: null,
      tool: { kind: 'jack', from: [tail, 0.1 + l.rear * 0.1, z], to: [tail - 1.0, mix(1.0, 0.62, l.rear), z] },
      order: 0.3,
    });
  }
  for (const s of [-1, 1] as const) {
    // dwie osoby trzymają uniesione auto po bokach kokpitu
    const hold = working && gone < 0 ? 1 : 0;
    const z = s * (1.36 + (1 - close) * 0.8 + back * 0.7);
    posts.push({
      role: 'steady',
      x: -0.32,
      z,
      face: toward(-0.32, z, -0.32, 0),
      crouch: 0.3,
      lean: 0.55,
      hands: [
        [-0.55, 0.72, s * mix(Math.abs(z) - 0.42, 0.78, hold)],
        [-0.08, 0.72, s * mix(Math.abs(z) - 0.42, 0.78, hold)],
      ],
      carry: null,
      tool: null,
      order: 0.35,
    });
  }
  {
    // kontroler patrzy na ruch w alei: ręka w górze znaczy stój, opuszczona do przodu znaczy jedź
    const z = g * mix(Math.min(3.45, input.garage - 0.55), 1.7, nose);
    const x = mix(4.3, 7.7, nose);
    const go = gone >= 0 && gone < 1.2;
    posts.push({
      role: 'control',
      x,
      z,
      face: toward(x, z, 0.5, -g * 2.5),
      crouch: 0,
      lean: 0.05,
      hands: [go ? [x + 0.6, 1.25, z - g * 0.35] : [x - 0.15, 2.02, z - g * 0.25], [x - 0.1, 0.95, z + g * 0.2]],
      carry: null,
      tool: null,
      order: 0.15,
    });
  }
  if (input.wing || swap) posts.push(...nosePeople(input, close));
  return settle(posts, input, present, gone);
}

/** Dwie osoby od przodu: jedna zabiera stary nos do garażu, druga czeka z nowym i go zakłada. */
function nosePeople(input: CrewInput, close: number): Post[] {
  const { stop, step, side: g } = input;
  const swap = stop?.nose ?? null;
  const own = Math.atan2(-NOSE_MAN.side * g, -NOSE_MAN.ahead);
  const out = (g * Math.PI) / 2;
  const [x, z] = [NOSE[0] + NOSE_MAN.ahead, NOSE_MAN.side * g];
  const calm = { carry: null, tool: null, order: 0.05 } as const;
  const people: Post[] = [];

  const wait: Step = { at: 0, x: 6.3, z: g * Math.min(2.9, input.garage - 1.1), face: Math.PI, up: CARRIED };
  if (swap && step >= noseSet(swap)) {
    // mocuje nos i ustawia klapy, a potem robi miejsce autu
    const done = swap.on[1];
    const back = march(
      [
        { at: done, x, z, face: own, up: 0 },
        { at: done + 26, x: 4.3, z: g * 1.5, face: own, up: 0 },
        { at: done + 62, x: 5.9, z: wait.z, face: own, up: 0 },
      ],
      step,
    );
    const { hands } = heldNose(true, { ...back, up: RAISED }, g);
    const busy = step < done ? 1 : 0;
    const free = ease((step - done) / 20);
    // dłonie pracują przy mocowaniach: raz bliżej kadłuba, raz przy klapie skrzydła
    const work = busy * 0.09 * Math.sin((step - noseSet(swap)) * 0.33);
    const rest = (k: number): V3 => [
      back.x + Math.cos(back.face) * 0.3 - Math.sin(back.face) * k,
      0.95,
      back.z + Math.sin(back.face) * 0.3 + Math.cos(back.face) * k,
    ];
    people.push({
      ...{ role: 'newNose', x: back.x, z: back.z, face: back.face, ...calm },
      ...{ crouch: mix(mix(0.55, 0.8, ease((step - noseSet(swap)) / 20)), 0.1, free), lean: mix(0.75, 0.1, free) },
      hands: [
        mix3([hands[0][0] - 0.25 + work, hands[0][1] + 0.05, hands[0][2]], rest(-g * 0.22), free),
        mix3([hands[1][0], hands[1][1] + Math.abs(work), hands[1][2] - work], rest(g * 0.22), free),
      ],
      walked: back.walked,
    });
  } else {
    const at = swap
      ? march(
          [
            { ...wait, at: swap.on[0] + 4 },
            { ...wait, at: swap.on[0] + 0.46 * (noseSet(swap) - swap.on[0]), x: 4.75, z: g * 1.25 },
            { at: noseSet(swap) - 22, x: x + 0.5, z: z + g * 0.06, face: own, up: CARRIED * 0.8 },
            { at: noseSet(swap), x, z, face: own, up: RAISED },
          ],
          step,
        )
      : { ...wait, walked: null };
    const low = clamp((at.up - RAISED) / (CARRIED - RAISED));
    people.push({
      ...{ role: 'newNose', x: at.x, z: at.z, face: at.face, ...calm },
      ...{ crouch: mix(0.55, 0.12, low), lean: mix(0.75, 0.3, low), walked: at.walked },
      ...heldNose(true, at, g),
    });
  }

  const loose = swap ? noseLoose(swap) : Infinity;
  const door = g * (input.garage + 1.9);
  const path: Step[] = [
    { at: loose, x, z, face: own, up: RAISED },
    { at: loose + 18, x: x + 0.5, z: z + g * 0.08, face: own, up: CARRIED * 0.7 },
    { at: loose + 54, x: 4.15, z: g * 1.6, face: own, up: CARRIED },
    { at: loose + 88, x: 4.0, z: g * 2.3, face: out, up: CARRIED },
  ];
  path.push({ at: loose + 88 + (Math.abs(door - path[3]!.z) / 2.4) * 60, x: 3.8, z: door, face: out, up: CARRIED });
  // z nosem w garażu: dalej już go nie widać
  if (step >= path.at(-1)!.at) return people;
  if (step >= loose) {
    const at = march(path, step);
    const low = clamp((at.up - RAISED) / (CARRIED - RAISED));
    people.push({
      ...{ role: 'oldNose', x: at.x, z: at.z, face: at.face, ...calm },
      ...{ crouch: mix(0.55, 0.12, low), lean: mix(0.75, 0.3, low), walked: at.walked },
      ...heldNose(false, at, g),
    });
    return people;
  }
  // przed autem robi miejsce, a po zatrzymaniu od razu klęka przy mocowaniach
  const away = 1 - close;
  const spot = { x: x + 0.55 * away, z: z + g * 1.1 * away };
  const kneel = swap ? ease((step - swap.off[0] + 14) / 14) : 0;
  const back = 1 - kneel;
  const at = { x: spot.x + 0.35 * back, z: spot.z + g * 0.55 * back, face: own };
  const { hands } = heldNose(false, { at: 0, x, z, face: own, up: RAISED * lifts(stop, step).front }, g);
  const work = kneel * 0.08 * Math.sin(step * 0.31);
  const idle = (k: number): V3 => [
    at.x + Math.cos(own) * 0.36 - Math.sin(own) * k,
    0.8,
    at.z + Math.sin(own) * 0.36 + Math.cos(own) * k,
  ];
  people.push({
    ...{ role: 'oldNose', ...at, ...calm },
    ...{ crouch: mix(0.3, 0.55, kneel), lean: mix(0.4, 0.75, kneel) },
    hands: [
      mix3(idle(-g * 0.2), [hands[0][0] - 0.2 + work, hands[0][1], hands[0][2]], kneel),
      mix3(idle(g * 0.2), [hands[1][0], hands[1][1] + Math.abs(work), hands[1][2]], kneel),
    ],
  });
  return people;
}

/** Dolicza bieg z garażu na miejsca i powrót po wypuszczeniu auta. */
function settle(posts: readonly Post[], input: CrewInput, present: number, gone: number): CrewScene {
  const figures: Figure[] = [];
  const wheels: LooseWheel[] = [];
  const tools: Tool[] = [];
  const noses: LooseNose[] = [];
  for (const p of posts) {
    const door: readonly [number, number] = [p.x * 0.55, input.side * (input.garage + 1.6)];
    const far = Math.hypot(p.x - door[0], p.z - door[1]);
    // po drugiej stronie auta trzeba poczekać, aż odjedzie
    const wait = p.z * input.side < 0 ? 1.5 : 0.9;
    const leaving = gone > wait + p.order;
    const t = leaving ? 1 - clamp((gone - wait - p.order) / (far / 2.6)) : clamp(present * 1.4 - p.order);
    if (t <= 0) continue;
    const eased = leaving ? t : ease(t);
    const [x, z] = [mix(door[0], p.x, eased), mix(door[1], p.z, eased)];
    const moving = t < 1;
    const [dx, dz] = [x - p.x, z - p.z];
    const carried = (v: V3): V3 => [v[0] + dx, v[1], v[2] + dz];
    const walk = leaving ? toward(p.x, p.z, door[0], door[1]) : toward(door[0], door[1], p.x, p.z);
    const settled = moving ? (leaving ? clamp((1 - t) * 6) : clamp((1 - t) * 4)) : 0;
    const face = p.face + turn(p.face, walk) * settled;
    const spin = (v: V3): V3 => {
      // przedmiot w rękach obraca się razem z człowiekiem
      const a = face - p.face;
      const [ox, oz] = [v[0] - x, v[2] - z];
      return [x + ox * Math.cos(a) - oz * Math.sin(a), v[1], z + ox * Math.sin(a) + oz * Math.cos(a)];
    };
    const place = (v: V3): V3 => (settled ? spin(carried(v)) : carried(v));
    figures.push({
      role: p.role,
      x,
      z,
      face,
      crouch: mix(p.crouch, 0.08, settled),
      lean: mix(p.lean, 0.22, settled),
      stride: moving ? eased * far * 2.6 : p.walked == null ? null : p.walked * 2.6,
      hands: [place(p.hands[0]), place(p.hands[1])],
    });
    if (p.carry) wheels.push({ ...p.carry, at: place(p.carry.at) });
    if (p.nose) {
      const c = place([p.nose.at[0] + NOSE[0], p.nose.at[1], p.nose.at[2] + NOSE[2]]);
      noses.push({ ...p.nose, at: [c[0] - NOSE[0], c[1], c[2] - NOSE[2]], turn: p.nose.turn + (face - p.face) });
    }
    if (p.tool) tools.push({ ...p.tool, from: place(p.tool.from), to: place(p.tool.to) });
  }
  return { figures, wheels, tools, noses };
}

const turn = (from: number, to: number): number => {
  const d = (to - from) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d;
};
