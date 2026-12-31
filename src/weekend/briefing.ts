/**
 * Odprawa przed wyścigiem: plan, który radzi inżynier, i druga możliwość, każdy z oknem zjazdu i powodem. Liczy to ten sam
 * rachunek, którego używają rywale i ekran w wyścigu, a trening tylko poprawia w nim zużycie opon. Bez treningu wszystko
 * działa tak samo, na samej prognozie. Odprawa niczego nie ustawia: plan gracz potwierdza sam, przyciskiem BOX.
 */
import { lapsAt } from '../sim/forecast.ts';
import type { Compound } from '../sim/params.ts';
import { compoundName } from '../sim/pit/names.ts';
import { startPlans, windowsOf, type Outlook, type StopPlan, type WearFactors } from '../sim/pit/plan.ts';
import { firstPlan, skyRoad, skyStarts } from '../sim/setup.ts';
import { getTrack, trackInfo, type Track } from '../sim/track.ts';
import { freshTyres } from '../sim/tyres.ts';
import type { SkyStart } from '../sim/weather.ts';
import { factorsOf, mismatched, studyPractice, type Study } from './practice.ts';
import { extraOf, gridOf, resultOf, type SessionPlan, type SessionResult, type Weekend } from './weekend.ts';

type Known = Pick<Weekend, 'setup' | 'results'>;

export interface BriefPlan {
  readonly first: Compound;
  /** Kolejne komplety i okrążenia na każdym z nich. */
  readonly parts: ReadonlyArray<readonly [Compound, number]>;
  readonly stops: Outlook['stops'];
  /** Ile okrążeń na Oszczędzaj wymaga ten plan. */
  readonly saving: number;
  /** O ile sekund jest wolniejszy od najszybszego, w samotnej jeździe. */
  readonly behind: number;
  readonly why: string;
}
export interface Brief {
  readonly best: BriefPlan | null;
  readonly other: BriefPlan | null;
  /** Najlepszy plan z każdymi oponami na start. */
  readonly all: readonly BriefPlan[];
  readonly study: Study | null;
  /** Dlaczego dane z treningu niewiele tu pomagają albo null. */
  readonly limited: string | null;
}

/** Plan wolniejszy o najwyżej tyle sekund jest równie dobry, więc wybór rozstrzyga miejsce na starcie. */
const EVEN = 2;
/** Druga możliwość wolniejsza o więcej niż tyle sekund i taką część wyścigu nie jest już rozsądna. */
const SENSIBLE = [8, 0.006] as const;
/** Poprawka zużycia mniejsza niż tyle niczego nie mówi. */
const NOTABLE = 0.05;

/** Tor, na którym liczy się zużycie: opony dobrane do dystansu Grand Prix. */
const roadOf = ({ track, weather, laps }: Weekend['setup'], sky: SkyStart | null): Track =>
  weather === 'dynamic' && sky ? skyRoad(track, laps, sky).road : getTrack(track, weather === 'rain', laps);

const studies = new WeakMap<SessionResult, Map<string, Study>>();
/** Wnioski z treningu tego weekendu albo null, gdy treningu nie było. sky: dowolna prognoza tego weekendu. */
export function studyOf({ setup, results }: Known, me: string, sky: SkyStart | null): Study | null {
  const practice = resultOf({ results }, 'practice');
  if (!practice) return null;
  let known = studies.get(practice);
  if (!known) studies.set(practice, (known = new Map()));
  let study = known.get(me);
  if (!study) {
    const road = roadOf(setup, sky);
    const life = (c: Compound): number => lapsAt(road, { tyres: freshTyres(c, 0, 0), distance: 0 }, 'normal');
    known.set(me, (study = studyPractice(road, practice.rows, me, setup.laps, life)));
  }
  return study;
}

const wet = (c: Compound): boolean => c === 'I' || c === 'W';
const laps = (n: number): string => `${n} okr.`;

/** Ostatnie odprawy: ekran pyta o nie przy każdym odświeżeniu, a rachunek planów jest długi. */
const recent: Array<{ readonly key: string; readonly study: Study | null; readonly brief: Brief }> = [];
const KEPT = 6;

export function briefFor(weekend: Known, plan: SessionPlan, sky: SkyStart | null, me: string): Brief {
  const study = studyOf(weekend, me, sky);
  const grid = gridOf(weekend, plan.id);
  const slot = grid?.find((g) => g.driverId === me)?.slot ?? null;
  const { track, weather, stops, laps: distance } = weekend.setup;
  const key = JSON.stringify([track, weather, stops, distance, plan.id, plan.laps, slot, weekend.setup.cars, sky]);
  const known = recent.find((r) => r.key === key && r.study === study);
  if (known) return known.brief;
  const brief = briefOf(weekend.setup, plan, sky, study, slot);
  recent.unshift({ key, study, brief });
  recent.length = Math.min(recent.length, KEPT);
  return brief;
}

