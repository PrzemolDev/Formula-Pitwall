/**
 * Co pokazuje HUD: czyste funkcje, które z migawki gry robią małe obiekty dla paneli. Niczego nie rozstrzygają i nie
 * zdradzają poleceń ani planów rywali: o rywalu mówią tylko to, co widać z zewnątrz.
 */
import type { Answer, CarRow, Snapshot } from '../../app/game.ts';
import { keyName as nameOfKey } from '../../app/keys.ts';
import type { DamageView } from '../../app/damage-view.ts';
import { alone } from '../../app/notices.ts';
import type { PitLive, PitView, WheelStatus } from '../../app/pit-view.ts';
import type { Trend } from '../../app/trend.ts';
import type { OrderKey } from '../../net/session.ts';
import { FIA } from '../../rules/fia2025.ts';
import type { PassKind } from '../../rules/stewards.ts';
import type { DrsStatus } from '../../sim/drs.ts';
import type { Tempo } from '../../sim/params.ts';
import { compoundName, compoundNote } from '../../sim/pit/names.ts';
import type { Outlook } from '../../sim/pit/plan.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { SAFETY_CAR_ID } from '../../sim/seen.ts';
import { driver } from '../../sim/setup.ts';
import { nowText, outlookText } from '../weather.ts';
import { clock, FEEL_NAME, gapText, kmh } from '../format.ts';
import type { IconName, Livery } from './icons.tsx';

/** Klawisz na przycisku ma miejsce na dwa znaki, więc długie nazwy zastępuje znak z klawiatury. */
const CAPS: Readonly<Record<string, string>> = { Spacja: '␣', Enter: '↵' };
export const keyCap = (code: string): string => {
  const name = nameOfKey(code) ?? '';
  return CAPS[name] ?? name.replace('Num ', 'N');
};
export const pl = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
/** Ten kierowca już nie jedzie: minął metę albo rozbił auto. */
export const done = (r: CarRow): boolean => r.finishTime !== null || r.out !== null;
export const mine = (s: Snapshot): CarRow => s.rows.find((r) => r.id === s.me)!;
const codeOf = (s: Snapshot, id: string | null): string => (id ? (s.people[id]?.code ?? '') : '');
const liveryOf = (s: Snapshot, id: string): Livery => ({
  team: driver(id).team,
  color: s.people[id]!.look.c1,
  name: s.people[id]!.team,
});
const neutral = (s: Snapshot): 'vsc' | 'sc' | null => (s.control && s.control.kind !== 'green' ? s.control.kind : null);

// ---- tabela ----
export interface TowerRow {
  readonly id: string;
  readonly position: number;
  readonly name: string;
  readonly code: string;
  readonly number: number;
  readonly livery: Livery;
  readonly me: boolean;
  readonly watched: boolean;
  /** Odstęp albo słowo zamiast niego. */
  readonly gap: string;
  readonly word: boolean;
  readonly penalty: number;
  readonly tyre: Compound | null;
  readonly dead: boolean;
  /** Szczegóły po rozwinięciu wiersza. */
  readonly age: number;
  readonly stops: number;
  /** Przed tym wierszem skrót pominął kilka aut. */
  readonly skipped: boolean;
}
/** Tyle wierszy ma skrót tabeli. */
export const SHORT_TABLE = 5;
/** Skrót tabeli: lider, gracz, oglądany rywal i najbliżsi sąsiedzi gracza, w kolejności z wyścigu. */
export function shortTable<T extends { readonly id: string }>(
  rows: readonly T[],
  me: string,
  watched: string,
  most = SHORT_TABLE,
): readonly T[] {
  if (rows.length <= most) return rows;
  const at = rows.findIndex((r) => r.id === me);
  const near = rows.map((_, i) => i).sort((a, b) => Math.abs(a - at) - Math.abs(b - at) || a - b);
  const kept = new Set([0, at, rows.findIndex((r) => r.id === watched), ...near].filter((i) => i >= 0));
  const shown = new Set([...kept].slice(0, most));
  return rows.filter((_, i) => shown.has(i));
}
/** Czy przy tej liczbie aut na tym ekranie jest co skracać. */
const long = (s: Snapshot, compact: boolean): boolean => compact && s.rows.length > SHORT_TABLE;

export interface TowerModel {
  readonly lap: number;
  readonly laps: number;
  /** Druga linijka nagłówka: czas wyścigu, łącze i przyspieszenie czasu. */
  readonly time: string | null;
  readonly ping: number | null;
  readonly rate: number | null;
  readonly toLeader: boolean;
  readonly safety: { readonly watched: boolean; readonly where: string } | null;
  readonly rows: readonly TowerRow[];
  /** Skrót albo cała tabela, gdy jest wybór; null, gdy wszystkie auta i tak się mieszczą. */
  readonly table: 'short' | 'full' | null;
  readonly cars: number;
}

/** Od tego opóźnienia (ms) łącze widać także w prostym HUD-zie. */
const SLOW_PING = 250;

