/** Wyniki: zaraz po mecie z bieżącego wyścigu, a z menu z zapisanej historii. Liczby pochodzą z symulacji, po karach. */
import type { Game, Snapshot } from '../../app/game.ts';
import {
  bestLap,
  duelOf,
  fastestOf,
  placeOf,
  type Moment,
  type RaceRecord,
  type ResultRow,
} from '../../app/history.ts';
import { POINTS, pointsFor, SPRINT_POINTS } from '../../rules/points.ts';
import { clock, DASH } from '../format.ts';
import { PASS_NAME } from '../Pit.tsx';
import { ruleText } from '../Stewards.tsx';
import { CarTop, Drv, Foot, Screen, Ty } from './parts.tsx';
import { duelText } from './Menu.tsx';
import { SessionResults } from './Weekend.tsx';
import { nextSession } from '../../weekend/weekend.ts';
import { HELPS, CAR_PACES } from './Rules.tsx';
import { count, lapsWord, moodName, seconds, when, whereText } from './words.ts';
import picture from './img/finish.jpg';

const rowOf = (r: RaceRecord, id: string): ResultRow => r.rows.find((x) => x.id === id)!;

function title(record: RaceRecord): string {
  const me = rowOf(record, record.me);
  const place = placeOf(record);
  if (me.out !== null) return 'Wypadek';
  return place === 1 ? 'Wygrana!' : place <= 3 ? `Podium. P${place}` : `Meta. P${place}`;
}
function story(record: RaceRecord): string {
  const me = rowOf(record, record.me);
  if (me.out !== null) return `Start z P${me.grid}, wypadek na okrążeniu ${me.lap}: ${me.out}.`;
  const place = placeOf(record);
  const ahead = record.rows[place - 2];
  const gap =
    ahead?.time != null && me.time !== null ? `, strata do ${ahead.name}: ${seconds(me.time - ahead.time, 3)}` : '';
  return `Start z P${me.grid}, ${me.time === null ? 'teraz' : 'meta na'} P${place}${gap}.`;
}

/** Strata jak w transmisji: zwycięzca ma pełny czas, reszta różnicę. */
function timeText(record: RaceRecord, r: ResultRow, i: number): string {
  if (r.out !== null) return 'nie ukończył';
  if (r.time === null) return 'jedzie';
  const first = record.rows[0]!;
  if (i === 0 || first.time === null) return clock(r.time);
  return `+${(r.time - first.time).toFixed(3).replace('.', ',')}`;
}
function Change({ by }: { by: number }) {
  if (by > 0) return <em className="u">▲ {by}</em>;
  if (by < 0) return <em className="d">▼ {-by}</em>;
  return <em>=</em>;
}