function briefOf(
  setup: Weekend['setup'],
  { laps: toGo, id }: SessionPlan,
  sky: SkyStart | null,
  study: Study | null,
  slot: number | null,
): Brief {
  const road = roadOf(setup, sky);
  const dynamic = setup.weather === 'dynamic' && sky !== null;
  const factors: WearFactors | null = study?.compounds.length ? factorsOf(study) : null;
  const most = setup.stops === 'none' ? 0 : 2;
  const plans = dynamic
    ? skyStarts(setup.track, toGo, sky, extraOf({ setup }, { id, kind: 'race', laps: toGo }).tyreLaps)
    : startPlans(road, toGo, 'normal', most, factors);
  const usual = firstPlan(plans);
  const rains = setup.weather === 'rain' || (!!usual && [usual.first, ...usual.stops.map((s) => s.compound)].some(wet));
  const limited =
    study && mismatched(study, rains)
      ? rains
        ? 'Trening był suchy, a w wyścigu spodziewamy się deszczu, więc jego dane mają ograniczoną przydatność.'
        : 'Trening był mokry, a wyścig zapowiada się suchy, więc jego dane mają ograniczoną przydatność.'
      : null;
  if (!usual) return { best: null, other: null, all: [], study, limited };
  const best = dynamic ? usual : byPlace(plans, usual, slot, setup.cars, toGo);
  // druga możliwość ma być naprawdę inna, ale nie dużo gorsza: inna liczba zjazdów albo inne opony na start
  const near = plans.filter((p) => p.time <= best.time + Math.max(SENSIBLE[0], best.time * SENSIBLE[1]));
  const other =
    near.find((p) => p.stops.length !== best.stops.length) ?? near.find((p) => p.first !== best.first) ?? null;
  const cost = Math.round(trackInfo(setup.track).stop + trackInfo(setup.track).traffic);
  const quickest = Math.min(...plans.map((p) => p.time));
  const detail = (p: StopPlan, why: string): BriefPlan => {
    const ends = [...p.stops.map((s) => s.lap), toGo];
    return {
      first: p.first,
      parts: [p.first, ...p.stops.map((s) => s.compound)].map((c, i) => [c, ends[i]! - (ends[i - 1] ?? 0)] as const),
      stops: dynamic
        ? p.stops.map((s) => ({ ...s, from: Math.max(1, s.lap - 1), to: Math.min(toGo - 1, s.lap + 1) }))
        : windowsOf(road, toGo, p, factors ?? undefined),
      saving: Math.ceil(p.saving ?? 0),
      behind: p.time - quickest,
      why,
    };
  };
  const reasons = [reason(best, plans, cost, dynamic)];
  if (best !== usual)
    reasons.push(`Ruszasz z P${slot}, więc zostajesz na torze dłużej: gdy rywale zjadą, masz szansę na wolną drogę.`);
  const factor = factors?.[best.first];
  if (!limited && factor && Math.abs(factor - 1) >= NOTABLE)
    reasons.push(
      `W treningu te opony zużywały się o około ${Math.round(Math.abs(factor - 1) * 100)}% ${factor > 1 ? 'szybciej' : 'wolniej'}, niż wynika z obliczeń.`,
    );
  return {
    best: detail(best, reasons.join(' ')),
    other: other && detail(other, versus(other, best)),
    all: [...new Set(plans.map((p) => p.first))].map((c) =>
      detail(
        plans.find((p) => p.first === c)!,
        '',
      ),
    ),
    ...{ study, limited },
  };
}

/** Z dalszych pól, wśród równie szybkich planów, lepszy jest ten z dłuższym pierwszym przejazdem. */
function byPlace(
  plans: readonly StopPlan[],
  usual: StopPlan,
  slot: number | null,
  cars: number,
  toGo: number,
): StopPlan {
  if (slot === null || slot <= cars / 2 || !usual.stops.length) return usual;
  const reach = (p: StopPlan): number => p.stops[0]?.lap ?? toGo;
  const even = plans.filter((p) => p.stops.length === usual.stops.length && p.time <= usual.time + EVEN);
  return even.reduce((a, b) => (reach(b) > reach(a) ? b : a), usual);
}

function reason(p: StopPlan, plans: readonly StopPlan[], cost: number, dynamic: boolean): string {
  if (dynamic)
    return p.stops.length
      ? 'Zjazd zależy od deszczu, więc okno obowiązuje, jeśli prognoza się sprawdzi.'
      : 'Przy tej prognozie zjazd się nie opłaca.';
  if (!p.stops.length)
    return p.saving
      ? `Postój kosztuje około ${cost} s, więc lepiej przez co najmniej ${laps(Math.ceil(p.saving))} oszczędzać opony.`
      : `Te opony dojadą do mety, a postój kosztowałby około ${cost} s.`;
  const longer = plans.some((x) => x.stops.length < p.stops.length);
  if (longer) return `Świeże opony oddają więcej niż około ${cost} s straty w boksie.`;
  return p.stops.length === 1 ? 'Jeden komplet nie dojedzie do mety.' : 'Jeden postój nie wystarczy.';
}
function versus(p: StopPlan, best: StopPlan): string {
  const gap = Math.round(p.time - best.time);
  const slower = gap >= 1 ? `Wolniejszy o około ${gap} s` : 'Prawie tak samo szybki';
  if (p.stops.length < best.stops.length) return `${slower}, ale nie tracisz pozycji w boksie.`;
  if (p.stops.length > best.stops.length) return `${slower}, dobry po wyjeździe Safety Cara albo gdy utkniesz w ruchu.`;
  return `${slower}, na start ${compoundName(p.first).toLowerCase()}.`;
}

/** Opony, które inżynier podpowiada temu kierowcy na start tego wyścigu. */
export const adviceFor = (weekend: Known, plan: SessionPlan, sky: SkyStart | null, me: string): Compound =>
  briefFor(weekend, plan, sky, me).best?.first ?? (weekend.setup.weather === 'rain' ? 'W' : 'M');