export function towerOf(s: Snapshot, compact: boolean): TowerModel {
  const me = mine(s);
  const { advanced, toLeader } = s.prefs;
  const ping = s.net?.ping ?? null;
  const table = long(s, compact) ? (s.prefs.fullTower ? 'full' : 'short') : null;
  const shown = table === 'short' ? shortTable(s.rows, s.me, s.follow) : s.rows;
  return {
    table,
    cars: s.rows.length,
    lap: Math.max(1, me.lap),
    laps: s.laps,
    time: advanced ? (s.time > 0 ? clock(me.finishTime ?? s.time, 0) : '0:00') : null,
    ping: ping !== null && (advanced || ping > SLOW_PING) ? ping : null,
    rate: s.rate === 1 ? null : s.rate,
    toLeader,
    safety: s.map.safetyCar && {
      watched: s.follow === SAFETY_CAR_ID,
      where: s.map.safetyCar.u === null ? 'na torze' : 'aleja',
    },
    rows: shown.map((r, i) => {
      const { name, code, number } = s.people[r.id]!;
      const gap = toLeader ? r.toLeader : r.toPrevious;
      const word = r.out
        ? 'odpada'
        : s.net?.offline.includes(r.id) && r.finishTime === null
          ? 'rozłączony'
          : r.inPit
            ? 'BOX'
            : r.position === 1
              ? r.finishTime !== null
                ? 'meta'
                : 'lider'
              : null;
      return {
        ...{ id: r.id, position: r.position, name, code, number, livery: liveryOf(s, r.id) },
        ...{ me: r.id === s.me, watched: r.id === s.follow && r.id !== s.me },
        gap: word ?? (gap.kind === 'time' ? `+${pl(gap.seconds, 3)}` : gapText(gap, 2, true)),
        word: word !== null || gap.kind !== 'time',
        penalty: r.penalty,
        tyre: s.pit && r.tyres.compound,
        dead: r.out !== null,
        age: tyreAge(r, s.track.length),
        stops: r.pits.length,
        skipped: i > 0 && r.position > shown[i - 1]!.position + 1,
      };
    }),
  };
}
/** Pełne okrążenia przejechane na tym komplecie. */
const tyreAge = (r: CarRow, length: number): number =>
  Math.max(0, Math.floor((r.distance - Math.max(0, r.tyres.fittedAt)) / length));

// ---- własny bolid ----
const TYRE_WARNING: Readonly<Record<NonNullable<Snapshot['tyres']['warning']>, string>> = {
  low: 'czas na zjazd',
  risk: 'mogą pęknąć',
  loose: 'nie trzymają',
  gone: 'skończone',
};
const GRADE_NAME = { none: 'cała', light: 'lekko', medium: 'uszkodzone', serious: 'poważnie' } as const;

export interface CarModel {
  readonly speed: string;
  readonly tyre: Compound;
  readonly percent: number;
  readonly state: string;
  readonly tone: 'plain' | 'warn';
  /** Zasięg w obecnym tempie (okrążenia), droga do mety i czy opony wystarczą. */
  readonly laps: number;
  readonly toGo: number;
  readonly enough: boolean;
  readonly over: boolean;
  readonly damage: Pick<DamageView, 'name' | 'side' | 'grade' | 'grades'> | null;
  readonly cost: string;
}
const tenthOf = (v: number): number => Math.round(v * 10) / 10;
/** Dziesiąte części wystarczą: pasek nie musi drgać co klatkę. */
const tenth = (v: number): number => Math.floor(v * 10) / 10;

export function carOf(s: Snapshot): CarModel {
  const me = mine(s);
  const { compound, wear, feel, warning, laps, toGo } = s.tyres;
  const { damage } = s;
  return {
    speed: kmh(me.speed),
    tyre: compound,
    // ostatni ułamek procenta to nadal nie zero: zero oznacza opony skończone
    percent: Math.ceil(wear * 100),
    state: me.burst ? 'pęknięta' : warning ? TYRE_WARNING[warning] : FEEL_NAME[feel],
    tone: warning || me.burst || feel === 'hot' ? 'warn' : 'plain',
    laps: tenth(laps[me.tempo]),
    toGo: Math.ceil(toGo * 10) / 10,
    enough: laps[me.tempo] >= toGo,
    over: done(me),
    damage:
      damage && !me.out ? { name: damage.name, side: damage.side, grade: damage.grade, grades: damage.grades } : null,
    cost: !damage ? '' : damage.perLap >= 0.05 ? `+${pl(damage.perLap)} s/okr.` : GRADE_NAME[damage.grade],
  };
}

const DRS_NAME: Readonly<Record<DrsStatus, string>> = {
  locked: 'zablokowany',
  outside: 'poza strefą',
  far: 'za daleko',
  ready: 'przyznany',
  open: 'aktywny',
  used: 'już użyty',
  off: 'wyłączony',
  wet: 'mokry tor',
  yellow: 'żółta flaga',
  neutral: 'neutralizacja',
};
/** Stan DRS słowem. Gdy nikogo nie ma z przodu, odstęp na linii pomiaru nic nie mówi. */
/** Pomiar bez zgody ma różne przyczyny i tylko jedna z nich to odległość. */
const DRS_DENIED: Readonly<Record<string, string>> = {
  'brak pomiaru': 'bez pomiaru',
  'zgoda przepadła': 'przepadł',
  'tylko na okrążeniu pomiarowym': 'na próbie',
  'żółta flaga w strefie': 'żółta flaga',
  'wyłączony, mokry tor': 'mokry tor',
};
/** Stan DRS jednym słowem. Przed strefą jest tylko przyznany, a dostępny dopiero wtedy, gdy wolno go otworzyć. */
export function drsWord({ drs, mood }: Pick<Snapshot, 'drs' | 'mood'>): string {
  const { status, gap, from, reason } = drs;
  if (status === 'locked') return `od ${from}. okr.`;
  if (status === 'far') return DRS_DENIED[reason] ?? (alone(gap) ? 'nikt z przodu' : DRS_NAME.far);
  if (status === 'ready' && drs.now) return 'dostępny';
  if (status === 'ready' && drs.armed) return 'uzbrojony';
  if (status === 'off' && mood.weather === 'rain') return DRS_NAME.wet;
  return DRS_NAME[status];
}

export interface TelemetryModel {
  readonly gear: number;
  readonly rpm: number;
  readonly throttle: number;
  readonly brake: number;
  readonly tyreAge: number;
  readonly drs: string;
  readonly drsGap: string | null;
  readonly now: string | null;
  readonly last: string | null;
  readonly best: string | null;
}
export function telemetryOf(s: Snapshot): TelemetryModel {
  const me = mine(s);
  const { gear, rpm, throttle, brake } = s.telemetry;
  const last = me.lapTimes.at(-1);
  const { gap, status } = s.drs;
  return {
    gear,
    rpm: Math.round(rpm / 100) * 100,
    throttle: Math.round(throttle * 50) / 50,
    brake: Math.round(brake * 50) / 50,
    tyreAge: tyreAge(me, s.track.length),
    drs: drsWord(s),
    drsGap: gap !== null && gap < 10 && status !== 'off' && status !== 'locked' ? pl(gap, 2) : null,
    now: me.finishTime === null && me.lap > 0 ? clock(s.time - me.lapStart, 1) : null,
    last: last ? clock(last) : null,
    best: last ? clock(Math.min(...me.lapTimes)) : null,
  };
}

