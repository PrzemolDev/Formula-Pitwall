/** Weekend Grand Prix: wybór przebiegu, program przed startem, wyniki sesji, pola startowe i punkty. */
import { useState } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { cutsFor, type GridSlot } from '../../rules/qualifying.ts';
import { compoundsOn } from '../../sim/params.ts';
import { compoundName } from '../../sim/pit/names.ts';
import { FORMAT_CHOICES, roster, skyRoad, type RaceSetup, type WeekendFormat } from '../../sim/setup.ts';
import { getTrack, trackInfo } from '../../sim/track.ts';
import { briefFor, studyOf, type BriefPlan } from '../../weekend/briefing.ts';
import type { Finding, Source } from '../../weekend/practice.ts';
import {
  gridOf,
  nextSession,
  pointsOf,
  sessionsOf,
  SPRINT_NEEDS,
  sprintLaps,
  type SessionPlan,
  type SessionResult,
  type WeekendInfo,
} from '../../weekend/weekend.ts';
import { clock, DASH } from '../format.ts';
import { Forecast } from './Forecast.tsx';
import { CarTop, Drv, Foot, Ic, Screen, shown, Ty } from './parts.tsx';
import { RoomStart } from './Rooms.tsx';
import type { RulesProps } from './Rules.tsx';
import { count, lapsWord, moodText } from './words.ts';
import picture from './img/monza.jpg';

const FORMATS: Readonly<Record<WeekendFormat, readonly [name: string, note: string]>> = {
  race: ['Szybki wyścig', 'od razu na start'],
  short: ['Krótkie GP', 'jedno okrążenie czasowe i wyścig'],
  full: ['Pełne GP', 'Q1, Q2, Q3 i wyścig'],
  sprint: ['Ze sprintem', 'sprint, pełne kwalifikacje i wyścig'],
};
export const formatName = (f: WeekendFormat): string => (f === 'sprint' ? 'Weekend ze sprintem' : FORMATS[f][0]);
const about = (seconds: number): string =>
  `ok. ${count(Math.max(1, Math.round(seconds / 60)), 'minuta', 'minuty', 'minut')}`;

/** Czas całego weekendu z postojami między częściami kwalifikacji. */
export const weekendTime = (setup: RaceSetup): string =>
  about(sessionsOf(setup).reduce((sum, p) => sum + p.seconds, 0));

/** Przebieg weekendu i trening. Pod spodem od razu widać program, czas i punkty. */
export function FormatPick({ setup, change, disabled }: RulesProps) {
  return (
    <div className="format">
      <fieldset className="pick n4" disabled={disabled}>
        <legend>Przebieg</legend>
        {FORMAT_CHOICES.map((id) => (
          <button
            key={id}
            type="button"
            data-format={id}
            className={setup.format === id ? 'on' : ''}
            aria-pressed={setup.format === id}
            onClick={() => change({ format: id })}
          >
            <b>{FORMATS[id][0]}</b>
            <span>{FORMATS[id][1]}</span>
          </button>
        ))}
      </fieldset>
      {setup.format !== 'race' && (
        <>
          <label className="tick" htmlFor="pick-practice">
            <input
              id="pick-practice"
              type="checkbox"
              checked={setup.practice}
              disabled={disabled}
              onChange={(e) => change({ practice: e.target.checked })}
            />
            Trening przed kwalifikacjami (nieobowiązkowy, można go skończyć w każdej chwili)
          </label>
          <Programme setup={setup} />
          <p className="hint">{describe(setup)}</p>
        </>
      )}
    </div>
  );
}
function describe(setup: RaceSetup): string {
  const lap =
    'Okrążenie czasowe: każdy jedzie sam, z rozgrzanymi oponami i na tej samej nawierzchni, więc nikt nie przeszkadza.';
  if (setup.format === 'short') return lap;
  const cut = setup.cars > 5 ? 'Po Q1 odpada dwóch, po Q2 trzech' : 'Po Q1 i po Q2 odpada po jednym';
  const quali = `Kwalifikacje: wszyscy na wspólnym torze. ${cut}, a w Q3 walczycie o pierwsze pole.`;
  if (setup.format === 'full') return quali;
  const shorter =
    setup.laps <= SPRINT_NEEDS ? ` Główny wyścig ma w tym przebiegu co najmniej ${SPRINT_NEEDS} okrążeń.` : '';
  return `${lap} ${quali} Sprint ma ${lapsWord(sprintLaps(setup.laps))}, bez obowiązkowego postoju i z własnymi punktami.${shorter}`;
}

