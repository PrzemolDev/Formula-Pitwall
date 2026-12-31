import { useState } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { PLAYER_ID } from '../../sim/setup.ts';
import { CAR_CHOICES, FORMAT_CHOICES, LAP_CHOICES, lapsOn } from '../../sim/setup.ts';
import {
  carsIn,
  nextRound,
  POINTS,
  ROUND_CHOICES,
  standings,
  type Mix,
  type RoundRow,
  type Season as SeasonData,
  type SeasonPlan,
} from '../../app/season.ts';
import { SPRINT_POINTS } from '../../rules/points.ts';
import { trackInfo, TRACKS } from '../../sim/track.ts';
import { Drv, Foot, Ic, Outline, Screen } from './parts.tsx';
import { LapsField } from './Rules.tsx';
import { formatName } from './Weekend.tsx';
import { SPRINT_NEEDS } from '../../weekend/weekend.ts';
import { StatsTable } from './Stats.tsx';
import { count, lapsWord, moodText, when, whereText } from './words.ts';
import { placeOf } from '../../app/history.ts';
import picture from './img/bahrain.jpg';

/** Mistrzostwa na tym komputerze: kalendarz, klasyfikacja po karach i kariera. */
export function SeasonScreen({ game, s }: { game: Game; s: Snapshot }) {
  const { season } = s.career;
  const next = season && nextRound(season);
  const [sure, setSure] = useState(false);
  const done = season ? season.rounds.filter((r) => r.result).length : 0;
  const upcoming = season && next !== null ? season.rounds[next]! : null;
  const champion = season && !upcoming ? standings(season)[0] : null;
  return (
    <Screen name="sezon" scale={s.prefs.scale} picture={picture}>
      <div className="scr">
        <header className="lh">
          <div>
            <h1>{season?.name ?? 'Mistrzostwa'}</h1>
            <p className="lead">
              {!season
                ? 'Kilka wyścigów, punkty za miejsca i jedna klasyfikacja. Sezon zapisuje się na tym komputerze.'
                : upcoming
                  ? `${done} z ${count(season.rounds.length, 'rundy', 'rund', 'rund')} za Tobą. Następna: ${trackInfo(upcoming.track).name}, ${moodText(upcoming)}.`
                  : `Koniec sezonu. ${champion?.id === PLAYER_ID ? 'Tytuł jest Twój!' : `Mistrzem zostaje ${champion?.name}.`}`}
            </p>
          </div>
          {upcoming && (
            <button className="pri go" onClick={() => game.prepareRound()} disabled={!!s.net || s.settling}>
              {s.settling
                ? 'Reszta stawki dojeżdża'
                : `${done || upcoming.sprint ? 'Kontynuuj' : 'Zacznij'}: runda ${next! + 1}`}
            </button>
          )}
        </header>
        {season ? <Calendar season={season} next={next} /> : null}
        <div className="cols res">
          {season ? <Table season={season} /> : <NewSeason game={game} />}
          <section className="side">
            <div className="card">
              <h2>Kariera: {s.nick ?? s.people[s.me]!.name}</h2>
              <StatsTable s={s} />
            </div>
            <div className="card">
              <h2>Zasady sezonu</h2>
              <p>
                Punkty: {POINTS.join(', ')}. Sprint: {SPRINT_POINTS.join(', ')}. Liczą się miejsca po karach, a rozbity
                bolid nie dostaje punktów.
              </p>
              <p>Remis: więcej zwycięstw, potem drugich miejsc i kolejnych, na końcu lepsza ostatnia runda.</p>
              <p>Każdą rundę jedzie się raz. Wyjście przed metą nie zapisuje wyniku.</p>
            </div>
            <Past game={game} s={s} />
          </section>
        </div>
      </div>
      <Foot>
        {s.net && <p>Wyjdź z pokoju, aby jechać w swoim sezonie</p>}
        <a href="#menu">Wstecz</a>
        {season && (
          <button
            id="end-season"
            onClick={() => {
              if (upcoming && !sure) return setSure(true);
              setSure(false);
              game.endSeason();
            }}
            onBlur={() => setSure(false)}
          >
            {!upcoming ? 'Zamknij sezon' : sure ? 'Na pewno porzuć sezon' : 'Porzuć sezon'}
          </button>
        )}
      </Foot>
    </Screen>
  );
}

const Calendar = ({ season, next }: { season: SeasonData; next: number | null }) => (
  <ol className={`cal n${season.rounds.length}`} aria-label="Kalendarz">
    {season.rounds.map((r, i) => {
      const place = r.result ? r.result.findIndex((x) => x.id === PLAYER_ID) + 1 : 0;
      const out = r.result?.[place - 1]?.out;
      return (
        <li key={i} className={r.result ? 'dn' : i === next ? 'nx2' : ''} data-round={i + 1}>
          <Outline track={r.track} />
          <b>{trackInfo(r.track).name}</b>
          <small>
            {r.result ? (out ? 'Ty: nie ukończono' : `Ty: P${place}`) : i === next ? 'następna' : `runda ${i + 1}`}
            <Ic name={r.timeOfDay === 'night' ? 'night' : 'sun'} />
            {r.weather !== 'dry' && <Ic name={r.weather === 'rain' ? 'rain' : 'shift'} />}
          </small>
        </li>
      );
    })}
  </ol>
);