// ---- odstępy ----
export interface Side {
  readonly code: string;
  readonly livery: Livery;
  readonly gap: string;
  /** Zmiana odstępu na okrążenie albo null, gdy jeszcze nie ma czego porównać. */
  readonly rate: number | null;
  readonly good: boolean;
  readonly word: string;
  /** Za ile okrążeń odstęp zniknie, jeśli nic się nie zmieni. */
  readonly contact: number | null;
  readonly history: readonly number[];
}
/** Mniejsza zmiana (s na okrążenie) to nie trend, tylko różny sposób przejechania zakrętu. */
const STEADY = 0.03;

function side(s: Snapshot, row: CarRow, gap: CarRow['toPrevious'], trend: Trend | null, ahead: boolean): Side {
  const known = trend?.rivalId === row.id ? trend : null;
  const rate = known?.rate ?? null;
  const steady = rate !== null && Math.abs(rate) < STEADY;
  const near = rate !== null && !steady && rate < 0;
  const contact = near && gap.kind === 'time' ? Math.max(1, Math.round(gap.seconds / -rate)) : null;
  return {
    code: codeOf(s, row.id),
    livery: liveryOf(s, row.id),
    gap: row.out ? 'odpada' : row.inPit ? 'w alei' : gap.kind === 'time' ? `${pl(gap.seconds, 2)} s` : gapText(gap),
    rate: steady ? null : rate,
    good: ahead === near,
    word:
      rate === null
        ? neutral(s)
          ? 'neutralizacja'
          : 'za mało danych'
        : steady
          ? 'bez zmian'
          : ahead
            ? near
              ? 'doganiasz'
              : 'ucieka'
            : near
              ? 'dogania Cię'
              : 'odjeżdżasz',
    contact: contact !== null && contact <= s.tyres.toGo ? contact : null,
    history: known?.history ?? [],
  };
}
export interface GapsModel {
  readonly front: Side | null;
  readonly back: Side | null;
}
export function gapsOf(s: Snapshot): GapsModel | null {
  const me = mine(s);
  if (s.phase === 'countdown' || done(me) || me.lap === 0) return null;
  const front = s.rows[me.position - 2];
  const back = s.rows[me.position];
  return {
    front: front && !front.out ? side(s, front, me.toPrevious, s.trends.ahead, true) : null,
    back: back && !back.out ? side(s, back, back.toPrevious, s.trends.behind, false) : null,
  };
}

// ---- co robi kierowca i czy wolno wyprzedzać ----
export interface Doing {
  readonly icon: IconName;
  readonly text: string;
}
/** Odstęp (s), od którego auto jedzie samo. */
const ALONE = 5;

export function doing(s: Snapshot): Doing {
  const me = mine(s);
  const rival = codeOf(s, me.rivalId);
  const front = s.rows[me.position - 2];
  const is = (icon: IconName, text: string): Doing => ({ icon, text });
  if (s.phase === 'countdown') return is('clock', 'czeka na polu startowym');
  if (me.out) return is('warn', 'rozbił auto, koniec wyścigu');
  if (me.finishTime !== null) return is('flag', 'minął metę');
  if (me.inPit) return is('tyre', me.inPit === 'stop' ? 'stoi na stanowisku' : 'jedzie aleją serwisową');
  if (me.trouble === 'spin') return is('warn', 'obrócił auto, czeka na wolny tor');
  if (me.trouble === 'wide') return is('warn', 'wyjechał szeroko, wraca na tor');
  if (me.burst) return is('warn', 'jedzie bez opony, powoli do boksu');
  const stop = neutral(s);
  if (stop) return is('flag', stop === 'vsc' ? 'trzyma tempo VSC' : 'trzyma tempo Safety Cara');
  if (s.yellowHere) return is('flag', 'nie wyprzedza pod żółtą flagą');
  if (s.defence.left !== null) return is('defend', `broni wewnętrznej, jeszcze ${Math.ceil(s.defence.left)} s`);
  if (s.defence.waiting) return is('defend', 'czeka z obroną na miejsce');
  if (rival && me.mode === 'attack') return is('attack', `atakuje ${rival}`);
  if (rival && me.mode === 'beside') return is('attack', `jedzie obok ${rival}`);
  if (rival && me.mode === 'yield') return is('normal', `przepuszcza ${rival}`);
  if (s.damage?.limp) return is('wrench', 'jedzie ostrożnie, uszkodzone auto');
  if (!front || front.out) return is('normal', 'jedzie na czele');
  const code = codeOf(s, front.id);
  const gap = me.toPrevious;
  const far = gap.kind !== 'time' || gap.seconds > ALONE;
  if (far) return is('normal', 'jedzie sam');
  if (me.mode === 'tow' && me.rivalId === front.id) return is('attack', `jedzie w cieniu ${code}`);
  if (me.held) return is('normal', `jedzie tuż za ${code}`);
  const { ahead } = s.trends;
  const rate = ahead?.rivalId === front.id ? ahead.rate : null;
  const text = `${code} · ${pl(gap.seconds, 2)} s`;
  if (rate !== null && rate <= -STEADY) return is('attack', `dogania ${text}`);
  if (me.tempo === 'save') return is('save', `oszczędza opony za ${text}`);
  return is('normal', `jedzie za ${text}`);
}

