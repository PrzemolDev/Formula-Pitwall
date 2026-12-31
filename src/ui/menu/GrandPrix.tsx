import { useState } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { TRIALS, type Trial } from '../../sim/pit/trials.ts';
import type { RaceSetup } from '../../sim/setup.ts';
import { TRACKS, trackInfo } from '../../sim/track.ts';
import { Forecast } from './Forecast.tsx';
import { FlagMark, Foot, Ic, Outline, Screen } from './parts.tsx';
import { FormatPick, weekendTime } from './Weekend.tsx';
import { CarsPick, LapsPick, LayoutPick, MoodPick, MoreRules, ScenarioPick } from './Rules.tsx';
import { going, seatsLost } from './Rooms.tsx';
import { count, kilometres, lapsWord, minutes, placeInfo, skyText } from './words.ts';

/** Wybór toru i zasad. Karty powstają z listy torów gry, więc nowy tor pojawia się tu sam. */
export function GrandPrix({ game, s }: { game: Game; s: Snapshot }) {
  const room = s.net?.room;
  const setup: RaceSetup = room ?? s.setup;
  const change = (part: Partial<RaceSetup>, move?: boolean): void =>
    room ? game.client!.setup(part, move) : game.prepare(part);
  const disabled = !!room && (!s.net!.host || room.phase === 'race' || going(room));
  const rules = { setup, change, disabled };
  const { name, length } = trackInfo(setup.track);
  const place = placeInfo(setup.track);
  return (
    <Screen name="gp" scale={s.prefs.scale}>
      <div
        className="gpbg"
        style={place.picture ? { backgroundImage: `url("${place.picture}")` } : { background: place.color }}
      />
      <div className="scr gpv">
        <div className="gpt">
          <section className="gpd">
            <h1>{name}</h1>
            <p className="lead">
              <FlagMark flag={place.flag} /> {place.country}, {kilometres(length)}, {lapsWord(setup.laps)}
            </p>
            {place.label && (
              <p className="hint" id="tor-dodatkowy">
                <b>{place.label}.</b> {place.event}.
              </p>
            )}
            <Outline track={setup.track} big />
            <ul>
              <li>
                <Ic name={setup.timeOfDay === 'night' ? 'night' : 'sun'} />
                <b>
                  {setup.timeOfDay === 'night' ? 'Noc' : 'Dzień'}, {skyText(setup.weather)}
                </b>
              </li>
              <li>
                <Ic name="map" />
                {place.about}
              </li>
              <li>
                <Ic name="tip" />
                {place.tip}
              </li>
            </ul>
            <p className="hint">
              {count(setup.cars - (room?.players.length ?? 1), 'bolid', 'bolidy', 'bolidów')} komputera,{' '}
              {setup.format === 'race' ? `około ${minutes(setup)}` : weekendTime(setup)}. Otoczenie toru: © autorzy
              OpenStreetMap, Overture Maps, Copernicus, licencja ODbL. {place.credit ?? 'Nitka: f1-circuits, MIT.'}
            </p>
          </section>
          <section className="card gpo">
            <FormatPick {...rules} />
            <LapsPick {...rules} />
            <CarsPick {...rules} sitting={room ? seatsLost(room, s.people) : []} />
            <MoodPick {...rules} />
            <Forecast s={s} />
            <ScenarioPick {...rules} noRivals={(room?.players.length ?? 1) >= setup.cars} />
            <details>
              <summary>Zasady: start, DRS, zderzenia, postoje</summary>
              <LayoutPick {...rules} />
              <MoreRules {...rules} />
            </details>
            {!room && <Trials game={game} />}
          </section>
        </div>
        <div className="gpc" role="group" aria-label="Tor">
          {TRACKS.map((t) => {
            const { picture, color, flag, short, label } = placeInfo(t.id);
            const on = t.id === setup.track;
            return (
              <button
                key={t.id}
                type="button"
                data-track={t.id}
                className={on ? 'on' : ''}
                aria-pressed={on}
                disabled={disabled}
                onClick={() => change({ track: t.id })}
                style={
                  picture
                    ? { backgroundImage: `linear-gradient(#0000 45%, #131416e6), url("${picture}")` }
                    : { backgroundColor: color }
                }
              >
                {!picture && <Outline track={t.id} />}
                <b>{short ?? t.name}</b>
                <span>
                  <FlagMark flag={flag} /> {kilometres(t.length)}, {t.laps} okr.
                </span>
                {label && <small>{label}</small>}
              </button>
            );
          })}
        </div>
      </div>
      <Foot>
        {room && !s.net!.host && <p>Tor wybiera gospodarz</p>}
        <a href={room ? '#pokoj' : '#menu'}>Wstecz</a>
        <a className="pri choose" href={room ? '#lobby' : '#start'}>
          {disabled ? 'Wróć do pokoju' : `Wybierz ${name}`}
        </a>
      </Foot>
    </Screen>
  );
}

/** Powtarzalne sytuacje do przećwiczenia. Nie są wyścigami, więc nie trafiają do historii. */
function Trials({ game }: { game: Game }) {
  const [open, setOpen] = useState(false);
  const button = (t: Trial) => (
    <button key={t.id} type="button" id={`t-${t.id}`} onClick={() => game.startTrial(t.id)}>
      <b>{t.name}</b>
      <span>{t.note}</span>
    </button>
  );
  return (
    <details className="trials" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Próby: postój i wypadek</summary>
      <p className="hint">Postój: zaczynasz kilkanaście sekund przed zjazdem i sam naciskasz BOX.</p>
      <div className="pick n2">{TRIALS.filter((t) => t.from === undefined).map(button)}</div>
      <p className="hint">Wypadek: opona rywala pęka kilka sekund po starcie próby. Dalej o wszystkim decyduje gra.</p>
      <div className="pick n2">{TRIALS.filter((t) => t.from !== undefined).map(button)}</div>
    </details>
  );
}