function Table({ record, points }: { record: RaceRecord; points: boolean }) {
  const fastest = fastestOf(record);
  return (
    <>
      <div className="scroll">
        <table className="rt">
          <thead>
            <tr>
              <th scope="col">Poz.</th>
              <th scope="col">Kierowca</th>
              <th scope="col">Strata</th>
              <th scope="col">Zmiana</th>
              <th scope="col">Opony</th>
              <th scope="col">Wyprz.</th>
              <th scope="col">Kontakty</th>
              <th scope="col">Kary</th>
              <th scope="col">Najl. okr.</th>
              {points && <th scope="col">Pkt</th>}
            </tr>
          </thead>
          <tbody>
            {record.rows.map((r, i) => {
              const best = bestLap(r);
              return (
                <tr key={r.id} className={r.id === record.me ? 'me' : ''}>
                  <td>{i + 1}</td>
                  <td>
                    <Drv d={r} />
                  </td>
                  <td>{timeText(record, r, i)}</td>
                  <td>
                    <Change by={r.grid - i - 1} />
                  </td>
                  <td>
                    <span className="set">
                      {r.tyres.map((c, k) => (
                        <Ty key={k} c={c} />
                      ))}
                    </span>
                  </td>
                  <td>{r.passes}</td>
                  <td>{r.contacts}</td>
                  <td>
                    {r.out !== null
                      ? `wypadek, okr. ${r.lap}`
                      : r.penalty
                        ? `+${r.penalty} s`
                        : r.served
                          ? `${r.served} s w boksie`
                          : DASH}
                  </td>
                  <td>
                    {best === null ? DASH : clock(best)}
                    {best !== null && best === fastest && ' ★'}
                  </td>
                  {points && (
                    <td>
                      <b>{pointsFor(record.session === 'sprint' ? SPRINT_POINTS : POINTS, i + 1, r.out !== null)}</b>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">
        ★ najszybsze okrążenie wyścigu. Czasy są już z karami.
        {record.carPace && ` Osiągi bolidów: ${CAR_PACES[record.carPace][0].toLowerCase()}.`}
        {record.help && ` Wyrównywanie rywalizacji: ${HELPS[record.help][0].toLowerCase()}.`}
      </p>
    </>
  );
}

const momentText = (record: RaceRecord, m: Moment): string => {
  const who = rowOf(record, m.who)?.name ?? '';
  const other = m.other ? (rowOf(record, m.other)?.name ?? '') : '';
  if (m.kind === 'pass') return `${who} wyprzedza: ${other}`;
  if (m.kind === 'retired') return `${who} rozbija bolid`;
  return m.kind === 'sc' ? 'Wyjeżdża Safety Car' : 'Wirtualny Safety Car';
};

function Side({ record, s }: { record: RaceRecord; s: Snapshot }) {
  const duel = duelOf(record, s.history);
  return (
    <section className="side">
      {duel && (
        <div className="card duel">
          <h2>Pojedynek</h2>
          <p className="vs">
            <Drv d={duel.me} />
            <em>
              {duel.score[0]} : {duel.score[1]}
            </em>
            <Drv d={duel.rival} />
          </p>
          <p>
            {duelText(record, duel.me, duel.rival)}.
            {duel.close > 0 && ` ${lapsWord(duel.close)} w odstępie poniżej 1,5 s.`} Bilans z zapisanych wyścigów.
          </p>
        </div>
      )}
      <div className="card">
        <h2>Ważne chwile</h2>
        {record.moments.length ? (
          <ol className="hl">
            {record.moments.map((m, i) => (
              <li key={i}>
                <b>{momentText(record, m)}</b>
                <small>
                  okrążenie {m.lap}
                  {m.corner && `, ${m.corner}`}
                </small>
              </li>
            ))}
          </ol>
        ) : (
          <p className="hint">Bez wyprzedzeń i wypadków.</p>
        )}
      </div>
    </section>
  );
}

const about = (record: RaceRecord): string =>
  [record.trackName, lapsWord(record.laps), moodName(record)].filter(Boolean).join(', ');

/** Powtórka tego wyniku. Gdy jej nie ma, przycisk mówi dlaczego. */
function ReplayButton({ game, s }: { game: Game; s: Snapshot }) {
  return (
    <button id="obejrzyj" disabled={s.noReplay !== null} title={s.noReplay ?? ''} onClick={() => game.openReplay()}>
      Obejrzyj powtórkę
    </button>
  );
}

/** Tabela nad wyścigiem. Pokazuje się po mecie gracza, a pozostali mogą jeszcze jechać. */
export function Results({ game, s }: { game: Game; s: Snapshot }) {
  if (s.session) return <SessionResults game={game} s={s} />;
  return <RaceResults game={game} s={s} />;
}
function RaceResults({ game, s }: { game: Game; s: Snapshot }) {
  const record = s.record!;
  const { stage, weekend } = s;
  const following = stage && weekend && nextSession(weekend);
  const racing = s.rows.filter((r) => r.finishTime === null && !r.out);
  const season = s.round === null ? null : s.career.season;
  const last = season && s.round === season.rounds.length - 1;
  return (
    <Screen id="results" name="wyniki" scale={s.prefs.scale} picture={picture} label="Wyniki wyścigu">
      <div className="scr">
        <header className="lh">
          <div>
            <h1>
              {stage?.id === 'sprint' && 'Sprint. '}
              {title(record)}
            </h1>
            <p className="lead">
              {season && `Runda ${s.round! + 1} z ${season.rounds.length}. `}
              {about(record)}. {story(record)}
            </p>
          </div>
          <CarTop game={game} id={s.me} person={s.people[s.me]!} width={16.5} />
        </header>
        <div className="cols res">
          <section className="card">
            <Table record={record} points={season !== null || stage !== null} />
            {racing.length > 0 && (
              <p role="status">
                Na torze: {racing.map((r) => `${s.people[r.id]!.name} (okr. ${r.lap}/${s.laps})`).join(', ')}.
              </p>
            )}
            <Decisions s={s} />
          </section>
          <Side record={record} s={s} />
        </div>
      </div>
      <Foot>
        <p role="status">
          {s.net
            ? s.net.host
              ? s.net.room?.waiting && `${s.net.room.waiting}. Wróć do pokoju, żeby zwolnić miejsce.`
              : stage
                ? 'Dalszy ciąg weekendu uruchamia gospodarz. Zostań na tej stronie.'
                : 'Rewanż uruchamia gospodarz. Zostań na tej stronie.'
            : s.trial
              ? 'Próba nie trafia do historii wyścigów'
              : s.forgetful
                ? 'Przeglądarka nie pozwoliła zapisać tego wyniku'
                : ''}
        </p>
        {racing.length > 0 && <button onClick={() => game.showResults(false)}>Obserwuj końcówkę</button>}
        {s.canPodium && <button onClick={() => game.openPodium()}>Podium</button>}
        <ReplayButton game={game} s={s} />
        {!s.net && !season && !stage && <button onClick={() => game.toStartScreen()}>Menu</button>}
        {s.net && <button onClick={() => game.leave()}>Opuść pokój</button>}
        {s.net?.host && !stage && <button onClick={() => game.toStartScreen()}>Wszyscy do pokoju</button>}
        {stage ? (
          (!s.net || s.net.host) && (
            <button className="pri go" onClick={() => game.toStartScreen()}>
              {following && following.id !== stage.id ? `Dalej: ${following.name}` : 'Podsumowanie weekendu'}
            </button>
          )
        ) : season ? (
          <button className="pri go" onClick={() => game.toStartScreen()}>
            {last ? 'Koniec sezonu' : 'Klasyfikacja i następna runda'}
          </button>
        ) : (
          (!s.net || s.net.host) && (
            <button
              className="pri go"
              onClick={() => game.restart()}
              disabled={!!s.net?.room?.waiting || !!s.net?.starting}
            >
              {s.net ? 'Rewanż w tym samym pokoju' : s.trial ? 'Powtórz próbę' : 'Rewanż'}
            </button>
          )
        )}
      </Foot>
    </Screen>
  );
}

/** Zapisany wyścig z historii. */
export function SavedResult({ game, s }: { game: Game; s: Snapshot }) {
  const { record } = s;
  return (
    <Screen name="wyniki" scale={s.prefs.scale} picture={picture}>
      <div className="scr">
        <header className="lh">
          <div>
            <h1>{record ? title(record) : 'Wyniki'}</h1>
            <p className="lead">
              {record
                ? `${about(record)}, ${when(record.at)}, ${whereText(record)}. ${story(record)}`
                : 'Pierwszy ukończony wyścig pojawi się tutaj.'}
            </p>
          </div>
        </header>
        {record && (
          <div className="cols res">
            <section className="card">
              <Table record={record} points={record.where === 'sezon' || record.session !== undefined} />
              <p className="hint">Zapisane wyścigi: {count(s.history.length, 'wyścig', 'wyścigi', 'wyścigów')}.</p>
            </section>
            <Side record={record} s={s} />
          </div>
        )}
      </div>
      <Foot>
        {record && s.noReplay && <p>{s.noReplay}</p>}
        <button onClick={() => history.back()}>Wstecz</button>
        {record && <ReplayButton game={game} s={s} />}
        {record && !s.net ? (
          <button className="pri go" onClick={() => game.repeat(record)}>
            Rewanż na torze {record.trackName}
          </button>
        ) : (
          <a className="pri" href={s.net ? '#lobby' : '#gp'}>
            {s.net ? 'Wróć do pokoju' : 'Wybierz tor'}
          </a>
        )}
      </Foot>
    </Screen>
  );
}

const OUTCOME = { penalty: 'kara', warning: 'ostrzeżenie', racing: 'bez kary', none: 'bez kary' } as const;

/** Decyzje sędziów z powodem, miejscem i przepisem. Kary są już doliczone do czasów w tabeli. */
function Decisions({ s }: { s: Snapshot }) {
  if (!s.decisions.length) return <p className="hint">Sędziowie: bez kar i ostrzeżeń.</p>;
  const name = (id: string): string => s.people[id]!.name;
  return (
    <section className="verdicts" aria-label="Decyzje sędziów">
      <h2 className="next">Decyzje sędziów</h2>
      <ul>
        {s.decisions.map((d) => (
          <li key={d.id} className={d.outcome}>
            <b>
              {name(d.driverId)}
              {d.otherId && d.outcome === 'racing' ? ` i ${name(d.otherId)}` : ''}:{' '}
              {d.pass
                ? PASS_NAME[d.pass].toLowerCase()
                : d.outcome === 'penalty'
                  ? `+${d.seconds} s`
                  : OUTCOME[d.outcome]}
              .
            </b>{' '}
            {d.reason[0]!.toUpperCase() + d.reason.slice(1)}
            {d.otherId && d.outcome !== 'racing' ? `, ${name(d.otherId)}` : ''}. Okr. {d.lap}, {d.corner}.{' '}
            <small>{ruleText(d.rule)}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