export interface Passing {
  readonly quiet: boolean;
  readonly ban: string | null;
  /** Jeszcze wolno, ale tuż przed autem zaczyna się odcinek z żółtą flagą. */
  readonly flagAhead: boolean;
}
/** Z tylu metrów widać zapowiedź żółtej flagi, czyli około 10 s jazdy. */
const FLAG_AHEAD = 700;
/** length: długość toru. Zakaz wyprzedzania jednym zdaniem, null, gdy wolno, a quiet, gdy pytanie nie ma sensu: na polu, w alei i po mecie. */
export function passing(s: Snapshot, length: number): Passing {
  const me = mine(s);
  const quiet = s.phase === 'countdown' || done(me) || me.inPit !== null;
  const calm = { quiet, flagAhead: false };
  if (s.control?.atLine) return { ...calm, ban: 'Wyprzedzaj dopiero za linią mety' };
  const stop = neutral(s);
  if (stop) return { ...calm, ban: `Zakaz wyprzedzania: ${stop === 'vsc' ? 'VSC' : 'Safety Car'}` };
  if (s.yellowHere) return { ...calm, ban: 'Zakaz wyprzedzania: żółta flaga' };
  const flagAhead = s.yellow.some(([from]) => (((from - me.distance) % length) + length) % length < FLAG_AHEAD);
  return { quiet, ban: null, flagAhead };
}

export interface NowModel extends Doing, Passing {
  readonly rate: { readonly value: number; readonly good: boolean } | null;
}
export function nowOf(s: Snapshot, length: number): NowModel {
  const { icon, text } = doing(s);
  const front = s.rows[mine(s).position - 2];
  const { ahead } = s.trends;
  const told = !s.prefs.advanced && !!front && text.includes(` ${codeOf(s, front.id)} ·`);
  const rate = told && ahead?.rivalId === front.id ? ahead.rate : null;
  return {
    ...{ icon, text },
    ...passing(s, length),
    rate: rate === null || Math.abs(rate) < STEADY ? null : { value: rate, good: rate < 0 },
  };
}

// ---- walka o pozycję ----
export interface DuelModel {
  readonly me: { readonly code: string; readonly livery: Livery };
  readonly rival: { readonly code: string; readonly livery: Livery };
  /** Dodatni, gdy rywal jest z przodu. */
  readonly gap: number | null;
  readonly beside: boolean;
  readonly position: number;
  readonly holds: boolean;
  readonly drs: boolean;
}
/** Pasek walki pojawia się przy tym odstępie (s). */
const DUEL_GAP = 0.5;

export function duelOf(s: Snapshot): DuelModel | null {
  const me = mine(s);
  if (s.phase !== 'racing' || me.lap === 0 || done(me) || me.inPit || me.trouble || s.follow !== s.me) return null;
  if (neutral(s) || s.yellowHere || s.control?.atLine) return null;
  const free = (r: CarRow | undefined): r is CarRow => !!r && !done(r) && !r.inPit && !r.trouble && !r.burst;
  const near = (g: CarRow['toPrevious']): number => (g.kind === 'time' ? g.seconds : Infinity);
  const [front, back] = [s.rows[me.position - 2], s.rows[me.position]];
  const fighting = me.mode === 'attack' || me.mode === 'beside' ? me.rivalId : null;
  const chosen = [front, back].find((r) => free(r) && r.id === fighting);
  const closest = near(me.toPrevious) <= (back ? near(back.toPrevious) : Infinity) ? front : back;
  const rival = chosen ?? closest;
  if (!free(rival)) return null;
  const behind = rival === front;
  const gap = near(behind ? me.toPrevious : rival.toPrevious);
  if (!chosen && gap > DUEL_GAP) return null;
  const who = (id: string): DuelModel['me'] => ({ code: codeOf(s, id), livery: liveryOf(s, id) });
  return {
    ...{ me: who(s.me), rival: who(rival.id) },
    gap: Number.isFinite(gap) ? (behind ? gap : -gap) : null,
    beside: me.mode === 'beside' && me.rivalId === rival.id,
    position: Math.min(me.position, rival.position),
    holds: !behind,
    drs: s.drs.open,
  };
}

// ---- polecenia ----
/** sent: w drodze, ok: przyjęte, no: odrzucone. */
export type Mark = 'sent' | 'ok' | 'no' | null;
export const markOf = (s: { net: Snapshot['net']; answer: Answer | null }, ...keys: OrderKey[]): Mark => {
  if (s.net?.pending && keys.includes(s.net.pending)) return 'sent';
  return s.answer && keys.includes(s.answer.key) ? (s.answer.ok ? 'ok' : 'no') : null;
};

/** Własna odmowa mija, gdy przeszkoda ustąpi: gotowy przycisk nie może mówić „odrzucone”. Odmowa gospodarza zostaje. */
const orderMark = (s: Snapshot, key: OrderKey, blocked: boolean): Mark => {
  const mark = markOf(s, key);
  return mark === 'no' && !blocked && !s.net ? null : mark;
};

export interface TempoModel {
  readonly tempo: Tempo;
  readonly key: string;
  readonly on: boolean;
  readonly mark: Mark;
  /** O jeden wyjazd od kary: przy ataku kierowca hamuje najpóźniej. */
  readonly risky: boolean;
  readonly range: { readonly laps: number; readonly part: number; readonly enough: boolean } | null;
}
export interface OrderModel {
  readonly key: string;
  readonly active: boolean;
  readonly blocked: boolean;
  readonly mark: Mark;
  readonly text: string;
}
export interface DrsModel extends OrderModel {
  readonly manual: boolean;
  readonly ready: boolean;
}
export interface CommandsModel {
  readonly over: string | null;
  readonly tempos: readonly TempoModel[];
  readonly defend: OrderModel & { readonly part: number };
  readonly boost: OrderModel & { readonly store: number };
  readonly drs: DrsModel;
}
const TEMPOS = ['save', 'normal', 'attack'] as const;
/** Najdłuższa obrona trwa około tylu sekund: od tego liczy się pasek na przycisku. */
const DEFENCE = 12;

