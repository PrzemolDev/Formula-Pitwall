/** Odtwarzacz powtórki: lista ważnych chwil, pasek czasu, prędkości i kamery. */
import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import type { Highlight, HighlightKind } from '../../app/replay/moments.ts';
import { RATES } from '../../app/replay/player.ts';
import type { ReplayRow, ReplayView } from '../../app/replay/view.ts';
import { LIGHTS_OUT_STEP } from '../../sim/race.ts';
import { STEPS_PER_SECOND } from '../../sim/params.ts';
import { clock, gapText, kmh } from '../format.ts';
import { Icon } from '../Icon.tsx';
import { TyreMark } from '../Pit.tsx';
import { CameraBar } from './CameraBar.tsx';
import './broadcast.css';

const KIND: Readonly<Record<HighlightKind, string>> = {
  start: 'Start',
  pass: 'Wyprzedzenie',
  fight: 'Walka',
  contact: 'Kontakt',
  spin: 'Obrót',
  crash: 'Wypadek',
  services: 'Służby zabierają bolid',
  sc: 'Safety Car',
  vsc: 'Wirtualny Safety Car',
  pit: 'Postój',
  finish: 'Meta',
};
export function momentText(m: Highlight, people: ReplayView['people']): string {
  const who = people[m.who]?.name ?? '';
  const other = m.other ? (people[m.other]?.name ?? '') : '';
  if (m.kind === 'pass') return m.swaps > 1 ? `${who} i ${other}, zmiany pozycji: ${m.swaps}` : `${who} przed ${other}`;
  if (m.kind === 'fight') return `${who} naciska: ${other}`;
  if (m.kind === 'contact') return `${who} i ${other}`;
  if (m.kind === 'pit') return `${who}, P${m.places[0]} i powrót na P${m.places[1]}`;
  if (m.kind === 'finish') return `Wygrywa ${who}`;
  if (m.kind === 'start') return 'Światła gasną';
  return m.kind === 'sc' || m.kind === 'vsc' ? 'Neutralizacja' : who;
}
/** Czas od zgaśnięcia świateł. */
const at = (step: number): string => {
  const seconds = (step - LIGHTS_OUT_STEP) / STEPS_PER_SECOND;
  return seconds < 0 ? `-0:${String(Math.min(59, Math.ceil(-seconds))).padStart(2, '0')}` : clock(seconds, 0);
};
const FLAG = { yellow: 'Żółta flaga', sc: 'Safety Car', vsc: 'VSC' } as const;
const STATE: Readonly<Record<ReplayRow['state'], string>> = {
  racing: '',
  pit: 'boks',
  finished: 'meta',
  out: 'odpada',
};

export function Replay({ game, s, r }: { game: Game; s: Snapshot; r: ReplayView }) {
  if (r.problem || !r.ready)
    return (
      <section id="powtorka" className="czeka" role="status">
        <div>
          <b>{r.problem ? 'Nie można pokazać powtórki' : 'Przygotowuję powtórkę'}</b>
          {r.problem ? (
            <p>{r.problem}</p>
          ) : (
            <i style={{ '--p': r.progress } as CSSProperties}>
              <u />
            </i>
          )}
          <button onClick={() => game.closeReplay()}>Wróć do wyników</button>
        </div>
      </section>
    );
  if (!s.hud)
    return (
      <button className="showhud" onClick={() => game.toggleHud()}>
        <Icon name="eye" /> Pokaż panele
      </button>
    );
  return (
    <section id="powtorka" aria-label="Powtórka wyścigu">
      <header data-edge="top">
        <b className="znak">Powtórka</b>
        <span>
          {r.track}, okr. <b>{r.lap}</b>/{r.laps}
        </span>
        {r.flag && <em className={r.flag}>{FLAG[r.flag]}</em>}
        <button onClick={() => game.closeReplay()} title="Wróć do wyników (Esc)">
          <Icon name="close" /> Zamknij
        </button>
      </header>
      <Order game={game} s={s} r={r} />
      <Moments game={game} r={r} />
      <Player game={game} s={s} r={r} />
    </section>
  );
}