const placeIn = (rows: readonly RoundRow[], id: string): string => {
  const i = rows.findIndex((x) => x.id === id);
  return rows[i]?.out ? 'odpada' : `P${i + 1}`;
};
function Table({ season }: { season: SeasonData }) {
  const rows = standings(season);
  if (!rows.length)
    return (
      <section className="card">
        <h2>Klasyfikacja</h2>
        <p>
          Pojawi się po pierwszej rundzie. {lapsLine(season)}, a {carsIn(season) - 1} rywali zostaje przez cały sezon.
        </p>
      </section>
    );
  const ridden = season.rounds.flatMap((r, i) => (r.result ? [{ name: trackInfo(r.track).name, i }] : []));
  return (
    <section className="card">
      <div className="scroll">
        <table className="rt" id="standings">
          <thead>
            <tr>
              <th scope="col">Poz.</th>
              <th scope="col">Kierowca</th>
              {ridden.map(({ name, i }) => (
                <th key={i} scope="col">
                  {i + 1}. {name}
                </th>
              ))}
              <th scope="col">Pkt</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className={r.id === PLAYER_ID ? 'me' : ''}>
                <td>{i + 1}</td>
                <td>
                  <Drv d={{ ...r, human: r.id === PLAYER_ID }} />
                </td>
                {ridden.map(({ i: k }) => {
                  const p = placeIn(season.rounds[k]!.result!, r.id);
                  const sprint = season.rounds[k]!.sprint?.find((x) => x.id === r.id)?.points;
                  return (
                    <td key={k}>
                      {p}
                      {sprint ? <small> +{sprint} sprint</small> : null}
                    </td>
                  );
                })}
                <td>
                  <b>{r.points}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Najdłuższe Grand Prix ze wszystkich torów w grze. */
const FULL = Math.max(...TRACKS.map((t) => t.laps));
const lapsLine = ({ laps, rounds }: SeasonData): string => {
  const all = [...new Set(rounds.map((r) => lapsOn(r.track, laps)))].sort((a, b) => a - b);
  return all.length === 1
    ? `Każda runda to ${lapsWord(all[0]!)}`
    : `Rundy mają od ${all[0]} do ${lapsWord(all.at(-1)!)}`;
};

const MIXES: ReadonlyArray<readonly [Mix, string]> = [
  ['never', 'Żadna'],
  ['every', 'Co któraś'],
  ['always', 'Wszystkie'],
];
function NewSeason({ game }: { game: Game }) {
  const [plan, setPlan] = useState<SeasonPlan>({
    name: '',
    rounds: 4,
    laps: 5,
    cars: 10,
    format: 'race',
    practice: false,
    night: 'every',
    rain: 'never',
    changing: 'never',
  });
  const row = <T extends string | number>(
    legend: string,
    key: keyof SeasonPlan,
    list: ReadonlyArray<readonly [T, string]>,
  ) => (
    <fieldset className="seg">
      <legend>{legend}</legend>
      {list.map(([id, name]) => (
        <button
          key={id}
          type="button"
          data-plan={`${key}-${id}`}
          className={plan[key] === id ? 'on' : ''}
          aria-pressed={plan[key] === id}
          onClick={() => setPlan({ ...plan, [key]: id })}
        >
          {name}
        </button>
      ))}
    </fieldset>
  );
  return (
    <form
      className="card season"
      onSubmit={(e) => {
        e.preventDefault();
        game.beginSeason(plan);
      }}
    >
      <h2>Nowy sezon</h2>
      <label htmlFor="sn">
        Nazwa
        <input
          id="sn"
          value={plan.name}
          maxLength={24}
          placeholder="Mój sezon"
          autoComplete="off"
          onChange={(e) => setPlan({ ...plan, name: e.target.value })}
        />
      </label>
      {row(
        'Liczba rund',
        'rounds',
        ROUND_CHOICES.map((n) => [n, String(n)] as const),
      )}
      {row('Dystans rundy', 'laps', [...LAP_CHOICES.map((n) => [n, String(n)] as const), [FULL, 'Pełne GP'] as const])}
      <LapsField value={plan.laps} max={FULL} set={(laps) => setPlan({ ...plan, laps })} />
      <p className="hint">Na torze z krótszym Grand Prix runda ma tyle okrążeń, ile prawdziwy wyścig.</p>
      {row(
        'Przebieg rundy',
        'format',
        FORMAT_CHOICES.map((id) => [id, formatName(id)] as const),
      )}
      {plan.format === 'sprint' && plan.laps < SPRINT_NEEDS && (
        <p className="hint">Rundy ze sprintem mają co najmniej {SPRINT_NEEDS} okrążeń głównego wyścigu.</p>
      )}
      {row(
        'Bolidy w stawce',
        'cars',
        CAR_CHOICES.map((n) => [n, String(n)] as const),
      )}
      {row('Rundy nocne', 'night', MIXES)}
      {row('Rundy w ulewie', 'rain', MIXES)}
      {row('Rundy ze zmienną pogodą', 'changing', MIXES)}
      <button className="pri">Rozpocznij sezon</button>
    </form>
  );
}

function Past({ game, s }: { game: Game; s: Snapshot }) {
  if (!s.career.past.length && !s.history.length) return null;
  return (
    <div className="card">
      {s.career.past.length > 0 && (
        <>
          <h2>Zakończone sezony</h2>
          <ul className="past">
            {s.career.past.map((p) => (
              <li key={p.id}>
                <b>{p.name}</b>
                <span>
                  P{p.place}, {p.points} pkt, mistrz: {p.champion}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {s.history.length > 0 && (
        <details>
          <summary>Ostatnie wyścigi</summary>
          <ul className="past">
            {s.history.slice(0, 12).map((r) => {
              const place = placeOf(r);
              return (
                <li key={r.id}>
                  <button type="button" className="lnk" onClick={() => game.showRecord(r)}>
                    {r.trackName}, P{place}
                  </button>
                  <span>
                    {when(r.at)}, {whereText(r)}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