export function commandsOf(s: Snapshot): CommandsModel {
  const me = mine(s);
  const { laps, toGo } = s.tyres;
  const { left, waiting, blocked } = s.defence;
  const { energy } = s;
  const over = me.out ? 'auto rozbite' : me.finishTime !== null ? 'wyścig skończony' : null;
  const drs = drsWord(s);
  return {
    over,
    tempos: TEMPOS.map((tempo) => ({
      ...{ tempo, key: keyCap(s.keys[tempo]), on: me.tempo === tempo },
      mark: markOf(s, tempo),
      risky: tempo === 'attack' && me.limits >= FIA.limitWarnings,
      range:
        s.prefs.advanced && !over && toGo > 0
          ? {
              laps: tenth(laps[tempo]),
              part: Math.round(Math.min(1, laps[tempo] / toGo) * 100) / 100,
              enough: laps[tempo] >= toGo,
            }
          : null,
    })),
    defend: {
      key: keyCap(s.keys.defend),
      active: left !== null || waiting,
      blocked: !!blocked && left === null && !waiting,
      mark: orderMark(s, 'defend', !!blocked),
      text: left !== null ? `broni ${Math.ceil(left)} s` : waiting ? 'czeka na miejsce' : blocked ? blocked : 'gotowa',
      part: left === null ? 0 : Math.min(1, Math.ceil(left) / DEFENCE),
    },
    boost: {
      key: keyCap(s.keys.boost),
      active: energy.active,
      blocked: !!energy.blocked && !energy.active,
      mark: orderMark(s, 'boost', !!energy.blocked),
      text: energy.active ? 'działa' : (energy.blocked ?? `gotowy ×${energy.impulses}`),
      store: Math.round(energy.store * 40) / 40,
    },
    drs: {
      key: keyCap(s.keys.drs),
      active: s.drs.open,
      blocked: !s.drs.open && s.drs.status !== 'ready',
      mark: orderMark(s, 'drs', s.drs.status !== 'ready'),
      text: drs,
      manual: s.drsMode === 'manual' && s.drsEnabled,
      ready: s.drs.now && !s.drs.armed,
    },
  };
}
/** Powód blokady skrócony do szerokości przycisku. Pełny tekst zostaje w dymku. */
const SHORT: Readonly<Record<string, string>> = {
  'działa w trakcie wyścigu': 'po starcie',
  'czekaj na start': 'po starcie',
  'po 1. zakręcie': 'po 1. zakr.',
  'nie działa w alei': 'nie w alei',
  'koniec jazdy': 'koniec',
  'pęknięta opona': 'bez opony',
  'ratuję auto': 'poślizg',
  neutralizacja: 'SC / VSC',
  'podczas neutralizacji nikt nie wyprzedza': 'SC / VSC',
  'najpierw zakręt': 'w zakręcie',
  'zaraz hamowanie': 'hamuje',
  'za mało energii': 'ładuje się',
  'musisz przepuścić auto, które dubluje': 'przepuść',
  'nikt nie jedzie blisko za Tobą': 'nikt z tyłu',
  'rywal jest już obok': 'jest obok',
  'za późno, już hamujesz': 'hamuje',
  'nie wolno zmieniać kierunku podczas hamowania': 'hamuje',
  'jeden ruch obronny już był': 'już użyta',
  'za daleko przed zakrętem': 'za daleko',
  'czeka na miejsce': 'czeka',
  'nikt z przodu': 'nikt przed',
};
/** Tyle znaków mieści się pod nazwą polecenia na najwęższym ekranie. */
export const SHORTEST = 11;
/** Powód, którego nie ma na liście, nie może wyjść poza przycisk: cały stoi wtedy w podpowiedzi. */
export const shortReason = (text: string): string => SHORT[text] ?? (text.length > SHORTEST + 3 ? 'niedostępne' : text);

// ---- boksy ----
/** Kara odbywana w alei: przejazd bez zatrzymania albo zatrzymanie bez obsługi. */
export const PASS: Readonly<Record<PassKind, string>> = { drive: 'przejazd karny', stop: 'Stop & Go' };
const OFF: Readonly<Record<string, string>> = {
  'wyścig skończony': 'po mecie',
  'auto rozbite': 'auto rozbite',
  'auto jest w alei': 'auto w alei',
  'nie ma już zjazdu przed metą': 'brak zjazdu',
};
export interface PitTile {
  readonly state: 'off' | 'call' | 'ask' | 'set' | 'locked';
  readonly key: string;
  readonly tyre: Compound;
  readonly pass: PassKind | null;
  /** Okrążenie zjazdu: przyjętego, zaproponowanego albo tego, o które pyta przycisk. */
  readonly lap: number;
  readonly mark: Mark;
  readonly reason: string;
  readonly why: string;
}
export function pitTile(s: Snapshot): PitTile {
  const { pit } = s;
  const f = pit?.forecast;
  const { order } = pit ?? {};
  const over = done(mine(s));
  const why = pit?.blocked ?? (over ? 'wyścig skończony' : !pit ? 'ten tor nie ma alei' : !f ? 'zjazd niemożliwy' : '');
  const pass = f?.pass ?? null;
  return {
    state: why ? 'off' : order ? (pit!.committed ? 'locked' : 'set') : pit!.askLap !== null ? 'ask' : 'call',
    key: keyCap(s.keys.box),
    tyre: order?.compound ?? pit?.suggestion ?? 'M',
    pass,
    lap: order?.lap ?? pit?.askLap ?? f?.lap ?? 0,
    mark: markOf(s, 'pit', 'serve'),
    reason: OFF[why] ?? 'niedostępne',
    why,
  };
}

const CHAIN = ' → ';
/** Liczba postojów słowem. */
const stopsWord = (n: number): string => (n === 0 ? 'bez postoju' : n === 1 ? '1 postój' : `${n} postoje`);
const span = ({ from, to }: { readonly from: number; readonly to: number }): string =>
  from === to ? `${to}` : `${from}–${to}`;
export interface PlanLine {
  /** Na przykład „M → H → M · 2 postoje”. */
  readonly title: string;
  /** Zakresy okrążeń kolejnych zjazdów albo pusty tekst. */
  readonly laps: string;
  readonly why: string;
}
/**
 * Plan na resztę wyścigu jednym zdaniem. To prognoza dla samotnej jazdy w tempie Normalnie, więc sekundy są zaokrąglone,
 * a dalsze zjazdy podaje zakresem. now: opony na aucie.
 */