/** Kolejność sesji. Przed startem to zapowiedź, a w trakcie weekendu także to, co już się wydarzyło. */
export function Programme({ setup, weekend }: { setup: RaceSetup; weekend?: WeekendInfo | null }) {
  const all = sessionsOf(setup);
  const done = weekend?.results.length ?? 0;
  return (
    <ol className="prog" aria-label="Program weekendu">
      {all.map((p, i) => (
        <li key={p.id} data-session={p.id} className={weekend ? (i < done ? 'dn' : i === done ? 'nx2' : '') : ''}>
          <b>{p.name}</b>
          <span>
            {p.laps ? `${lapsWord(p.laps)}, ` : ''}
            {about(p.seconds)}
          </span>
          {p.points.length > 0 && <small>punkty: {p.points.join(', ')}</small>}
          {weekend && i < done && <Ic name="check" />}
        </li>
      ))}
      <li className="sum">
        <b>Razem</b>
        <span>{weekendTime(setup)}</span>
      </li>
    </ol>
  );
}

// ---- wyniki sesji ----
type Shown = Pick<Snapshot, 'people' | 'me'>;
const name = (s: Shown, id: string, humans: WeekendInfo['humans']) => <Drv d={shown(s.people[id]!, id in humans)} />;

/** Tabela treningu albo kwalifikacji. Przy kilku częściach każda ma swoją kolumnę. */
export function SessionTable({
  s,
  plan,
  result,
  humans,
}: {
  s: Shown;
  plan: SessionPlan;
  result: SessionResult;
  humans: WeekendInfo['humans'];
}) {
  const first = result.rows[0]?.time ?? null;
  const parts = plan.kind === 'quali' ? result.parts : [];
  return (
    <div className="scroll">
      <table className="rt" id="session-table">
        <thead>
          <tr>
            <th scope="col">Poz.</th>
            <th scope="col">Kierowca</th>
            {parts.length ? (
              parts.map((_, k) => (
                <th key={k} scope="col">
                  Q{k + 1}
                </th>
              ))
            ) : (
              <th scope="col">Czas</th>
            )}
            {!parts.length && <th scope="col">Strata</th>}
            <th scope="col">Opony</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r) => (
            <tr key={r.driverId} className={r.driverId === s.me ? 'me' : ''}>
              <td>{r.place}</td>
              <td>{name(s, r.driverId, humans)}</td>
              {parts.length ? (
                parts.map((rows, k) => {
                  const mine = rows.find((x) => x.driverId === r.driverId);
                  return <td key={k}>{mine ? (mine.time === null ? mine.note : clock(mine.time)) : DASH}</td>;
                })
              ) : (
                <>
                  <td>{r.time === null ? r.note : clock(r.time)}</td>
                  <td>
                    {r.time !== null && first !== null && r.place > 1
                      ? `+${(r.time - first).toFixed(3).replace('.', ',')}`
                      : DASH}
                  </td>
                </>
              )}
              <td>{r.compound ? <Ty c={r.compound} /> : DASH}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Wynik sprintu albo wyścigu w skrócie: miejsca, straty i punkty. */
function RaceTable({ s, result, humans }: { s: Shown; result: SessionResult; humans: WeekendInfo['humans'] }) {
  const first = result.rows[0]?.time ?? null;
  return (
    <div className="scroll">
      <table className="rt">
        <thead>
          <tr>
            <th scope="col">Poz.</th>
            <th scope="col">Kierowca</th>
            <th scope="col">Strata</th>
            <th scope="col">Pkt</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r) => (
            <tr key={r.driverId} className={r.driverId === s.me ? 'me' : ''}>
              <td>{r.place}</td>
              <td>{name(s, r.driverId, humans)}</td>
              <td>
                {r.time === null
                  ? 'nie ukończył'
                  : r.place === 1 || first === null
                    ? clock(r.time)
                    : `+${(r.time - first).toFixed(3).replace('.', ',')}`}
              </td>
              <td>
                <b>{r.points}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Pola startowe po karach, z powodem każdej zmiany. */
function GridCard({ s, grid, game }: { s: Shown; grid: readonly GridSlot[]; game: Game }) {
  const moved = grid.filter((g) => g.why);
  return (
    <>
      <h2>Pola startowe</h2>
      <ol className="slots" aria-label="Pola startowe">
        {grid.map((g) => (
          <li key={g.driverId} data-slot={g.slot} className={g.driverId === s.me ? 'me' : ''}>
            <b>{g.slot}</b>
            <CarTop game={game} id={g.driverId} person={s.people[g.driverId]!} width={6} />
            <span>
              {s.people[g.driverId]!.name}
              {g.slot !== g.qualified && <small>kwalifikacje: P{g.qualified}</small>}
            </span>
          </li>
        ))}
      </ol>
      {moved.length > 0 ? (
        <ul className="why">
          {moved.map((g) => (
            <li key={g.driverId}>
              <b>{s.people[g.driverId]!.name}</b>: {g.why}
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">Bez kar: każdy rusza z miejsca, które wywalczył w kwalifikacjach.</p>
      )}
    </>
  );
}

const SOURCE: Readonly<Record<Source, string>> = {
  own: 'Twoje okrążenia',
  field: 'okrążenia stawki',
  estimate: 'szacunek',
};
/** Trzy wnioski z treningu, każdy z podpisem, skąd pochodzi i na ilu okrążeniach się opiera. */
function Notes({ s, weekend }: { s: Snapshot; weekend: WeekendInfo }) {
  const study = studyOf(weekend, s.me, weekend.forecast);
  if (!study) return null;
  return (
    <section className="study" id="practice-study">
      <h2>Inżynier po treningu</h2>
      <ul className="why">
        {study.findings.map((f) => (
          <li key={f.topic} data-topic={f.topic}>
            <b>{TOPIC[f.topic]}</b> {f.text}
            <small>
              {SOURCE[f.source]}: {f.note}
            </small>
          </li>
        ))}
      </ul>
      <p className="hint">
        Twoje okrążenia pomiarowe: {study.laps}, w tym czyste: {study.clean}. Do porównań nie wchodzą okrążenia z
        błędem, ruchem, flagą i zmianą tempa.
      </p>
    </section>
  );
}
const TOPIC: Readonly<Record<Finding['topic'], string>> = {
  tyres: 'Opony.',
  stop: 'Zjazd.',
  where: 'Gdzie tracisz.',
};

const windowText = ({ from, to }: BriefPlan['stops'][number]): string => (from === to ? `${to}` : `${from}–${to}`);
/** Jeden plan z odprawy: opony, okna zjazdów i powód. */
function PlanCard({ title, plan }: { title: string; plan: BriefPlan }) {
  return (
    <li className="brief" data-first={plan.first}>
      <b>{title}</b>
      <span>
        {plan.parts.map(([c], i) => (
          <span key={i}>
            {i > 0 && ', potem '}
            <Ty c={c} /> {compoundName(c).toLowerCase()}
          </span>
        ))}
        {plan.stops.length
          ? `. Zjazd: okr. ${plan.stops.map(windowText).join(' i ')}.`
          : `, bez postoju${plan.saving ? `, co najmniej ${plan.saving} okr. na Oszczędzaj` : ''}.`}
      </span>
      {plan.why && <small>{plan.why}</small>}
    </li>
  );
}

/** Odprawa przed wyścigiem: opony na start, zalecany plan i druga możliwość. */
function StartTyres({ game, s, weekend, next }: { game: Game; s: Snapshot; weekend: WeekendInfo; next: SessionPlan }) {
  const { track, weather, laps } = weekend.setup;
  const sky = weather === 'dynamic' ? weekend.forecast : null;
  const road = sky ? skyRoad(track, laps, sky).road : getTrack(track, weather === 'rain', laps);
  const { best, other, all, limited } = briefFor(weekend, next, weekend.forecast, s.me);
  const tyres = compoundsOn(road);
  // gracz wybrał inne opony niż w obu planach: pokazuje się najlepszy plan właśnie dla nich
  const own = ![best?.first, other?.first].includes(s.startTyre) && all.find((p) => p.first === s.startTyre);
  return (
    <section id="race-brief">
      <h2>Opony na start</h2>
      <div className={`tyr n${tyres.length}`}>
        {tyres.map((c) => (
          <button
            key={c}
            type="button"
            data-tyre={c}
            className={s.startTyre === c ? 'on' : ''}
            aria-pressed={s.startTyre === c}
            onClick={() => tyres.length > 1 && game.chooseTyre(c)}
          >
            <Ty c={c} big />
            <b>{compoundName(c)}</b>
          </button>
        ))}
      </div>
      <h2>Plan na wyścig</h2>
      {best ? (
        <ul className="why briefs">
          <PlanCard title="Radzi inżynier" plan={best} />
          {other && <PlanCard title="Druga możliwość" plan={other} />}
          {own && <PlanCard title="Na wybranych oponach" plan={own} />}
        </ul>
      ) : (
        <p>Opony nie wystarczą do mety w zwykłym tempie. Oszczędzaj je od początku.</p>
      )}
      {limited && <p className="hint">{limited}</p>}
      <p className="hint">To propozycja. Zjazd w wyścigu zamawiasz sam, a okno zmienia się razem ze zużyciem opon.</p>
    </section>
  );
}

function Points({ s, weekend }: { s: Shown; weekend: WeekendInfo }) {
  const rows = pointsOf(weekend);
  const sprint = weekend.results.some((r) => r.id === 'sprint');
  if (!rows.length) return null;
  return (
    <section className="card">
      <h2>Punkty weekendu</h2>
      <table className="rt" id="weekend-points">
        <thead>
          <tr>
            <th scope="col">Poz.</th>
            <th scope="col">Kierowca</th>
            {sprint && <th scope="col">Sprint</th>}
            <th scope="col">Wyścig</th>
            <th scope="col">Razem</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.driverId} className={r.driverId === s.me ? 'me' : ''}>
              <td>{i + 1}</td>
              <td>{name(s, r.driverId, weekend.humans)}</td>
              {sprint && <td>{r.sprint}</td>}
              <td>{r.race}</td>
              <td>
                <b>{r.total}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const WHAT: Readonly<Record<SessionPlan['kind'], string>> = {
  practice:
    'Wybierasz program albo zostajesz w garażu. Czasy nie dają punktów ani pól startowych, a pominięcie treningu niczego nie zabiera.',
  lap: 'Każdy ma jedno okrążenie pomiarowe. Komputer jedzie pierwszy, więc znasz czas do pobicia.',
  quali: 'Wybierasz opony i chwilę wyjazdu. Możesz też wszystko zostawić inżynierowi.',
  race: 'Pięć świateł i ruszacie.',
};

/** Zasady kwalifikacji pełnym zdaniem, rozwijane, bo na co dzień wystarcza jedno zdanie obok. */
function QualiRules({ kind, cars }: { kind: SessionPlan['kind']; cars: number }) {
  if (kind !== 'lap' && kind !== 'quali') return null;
  const [first, second] = cutsFor(cars);
  return (
    <details className="rules">
      <summary>Zasady kwalifikacji</summary>
      <ul className="why">
        {kind === 'lap' ? (
          <>
            <li>Każdy rusza z tego samego miejsca, na rozgrzanych oponach i z tą samą wodą na torze.</li>
            <li>Auta jadą osobno, więc nikt nikogo nie przyhamuje ani nie dotknie.</li>
          </>
        ) : (
          <>
            <li>
              Q1 jedzie {cars} aut, do Q2 wchodzi {first}, a do Q3 {second}. Liczy się najlepszy czas danej części.
            </li>
            <li>Po końcu czasu możesz dokończyć okrążenie pomiarowe, które już trwa. Nowego nie zaczniesz.</li>
            <li>Na wolnym okrążeniu kierowca sam przepuszcza szybsze auta. Przytrzymanie rywala to 3 pola w tył.</li>
            <li>Po wypadku jest żółta flaga i auta zwalniają w tym miejscu. Kolizja z Twojej winy to 3 albo 5 pól.</li>
          </>
        )}
        <li>Wyjazd poza tor kasuje czas okrążenia.</li>
        <li>Przy takim samym czasie wyżej jest ten, kto miał go wcześniej. Kto nie ma czasu, jest na końcu.</li>
      </ul>
    </details>
  );
}

/** Zapowiedź weekendu przed pierwszą sesją: co po kolei, jak długo, za ile punktów i kto jedzie. */
export function WeekendIntro({ game, s, plan }: { game: Game; s: Snapshot; plan: RaceSetup }) {
  const season = s.round === null ? null : s.career.season;
  const [first] = sessionsOf(plan);
  return (
    <Screen name="start" scale={s.prefs.scale} picture={picture}>
      <div className="scr">
        <header className="lh">
          <div>
            <h1>{trackInfo(plan.track).name}: weekend</h1>
            <p className="lead">
              {season && `Runda ${s.round! + 1} z ${season.rounds.length}. `}
              {formatName(plan.format)}, wyścig na {lapsWord(plan.laps)}, {moodText(plan)}. Pole startowe wywalczysz w
              kwalifikacjach.
            </p>
          </div>
        </header>
        <Programme setup={plan} />
        <div className="cols st">
          <section className="card">
            <h2>Kto jedzie</h2>
            <ul className="slots field">
              {roster(plan.cars).map(({ id }) => (
                <li key={id} className={id === s.me ? 'me' : ''}>
                  <CarTop game={game} id={id} person={s.people[id]!} width={6} />
                  <span>{s.people[id]!.name}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <Forecast s={s} />
            <h2>Zaczynasz od: {first!.name.toLowerCase()}</h2>
            <p>{WHAT[first!.kind]}</p>
            <QualiRules kind={first!.kind} cars={plan.cars} />
            <p className="hint">{describe(plan)}</p>
            <p className="hint">
              Każdą sesję zaczynasz sprawnym autem i na świeżych oponach. Kary z kwalifikacji cofają na starcie, a
              wypadek w sprincie nie zabiera miejsca w głównym wyścigu. Między sesjami możesz wyjść z gry: weekend czeka
              w menu.
            </p>
          </section>
        </div>
      </div>
      <Foot>
        {s.net ? (
          <RoomStart game={game} s={s} />
        ) : (
          <>
            <a href={season ? '#sezon' : '#gp'}>Wstecz</a>
            <button className="pri go" onClick={() => game.begin()}>
              Zacznij: {first!.name}
            </button>
          </>
        )}
      </Foot>
    </Screen>
  );
}

/** Centrum weekendu między sesjami. W pokoju wygląda tak samo u wszystkich, a sesję zaczyna gospodarz. */
export function WeekendScreen({ game, s }: { game: Game; s: Snapshot }) {
  const { weekend } = s;
  if (!weekend) return <NoWeekend s={s} />;
  const { setup, results, humans } = weekend;
  const next = nextSession(weekend);
  const last = results.at(-1);
  const lastPlan = last && sessionsOf(setup).find((p) => p.id === last.id)!;
  const grid = next && gridOf(weekend, next.id);
  const practice = results.find((r) => r.id === 'practice');
  const winner = !next && pointsOf(weekend)[0];
  return (
    <Screen name="weekend" scale={s.prefs.scale} picture={picture}>
      <div className="scr">
        <header className="lh">
          <div>
            <h1>
              {trackInfo(setup.track).name}: {next ? next.name : 'koniec weekendu'}
            </h1>
            <p className="lead">
              {formatName(setup.format)}, {moodText(setup)}.{' '}
              {next
                ? `${WHAT[next.kind]}${weekend.from ? ` Zaczynasz od części ${weekend.from}, bo poprzednie są już rozegrane.` : ''}`
                : winner && `Najwięcej punktów: ${s.people[winner.driverId]!.name}, ${winner.total}.`}
            </p>
          </div>
        </header>
        <Programme setup={setup} weekend={weekend} />
        <div className="cols res">
          <section className="card">
            {last && lastPlan && (
              <>
                <h2>{lastPlan.name}: wyniki</h2>
                {lastPlan.kind === 'race' ? (
                  <RaceTable {...{ s, result: last, humans }} />
                ) : (
                  <SessionTable {...{ s, plan: lastPlan, result: last, humans }} />
                )}
              </>
            )}
            {grid && <GridCard {...{ s, grid, game }} />}
            {!last && !grid && <p>Wyniki każdej sesji pojawią się tutaj.</p>}
          </section>
          <section className="side">
            {next && (
              <div className="card">
                <h2>Przed Tobą: {next.name}</h2>
                <p>
                  {next.laps ? `${lapsWord(next.laps)}, ` : ''}
                  {about(next.seconds)}.
                </p>
                <Forecast s={s} />
                <QualiRules kind={next.kind} cars={setup.cars} />
                {next.kind === 'race' && <StartTyres {...{ game, s, weekend, next }} />}
                {practice && <Notes s={s} weekend={weekend} />}
              </div>
            )}
            <Points s={s} weekend={weekend} />
          </section>
        </div>
      </div>
      <Foot>
        {s.net ? (
          <>
            {s.net.host && <EndWeekend game={game} over={!next} />}
            <RoomStart game={game} s={s} />
          </>
        ) : (
          <>
            {s.forgetful && <p>Przeglądarka nie pozwoliła zapisać weekendu, więc nie zamykaj tej strony.</p>}
            <a href={s.round === null ? '#menu' : '#sezon'}>{s.round === null ? 'Menu' : 'Sezon'}</a>
            <EndWeekend game={game} over={!next} />
            {next?.kind === 'practice' && (
              <button id="skip-practice" onClick={() => game.skipPractice()}>
                Pomiń trening
              </button>
            )}
            {next ? (
              <button className="pri go" disabled={s.settling} onClick={() => game.runStage()}>
                {s.settling ? 'Reszta stawki kończy sesję' : `Zacznij: ${next.name}`}
              </button>
            ) : (
              s.round === null && (
                <button className="pri go" onClick={() => game.againWeekend()}>
                  Jeszcze raz ten sam weekend
                </button>
              )
            )}
          </>
        )}
      </Foot>
    </Screen>
  );
}

function EndWeekend({ game, over }: { game: Game; over: boolean }) {
  const [sure, setSure] = useState(false);
  return (
    <button
      id="end-weekend"
      onClick={() => (over || sure ? game.dropWeekend() : setSure(true))}
      onBlur={() => setSure(false)}
    >
      {over ? 'Zamknij weekend' : sure ? 'Na pewno zakończ, reszty sesji nie będzie' : 'Zakończ weekend'}
    </button>
  );
}

const NoWeekend = ({ s }: { s: Snapshot }) => (
  <Screen name="weekend" scale={s.prefs.scale} picture={picture}>
    <div className="scr">
      <h1>Weekend Grand Prix</h1>
      <p className="lead">{s.weekendProblem ?? 'Nie masz teraz rozpoczętego weekendu.'}</p>
    </div>
    <Foot>
      <a href="#menu">Menu</a>
      <a className="pri" href={s.net ? '#lobby' : '#gp'}>
        {s.net ? 'Wróć do pokoju' : 'Wybierz tor'}
      </a>
    </Foot>
  </Screen>
);

/** Koniec treningu albo kwalifikacji, jeszcze na tle toru. */
export function SessionResults({ game, s }: { game: Game; s: Snapshot }) {
  const { weekend, stage } = s;
  const result = weekend && stage && weekend.results.find((r) => r.id === stage.id);
  const place = result ? result.rows.findIndex((r) => r.driverId === s.me) + 1 : 0;
  const mine = result?.rows[place - 1];
  const next = weekend && nextSession(weekend);
  const grid = weekend && next && gridOf(weekend, next.id);
  const slot = grid?.find((g) => g.driverId === s.me);
  return (
    <Screen id="results" name="wyniki" scale={s.prefs.scale} picture={picture} label={`Wyniki: ${stage?.name ?? ''}`}>
      <div className="scr">
        <header className="lh">
          <div>
            <h1>
              {stage?.name}
              {place > 0 && stage?.kind !== 'practice' && `: P${place}`}
            </h1>
            <p className="lead">
              {mine &&
                (mine.time === null ? `Bez czasu: ${mine.note}. ` : `Twój najlepszy czas: ${clock(mine.time)}. `)}
              {slot && `Do sesji „${next!.name}” ruszasz z pola ${slot.slot}${slot.why ? ` (${slot.why})` : ''}.`}
            </p>
          </div>
        </header>
        <div className="cols res">
          <section className="card">
            {result && <SessionTable {...{ s, plan: stage!, result, humans: weekend!.humans }} />}
          </section>
          <section className="side">
            {result && stage!.kind === 'practice' && (
              <div className="card">
                <Notes s={s} weekend={weekend!} />
              </div>
            )}
            {weekend && (
              <div className="card">
                <Programme setup={weekend.setup} weekend={weekend} />
              </div>
            )}
          </section>
        </div>
      </div>
      <Foot>
        {s.net && !s.net.host && <p role="status">Następną sesję uruchamia gospodarz. Zostań na tej stronie.</p>}
        {s.net && <button onClick={() => game.leave()}>Opuść pokój</button>}
        {(!s.net || s.net.host) && (
          <button className="pri go" onClick={() => game.toStartScreen()}>
            {next ? `Dalej: ${next.name}` : 'Podsumowanie weekendu'}
          </button>
        )}
      </Foot>
    </Screen>
  );
}
