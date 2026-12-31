import type { Game, Snapshot } from '../../app/game.ts';
import { compoundsOn } from '../../sim/params.ts';
import { compoundName, compoundNote } from '../../sim/pit/names.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { steadyOn } from '../../sim/forecast.ts';
import { roster, skyRoad, skyStarts, startOrder, type RaceSetup } from '../../sim/setup.ts';
import { getTrack, trackInfo } from '../../sim/track.ts';
import { lapsText } from '../format.ts';
import { Forecast } from './Forecast.tsx';
import { CarTop, Foot, Screen, Ty } from './parts.tsx';
import { life, plansFor } from './plans.ts';
import { RoomStart } from './Rooms.tsx';
import { WeekendIntro } from './Weekend.tsx';
import { characterOf, count, lapsWord, moodText } from './words.ts';
import picture from './img/monza.jpg';

/** Pola startowe: ustawienie, pierwsze opony i plany policzone z prawdziwego zużycia. */
export function StartGrid({ game, s }: { game: Game; s: Snapshot }) {
  const plan = s.net?.room ?? s.plan;
  return plan.format === 'race' ? <RaceGrid {...{ game, s, plan }} /> : <WeekendIntro {...{ game, s, plan }} />;
}
function RaceGrid({ game, s, plan }: { game: Game; s: Snapshot; plan: RaceSetup }) {
  const track = getTrack(plan.track, plan.weather === 'rain', plan.laps);
  const sky = plan.weather === 'dynamic' ? s.forecast : null;
  const wet = sky && skyRoad(plan.track, plan.laps, sky);
  const road = wet ? wet.road : track;
  const tyres = compoundsOn(road);
  const chosen = plan.weather === 'rain' ? 'W' : s.startTyre;
  const plans = plansFor(road, plan.laps, sky ? skyStarts(plan.track, plan.laps, sky) : undefined);
  const lasting = (c: Compound): number => (wet ? steadyOn(road, c, wet.level).life : life(track, c));
  const all = roster(plan.cars).map((d) => d.id);
  const order = s.net ? all : startOrder(s.me, s.startPlace, all);
  const choice = [!s.net && 'pole startowe', tyres.length > 1 && 'pierwsze opony'].filter(Boolean).join(' i ');
  const season = s.round === null ? null : s.career.season;
  return (
    <Screen name="start" scale={s.prefs.scale} picture={picture}>
      <div className="scr">
        <header className="lh">
          <div>
            <h1>Pola startowe</h1>
            <p className="lead">
              {season && `Runda ${s.round! + 1} z ${season.rounds.length}. `}
              {trackInfo(plan.track).name}, {lapsWord(plan.laps)}, {moodText(plan)}. {choice && `Wybierz ${choice}. `}
              {choice ? 'Potem pięć' : 'Pięć'} świateł i ruszacie.
            </p>
          </div>
          <div className="lights" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((n) => (
              <i key={n} />
            ))}
          </div>
        </header>
        <div className="cols st">
          <section className={`card gridc n${order.length}`}>
            {!s.net && (
              <fieldset className={`pick place n${order.length}`}>
                <legend>Twoje pole startowe</legend>
                {order.map((id, i) => (
                  <button
                    key={i}
                    type="button"
                    data-place={i + 1}
                    className={id === s.me ? 'on' : ''}
                    aria-pressed={id === s.me}
                    onClick={() => game.choosePlace(i + 1)}
                  >
                    <b>P{i + 1}</b>
                  </button>
                ))}
              </fieldset>
            )}
            <ol aria-label="Ustawienie na starcie">
              {order.map((id, i) => (
                <li key={id} className={id === s.me ? 'me' : ''}>
                  <b>{i + 1}</b>
                  <CarTop game={game} id={id} person={s.people[id]!} width={9.5} />
                  <span>
                    {s.people[id]!.name}
                    <Character of={characterOf(id, plan)} />
                  </span>
                </li>
              ))}
            </ol>
          </section>
          <section className="card">
            <Forecast s={s} />
            <h2>Pierwsze opony</h2>
            <div className={`tyr n${tyres.length}`}>
              {tyres.map((c) => (
                <button
                  key={c}
                  type="button"
                  data-tyre={c}
                  className={chosen === c ? 'on' : ''}
                  aria-pressed={chosen === c}
                  onClick={() => plan.weather !== 'rain' && game.chooseTyre(c)}
                >
                  <Ty c={c} big />
                  <b>{compoundName(c)}</b>
                  <span>ok. {lapsText(lasting(c))}</span>
                </button>
              ))}
            </div>
            <h2>{plans.length > 1 ? 'Sensowne plany' : 'Plan'}</h2>
            <div className="plans">
              {plans.map(({ parts, behind, saving }) => (
                <div key={parts[0]![0]} className={parts[0]![0] === chosen ? 'on' : ''}>
                  <p>
                    <b>{planName(parts.map(([c]) => compoundName(c)))}</b>
                    <small>{compoundNote(parts[0]![0])}</small>
                    <em>
                      {parts.length === 1 ? 'bez postoju' : count(parts.length - 1, 'postój', 'postoje', 'postojów')}
                      {saving > 0 && `, min. ${saving} okr. na Oszczędzaj`}
                      {behind >= 0.5 && Number.isFinite(behind) && `, +${Math.round(behind)} s`}
                    </em>
                  </p>
                  <i>
                    {parts.map(([c, laps], i) => (
                      <u key={i} className={c} style={{ flex: laps }}>
                        {c} {laps} okr.
                      </u>
                    ))}
                  </i>
                </div>
              ))}
            </div>
            <p className="hint">
              Szacunek dla normalnego tempa i wolnej drogi. W walce opony zużywają się szybciej.
              {plan.weather === 'rain' && ' Ulewa trwa przez cały wyścig.'}
              {sky && ' Plany zakładają, że prognoza się sprawdzi, a w wyścigu inżynier liczy je od nowa.'}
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
              Do wyścigu
            </button>
          </>
        )}
      </Foot>
    </Screen>
  );
}

/** Zapowiedź sposobu jazdy pod nazwiskiem, gdy w tym wyścigu kierowcy mają różne charaktery. */
const Character = ({ of }: { of: readonly [string, string] | null }) => of && <small title={of[1]}>{of[0]}</small>;

const planName = (names: readonly string[]): string =>
  new Set(names).size === 1
    ? `${names[0]}${names.length > 1 ? `, ${names.length} komplety` : ''}`
    : names.map((n, i) => (i ? n.toLowerCase() : n)).join(names.length > 2 ? ', ' : ', potem ');