export function planLine(now: Compound, plan: Outlook): PlanLine {
  const { stops, other, ordered, saving } = plan;
  const [n, later] = [stops.length, stops.at(-1)];
  const seconds = other && Math.round(other.behind);
  const about = seconds === 0 ? 'prawie tyle samo' : `ok. ${seconds} s`;
  const home = saving
    ? `opony dojadą do mety, jeśli przez ok. ${Math.ceil(saving)} okr. oszczędzasz`
    : 'opony dojadą do mety';
  const why = plan.sky
    ? n === 0
      ? 'przy tej pogodzie zjazd się nie opłaca'
      : ordered && n === 1
        ? 'te opony powinny wystarczyć do mety'
        : 'jeśli prognoza się sprawdzi'
    : ordered
      ? n > 1
        ? `potem jeszcze jeden zjazd, okr. ${span(later!)}`
        : 'nowe opony dojadą do mety'
      : !other
        ? n === 0
          ? home
          : n === 1
            ? 'te opony nie dojadą do mety'
            : 'jeden postój nie wystarczy'
        : saving
          ? home
          : other.stops > n
            ? seconds === 0
              ? 'jeszcze jeden postój dałby prawie to samo'
              : `jeszcze jeden postój kosztowałby ${about}`
            : other.stops === 0
              ? `jazda bez postoju byłaby wolniejsza o ${about}`
              : `świeższe opony dają ${about} więcej niż jeden postój`;
  return {
    title: `${[now, ...stops.map((s) => s.compound)].join(CHAIN)} · ${stopsWord(n)}`,
    laps: n ? `zjazd: okr. ${stops.map(span).join(' i ')}` : '',
    why,
  };
}

export interface PlanTyre {
  readonly id: Compound;
  readonly name: string;
  readonly note: string;
  readonly laps: number;
  /** Przy zmiennej pogodzie: ile sekund na okrążeniu te opony teraz tracą. */
  readonly slower: string | null;
}
export interface PlanModel {
  readonly tyre: Compound;
  /** Okrążenie zjazdu z planu, od razu ustawione w panelu. */
  readonly lap: number;
  readonly tyres: readonly PlanTyre[];
  readonly suggested: Compound;
  readonly now: { readonly tyre: Compound; readonly laps: number };
  readonly tempo: Tempo;
  /** Bieżące okrążenie, najbliższe możliwe do zjazdu i wszystkie okrążenia wyścigu. */
  readonly from: number;
  readonly earliest: number;
  readonly laps: number;
  /** Jaka część bieżącego okrążenia jest już za autem. */
  readonly driven: number;
  readonly order: { readonly lap: number; readonly tyre: Compound; readonly pass: boolean } | null;
  readonly window: readonly [number, number] | null;
  readonly cost: {
    readonly lap: number;
    readonly loss: string;
    readonly place: string;
    readonly cheap: boolean;
  };
  /** Zmienna pogoda: teraz, prognoza i spodziewana woda na linii na kolejnych okrążeniach. */
  readonly weather: { readonly now: string; readonly ahead: string; readonly water: readonly number[] } | null;
  readonly notes: readonly Note[];
  readonly wing: { readonly on: boolean; readonly seconds: string } | null;
  readonly mark: Mark;
}
export interface Note {
  readonly text: string;
  readonly tone: 'bad' | 'good' | 'plain';
}

/** Zapas nowego kompletu w okrążeniach, taki sam jak w radzie, którą daje inżynier (src/sim/pit/advice.ts). */
const NEW_RESERVE = 0.4;
/** Czy nowy komplet dojedzie do mety po zjeździe na końcu tego okrążenia. */
export const lasts = (fresh: number, lapsLeft: number): boolean => fresh >= lapsLeft + NEW_RESERVE;

const placeText = ({ best, worst }: NonNullable<PitView['forecast']>): string =>
  best === worst ? `P${best}` : `P${best}–P${worst}`;

export function planOf(s: Snapshot): PlanModel | null {
  const { pit } = s;
  const f = pit?.forecast;
  if (!pit || !f || pit.blocked || pit.committed || pit.live?.driverId === s.me) return null;
  const me = mine(s);
  const driven = Math.max(0, me.distance) / s.track.length;
  const from = Math.max(me.lap, 1);
  const { order } = pit;
  const next = pit.plan?.ordered ? undefined : pit.plan?.stops[0];
  return {
    tyre: order && !order.penalty ? order.compound : (next?.compound ?? pit.suggestion),
    lap: order?.lap ?? Math.max(next?.lap ?? 0, pit.earliest),
    tyres: pit.choices.map((id) => ({
      ...{ id, name: compoundName(id), note: compoundNote(id), laps: tenth(pit.fresh[id] ?? 0) },
      slower: pit.slower && (pit.slower[id]! < 0.15 ? 'teraz najszybsze' : `teraz +${pl(pit.slower[id]!)} s/okr.`),
    })),
    weather: s.weather && {
      now: nowText(s.weather),
      ahead: outlookText(s.weather.ahead),
      water: s.weather.water.map(tenthOf),
    },
    suggested: next?.compound ?? pit.suggestion,
    now: { tyre: s.tyres.compound, laps: tenth(s.tyres.laps[me.tempo]) },
    tempo: me.tempo,
    ...{ from, earliest: pit.earliest, laps: s.laps, driven: Math.round((driven - from + 1) * 50) / 50 },
    order: order && { lap: order.lap, tyre: order.compound, pass: !!order.penalty },
    window: pit.window,
    cost: { lap: f.lap, loss: pl(f.loss), place: placeText(f), cheap: f.cheap },
    notes: pitNotes(s).filter((n) => !n.live && !n.finish && !n.told),
    wing: s.damage?.wing ? { on: s.damage.wing.planned, seconds: pl(s.damage.wing.seconds) } : null,
    mark: markOf(s, 'pit', 'serve'),
  };
}

const windowText = ([from, to]: readonly [number, number]): string =>
  from === to ? `${to}` : to === from + 1 ? `${from} lub ${to}` : `${from}–${to}`;