function Order({ game, s, r }: { game: Game; s: Snapshot; r: ReplayView }) {
  return (
    <ol className="kolejnosc" data-edge="left" aria-label="Kolejność">
      {r.rows.map((row) => {
        const { code, look, name } = r.people[row.id]!;
        return (
          <li key={row.id}>
            <button
              aria-pressed={s.follow === row.id}
              className={row.id === r.me ? 'ja' : ''}
              onClick={() => game.watch(row.id)}
              title={`Pokaż: ${name}`}
            >
              <b>{row.position}</b>
              <i style={{ background: look.c1 }} />
              <span>{code}</span>
              <TyreMark compound={row.tyre} />
              <em>
                {STATE[row.state] ||
                  (s.follow === row.id
                    ? `${kmh(row.speed)} km/h`
                    : row.position === 1
                      ? 'lider'
                      : gapText(row.toLeader, 1, true))}
              </em>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Moments({ game, r }: { game: Game; r: ReplayView }) {
  return (
    <aside className="chwile" aria-label="Ważne chwile">
      <h2>Ważne chwile</h2>
      <ol>
        {r.moments.map((m) => (
          <li key={`${m.kind}${m.step}${m.who}`}>
            <button aria-pressed={r.moment === m} onClick={() => game.openMoment(m)}>
              <time>{at(m.step)}</time>
              <span>
                <b>{KIND[m.kind]}</b>
                <small>
                  {momentText(m, r.people)}
                  {m.corner && `, ${m.corner}`}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <button className="same" aria-pressed={r.only} onClick={() => game.playMoments(!r.only)}>
        {r.only ? 'Oglądaj cały wyścig' : 'Odtwórz same ważne chwile'}
      </button>
    </aside>
  );
}

function Player({ game, s, r }: { game: Game; s: Snapshot; r: ReplayView }) {
  const bar = useRef<HTMLDivElement>(null);
  const resume = useRef(false);
  const last = Math.max(1, r.last);
  const to = (e: PointerEvent): void => {
    const { left, width } = bar.current!.getBoundingClientRect();
    game.seekReplay(Math.max(0, Math.min(1, (e.clientX - left) / width)) * last);
  };
  const down = (e: PointerEvent): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    resume.current = r.playing;
    if (r.playing) game.toggleReplay();
    to(e);
  };
  const up = (): void => {
    if (resume.current) game.toggleReplay();
    resume.current = false;
  };
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Home') game.seekReplay(0);
    else if (e.key === 'End') game.seekReplay(last);
    else return;
    e.preventDefault();
  };
  return (
    <footer data-edge="bottom">
      <div
        className="pasek"
        ref={bar}
        role="slider"
        tabIndex={0}
        aria-label="Chwila wyścigu"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={r.step}
        aria-valuetext={at(r.step)}
        onPointerDown={down}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && to(e)}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
      >
        <i style={{ width: `${(100 * r.step) / last}%` }} />
        {r.moments.map((m) => (
          <u
            key={`${m.kind}${m.step}${m.who}`}
            className={m.kind}
            style={{ left: `${(100 * m.step) / last}%` }}
            title={KIND[m.kind]}
          />
        ))}
      </div>
      <div className="przyciski">
        <button onClick={() => game.skipReplay(-10)} title="10 sekund wstecz (strzałka w lewo: 5 s)">
          −10 s
        </button>
        <button className="graj" onClick={() => game.toggleReplay()} title="Spacja">
          <Icon name={r.playing ? 'pause' : 'play'} />
          {r.playing ? 'Pauza' : 'Odtwórz'}
        </button>
        <button onClick={() => game.skipReplay(10)} title="10 sekund do przodu (strzałka w prawo: 5 s)">
          +10 s
        </button>
        <span className="czas">
          <b>{at(r.step)}</b> / {at(r.last)}
        </span>
        <span className="tempo" role="group" aria-label="Prędkość odtwarzania">
          {RATES.map((rate) => (
            <button key={rate} aria-pressed={r.rate === rate} onClick={() => game.setReplayRate(rate)}>
              {String(rate).replace('.', ',')}×
            </button>
          ))}
        </span>
        <CameraBar game={game} s={s} />
        <button className="moj" onClick={() => game.backToMe()} title="Mój bolid i zwykła kamera">
          <Icon name="back" /> Mój bolid
        </button>
      </div>
    </footer>
  );
}