/** Jedna rada o uszkodzeniu: zjedź, wymień przy okazji albo jedź dalej. */
function repairNote({ advice, wing, perLap, part, grade }: DamageView): Note | null {
  const work = wing ? `+${pl(wing.seconds)} s` : '';
  // wybór gracza jest ważniejszy od rady
  if (wing && !wing.planned && advice !== 'stay') return { text: 'Skrzydło zostaje stare', tone: 'bad' };
  if (advice === 'box')
    return { text: `Zjedź: skrzydło zabiera ${pl(perLap)} s na okrążeniu, wymiana ${work}`, tone: 'bad' };
  if (advice === 'stop') return { text: `Nowe skrzydło przy okazji, ${work}`, tone: 'plain' };
  if (wing && part === 'wing') return { text: 'Jedź dalej: zjazd po samo skrzydło się nie opłaca', tone: 'plain' };
  // tych części mechanicy w wyścigu nie wymieniają
  return part !== 'wing' && grade !== 'light'
    ? { text: 'Jedź dalej: tego w boksie nie naprawią', tone: 'plain' }
    : null;
}

export const tooShort = (tyres: string): string => `${tyres} nie dojadą do mety: zwolnij albo stań jeszcze raz`;
interface PitNote extends Note {
  /** Odliczanie, które widać tylko nad paskiem. */
  readonly live?: true;
  /** Zasięg nowych opon przy najbliższym zjeździe. Panel strategii liczy go sam dla wybranego okrążenia. */
  readonly finish?: true;
  /** Plan zjazdów. Panel strategii pokazuje go sam, dla wybranego okrążenia i opon. */
  readonly told?: true;
}
/** Wszystko, co warto wiedzieć o zjeździe, od najważniejszego. */
export function pitNotes(s: Snapshot): readonly PitNote[] {
  const { pit } = s;
  const f = pit?.forecast;
  if (!pit || !f || pit.blocked || pit.live?.driverId === s.me || s.phase === 'countdown') return [];
  const { order, owed, window } = pit;
  const out: PitNote[] = [];
  const bad = (text: string): void => void out.push({ text, tone: 'bad' });
  if (order && mine(s).burst) bad('Pękła opona, więc zespół sam wzywa auto po nowe koła');
  if (owed)
    bad(
      f.pass
        ? `Zjedź po karę (${PASS[owed.kind]}, bez zmiany opon) do końca okr. ${owed.until}, inaczej +${owed.missed} s`
        : `Kara (${PASS[owed.kind]}) nadal czeka, do końca okr. ${owed.until}`,
    );
  if (pit.askLap !== null)
    out.push({ text: `Za późno na to okrążenie. Jeszcze raz: zjazd, okr. ${pit.askLap}`, tone: 'bad', live: true });
  const left = order ? f.toCommit : f.toDecide;
  const soon = left !== null && left < 60 && !pit.committed;
  if (!order && window && pit.lastSafe)
    bad(`Ostatni bezpieczny zjazd: koniec tego okrążenia${soon ? `, decyzja jeszcze ${Math.ceil(left)} s` : ''}`);
  else if (soon && order) out.push({ text: `Zmiana możliwa jeszcze ${Math.ceil(left)} s`, tone: 'plain', live: true });
  // o oponach na zmienną pogodę rozstrzyga ten sam rachunek, którego używają rywale
  const sky = s.weather?.advice;
  if (sky && !f.pass && !pit.committed)
    out.push({
      text: sky.text,
      tone: sky.compound ? 'bad' : sky.id === 'over' || sky.id === 'wait' ? 'good' : 'plain',
    });
  // uszkodzenie jest nowsze i pilniejsze niż znane od startu okno zjazdu, a na ekranie mieści się jedna rada
  const repair = s.damage && !f.pass && !pit.committed ? repairNote(s.damage) : null;
  if (repair) out.push(repair);
  const lap = Math.max(mine(s).lap, 1);
  if (!order && window && !pit.lastSafe)
    out.push({
      // zjazd jeszcze daleko: ważniejszy jest cały plan niż jego najbliższe okno
      text:
        pit.plan && window[0] > lap + 1
          ? `Propozycja: ${planLine(s.tyres.compound, pit.plan).title}, zjazd ok. okr. ${pit.plan.stops[0]?.lap ?? window[0]}`
          : `Opony każą zjechać: koniec okr. ${windowText(window)}`,
      tone: 'plain',
      ...(pit.plan && { told: true }),
    });
  if (f.cheap && !order) out.push({ text: 'Teraz postój kosztuje mniej', tone: 'good' });
  if (pit.short && !pit.committed)
    out.push({ text: 'Opony nie dojadą do mety nawet z dwoma postojami: zwolnij', tone: 'bad', finish: true });
  if (f.penalty > 0) out.push({ text: `W postoju odbędziesz karę ${f.penalty} s`, tone: 'plain' });
  if (f.queue > 0.3) bad(`Kolejka za kolegą z zespołu: ${pl(f.queue)} s`);
  if (f.near) out.push({ text: `Na wyjeździe blisko ${codeOf(s, f.near.driverId)}`, tone: 'plain' });
  return out;
}

// ---- postój ----
export const WHEELS = ['lewe przednie', 'prawe przednie', 'lewe tylne', 'prawe tylne'] as const;
export const WHEEL: Readonly<Record<WheelStatus, string>> = {
  waiting: 'czeka',
  off: 'odkręcane',
  bare: 'zdjęte',
  on: 'zakładane',
  retry: 'dokręcane drugi raz',
  done: 'gotowe',
};
export interface StopModel {
  readonly tone: '' | 'go' | 'wait';
  readonly title: string;
  readonly note: string;
  readonly wheels: readonly WheelStatus[];
  readonly tyre: Compound | null;
  readonly clock: string;
}
const NOSE = { off: 'stare odkręcane', on: 'nowe zakładane' } as const;
/** Tyle sekund po zielonym świetle tablica pokazuje „Jedź!”. */
const GO_TIME = 1.5;

/** Co dzieje się w alei: ogranicznik, kolejka, kara, praca przy kołach i światło. */
export function stopText(s: Snapshot, live: PitLive): readonly [tone: StopModel['tone'], title: string, note: string] {
  const { phase, penaltyLeft, holdFor, sinceRelease, wheels, nose, penalty } = live;
  const limit = `ogranicznik ${live.limitKmh} km/h`;
  const slowing = live.limiter ? limit : 'hamowanie do ogranicznika';
  if (sinceRelease !== null && sinceRelease < GO_TIME) return ['go', 'Jedź!', 'zielone światło'];
  if (phase === 'out') return ['go', 'Wyjazd z alei', live.limiter ? limit : 'pełny gaz'];
  if (phase === 'queue') return ['wait', 'Kolejka', 'stanowisko zajęte przez drugie auto'];
  if (phase === 'in' && penalty === 'drive') return ['wait', 'Przejazd karny', `bez zatrzymania, ${slowing}`];
  if (phase === 'in') return ['', penalty ? 'Zjazd na Stop & Go' : 'Wjazd do alei', slowing];
  if (penaltyLeft > 0)
    return ['wait', `Kara ${pl(penaltyLeft)} s`, penalty ? 'Stop & Go: bez zmiany opon' : 'potem zmiana opon'];
  if (holdFor) return ['wait', 'Czekaj', `nadjeżdża ${codeOf(s, holdFor)}`];
  if (penalty) return ['go', 'Kara odbyta', 'zaraz ruszasz'];
  if (nose === 'off' || nose === 'on') return ['', 'Nowe skrzydło', NOSE[nose]];
  return ['', 'Zmiana opon', wheels.includes('retry') ? 'kłopot z jednym kołem' : 'auto na podnośnikach'];
}
export function stopOf(s: Snapshot): StopModel | null {
  const live = s.pit?.live;
  if (!live || live.driverId !== s.me) return null;
  const [tone, title, note] = stopText(s, live);
  return {
    ...{ tone, title, note, wheels: live.wheels },
    tyre: live.penalty ? null : live.compound,
    clock: live.standing !== null ? pl(live.standing) : live.toStall !== null ? `${Math.round(live.toStall)} m` : '',
  };
}
/** Postój oglądanego rywala jednym zdaniem albo null, gdy nie jest w alei. */
export function rivalStop(s: Snapshot): string | null {
  const live = s.pit?.live;
  if (!live || live.driverId !== s.follow || s.follow === s.me) return null;
  return `W boksie: ${stopText(s, live)[1]}${live.standing !== null ? `, postój ${pl(live.standing)} s` : ''}`;
}

export interface SumPart {
  readonly name: string;
  readonly value: string;
  readonly note: string;
}
/** Policzony postój. Postój, przejazd i strata to trzy różne rzeczy, a postój składa się z nazwanych części. */
export function sumOf(s: Snapshot): readonly SumPart[] | null {
  const r = s.pit?.summary;
  if (!r || s.pit?.live?.driverId === s.me || done(mine(s))) return null;
  const inStop = r.pass ? [] : [`${r.wing ? 'opony i skrzydło' : 'obsługa'} ${pl(r.service)}`];
  if (r.penalty) inStop.push(`kara ${pl(r.penalty)}`);
  if (r.hold > 0.04) inStop.push(`czekanie ${pl(r.hold)}`);
  return [
    r.pass === 'drive'
      ? { name: 'Kara', value: 'odbyta', note: 'bez zatrzymania' }
      : { name: r.pass ? 'Stop & Go' : 'Postój', value: `${pl(r.standing)} s`, note: inStop.join(' + ') },
    {
      name: 'Przejazd',
      value: `${pl(r.lane)} s`,
      note: r.queue > 0.04 ? `w tym kolejka ${pl(r.queue)}` : 'cała aleja',
    },
    { name: 'Strata', value: `${pl(r.loss)} s`, note: 'względem toru' },
    { name: 'Miejsce', value: `P${r.placeAfter}`, note: `przed zjazdem P${r.placeBefore}` },
  ];
}

// ---- góra ekranu ----
export interface BannerModel {
  readonly id: 'control' | 'yellow';
  readonly kind: 'sc' | 'vsc' | 'yellow' | 'green';
  readonly title: string;
  readonly note: string;
  readonly brief: string;
}
/** Neutralizacja całego toru, a bez niej żółta flaga na odcinku gracza albo na następnym. Zawsze jeden pasek. */
export function bannerOf(s: Snapshot): BannerModel | null {
  if (s.phase !== 'racing') return null;
  const { control, yellowHere } = s;
  if (control && (control.kind !== 'green' || !yellowHere)) {
    const { kind, title, note, brief } = control;
    return { id: 'control', kind, title, note, brief };
  }
  return yellowHere
    ? {
        ...{ id: 'yellow', kind: 'yellow', title: 'Żółta flaga' },
        note: `${yellowHere.corner}, zakaz wyprzedzania`,
        brief: `${yellowHere.corner}, zakaz wyprzedzania`,
      }
    : null;
}
export interface FinishModel {
  readonly title: string;
  readonly note: string;
  readonly out: boolean;
  readonly rows: ReadonlyArray<{
    readonly id: string;
    readonly position: number;
    readonly name: string;
    readonly livery: Livery;
    readonly me: boolean;
    readonly result: string;
  }>;
}
export function finishOf(s: Snapshot): FinishModel | null {
  const me = mine(s);
  if (!done(me)) return null;
  const first = s.rows[0]!;
  const left = s.rows.filter((r) => !done(r)).length;
  return {
    title: me.out ? 'Auto rozbite' : `Meta: P${me.position}`,
    note: me.out
      ? me.out.corner
      : `${clock(me.finishTime!)}${me.penalty > 0 ? `, z karą +${me.penalty} s` : ''}${left ? '' : ', wszyscy na mecie'}`,
    out: me.out !== null,
    rows: s.rows.map((r) => ({
      ...{ id: r.id, position: r.position, name: s.people[r.id]!.name, livery: liveryOf(s, r.id), me: r.id === s.me },
      result: r.out
        ? 'odpada'
        : r.finishTime === null
          ? 'jeszcze jedzie'
          : r === first
            ? clock(r.finishTime)
            : gapText(r.toLeader, 3, true),
    })),
  };
}
