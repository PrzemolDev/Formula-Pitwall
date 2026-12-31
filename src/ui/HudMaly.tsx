import { useState, type CSSProperties } from 'react';
import type { DamageView } from '../app/damage-view.ts';
import type { CarRow, Game, Snapshot } from '../app/game.ts';
import { keyName } from '../app/keys.ts';
import type { DrsStatus } from '../sim/drs.ts';
import { FIA } from '../rules/fia2025.ts';
import type { Tempo } from '../sim/params.ts';
import { SAFETY_CAR_ID } from '../sim/seen.ts';
import { clock, DASH, FEEL_NAME, gapText, kmh, lapsText, TEMPO_NAME } from './format.ts';
import { CameraBar } from './broadcast/CameraBar.tsx';
import { Icon } from './Icon.tsx';
import { Pit, TyreMark, rivalStop } from './Pit.tsx';
import { press } from './press.ts';
import { DrsPicker, FilmPicker } from './RaceOptions.tsx';
import { QualityPicker } from './Settings.tsx';
import { FlagBanner, StewardPanel } from './Stewards.tsx';
import { Mute, Radio, Volume } from './Sound.tsx';
import { shortTable, SHORT_TABLE } from './hud/model.ts';
import { TrackMap } from './TrackMap.tsx';
import { skyText } from './menu/words.ts';
import { SessionRun, SessionTower } from './Session.tsx';
import { nowText } from './weather.ts';
import css from './hud-maly.css?inline';

/** Ten kierowca już nie jedzie: minął metę albo rozbił auto. */
const done = (r: CarRow): boolean => r.finishTime !== null || r.out !== null;

/**
 * HUD na telefon i małe okno. Jego arkusz dołącza się razem z nim, bo część nazw jest wspólna z dużym HUD-em
 * (src/ui/hud), a reguły nie mogą się mieszać.
 */
export const SmallHud = (p: { game: Game; s: Snapshot }) => (
  <>
    <style>{css}</style>
    <Panels {...p} />
  </>
);

function Panels({ game, s }: { game: Game; s: Snapshot }) {
  const me = s.rows.find((r) => r.id === s.me)!;
  if (!s.hud)
    return (
      <>
        <button
          className="showhud"
          onClick={() => game.toggleHud()}
          title={`Pokaż interfejs (F1 lub ${keyName(s.keys.hud)})`}
        >
          <Icon name="eye" /> Pokaż panele
        </button>
        {done(me) && <Finished game={game} s={s} me={me} />}
        <News game={game} s={s} />
        <Lights s={s} />
      </>
    );
  const v = s.session;
  if (v)
    return (
      <div id="hud">
        <SessionTower {...{ game, s, v, small: true }} />
        <Tools game={game} s={s} />
        <SessionRun {...{ game, s, v, small: true }} />
        <News game={game} s={s} />
      </div>
    );
  return (
    <div id="hud">
      <Strip s={s} me={me} />
      <Tower game={game} s={s} />
      <Board s={s} me={me} />
      <Tools game={game} s={s} />
      <Commands game={game} s={s} me={me} />
      <Pit game={game} s={s} />
      {done(me) ? <Finished game={game} s={s} me={me} /> : s.follow !== s.me && <Watching game={game} s={s} />}
      <News game={game} s={s} />
      <Lights s={s} />
    </div>
  );
}

function Strip({ s, me }: { s: Snapshot; me: CarRow }) {
  return (
    <section id="strip" data-edge="top">
      <span className="lap">
        Okr. <b>{Math.max(1, me.lap)}</b>/{s.laps}
      </span>
      <span className="racetime">
        <small>Czas wyścigu</small>
        <b>{s.time > 0 ? clock(me.finishTime ?? s.time, 0) : '0:00'}</b>
      </span>
      <span className="where">
        <b>{s.track.name}</b>
        <small>
          {s.weather ? nowText(s.weather) : skyText(s.mood.weather)}
          {s.mood.timeOfDay === 'night' && ', noc'}
        </small>
      </span>
      {s.rate !== 1 && (
        <span className="rate" title="Przyspieszenie czasu z panelu F2">
          ×{s.rate}
        </span>
      )}
      {s.net && s.net.ping !== null && (
        <span className={`ping${s.net.ping > 250 ? ' slow' : ''}`} title="Opóźnienie połączenia z gospodarzem">
          <small>Łącze</small>
          <b>{s.net.ping} ms</b>
        </span>
      )}
    </section>
  );
}

function Tower({ game, s }: { game: Game; s: Snapshot }) {
  const long = s.rows.length > SHORT_TABLE;
  const rows = long && !s.prefs.fullTower ? shortTable(s.rows, s.me, s.follow) : s.rows;
  return (
    <section id="tower" className={long && s.prefs.fullTower ? 'all' : ''} data-edge="left" aria-label="Kolejność">
      <header>
        <span>Kolejność</span>
        <span>do lidera</span>
      </header>
      <ol>
        {s.map.safetyCar && (
          <li className="safety">
            <button
              className={s.follow === SAFETY_CAR_ID ? 'watched' : ''}
              aria-pressed={s.follow === SAFETY_CAR_ID}
              onClick={() => game.watch(SAFETY_CAR_ID)}
              title="Obserwuj Safety Car"
            >
              <b />
              <i />
              <span>
                <span className="full">Safety Car</span>
                <span className="code">SC</span>
              </span>
              <em>{s.map.safetyCar.u === null ? 'na torze' : 'aleja'}</em>
            </button>
          </li>
        )}
        {rows.map((r) => {
          return (
            <li key={r.id}>
              <button
                className={(r.id === s.me ? 'me' : '') + (r.id === s.follow ? ' watched' : '')}
                aria-pressed={r.id === s.follow}
                onClick={() => game.watch(r.id)}
                title={`Obserwuj: ${s.people[r.id]!.name}`}
              >
                <b>{r.position}</b>
                <i style={{ background: s.people[r.id]!.look.c1 }} />
                <span>
                  <span className="full">{s.people[r.id]!.name}</span>
                  <span className="code">{s.people[r.id]!.code}</span>
                  <sup>{s.people[r.id]!.number}</sup>
                  {r.penalty > 0 && (
                    <strong title="Kara doliczana do wyniku">
                      +{r.penalty}
                      <span> s</span>
                    </strong>
                  )}
                </span>
                {s.pit && <TyreMark compound={r.tyres.compound} />}
                <em>
                  {r.out
                    ? 'odpada'
                    : s.net?.offline.includes(r.id) && r.finishTime === null
                      ? 'rozłączony'
                      : r.inPit
                        ? 'BOX'
                        : r.finishTime !== null && r.position === 1
                          ? 'meta'
                          : r.position === 1
                            ? 'lider'
                            : gapText(r.toLeader, 2, true)}
                </em>
              </button>
            </li>
          );
        })}
      </ol>
      {long && (
        <button
          className="whole"
          aria-expanded={s.prefs.fullTower}
          onClick={() => game.setPrefs({ fullTower: !s.prefs.fullTower })}
        >
          {s.prefs.fullTower ? 'Skróć' : `Wszyscy (${s.rows.length})`}
        </button>
      )}
    </section>
  );
}

function Board({ s, me }: { s: Snapshot; me: CarRow }) {
  const front = s.rows[me.position - 2];
  const back = s.rows[me.position];
  const last = me.lapTimes.at(-1);
  const running = me.finishTime === null && me.lap > 0 ? s.time - me.lapStart : null;
  return (
    <section id="board" data-edge="left" aria-label="Twoje auto">
      <header>
        <b>{s.people[s.me]!.number}</b>
        <span>{s.people[s.me]!.name}</span>
        <em>{running === null ? DASH : clock(running, 1)}</em>
      </header>
      <div className="tiles">
        <div className="tile pos">
          <b>P{me.position}</b>
        </div>
        <Neighbour label="Przód" s={s} row={front} gap={me.toPrevious} near={me.held} />
        <Neighbour label="Tył" s={s} row={back} gap={back?.toPrevious} near={!!back?.held} />
      </div>
      <div className="now">
        <p className="speed">
          <b>{kmh(me.speed)}</b> <small>km/h</small>
        </p>
        <State s={s} me={me} front={front} />
      </div>
      <Drs s={s} />
      <TyreState s={s} burst={me.burst} />
      {s.damage && !me.out && <DamageState d={s.damage} />}
      <dl className="times">
        <div>
          <dt>Ostatnie</dt>
          <dd>{last ? clock(last) : DASH}</dd>
        </div>
        <div>
          <dt>Najlepsze</dt>
          <dd>{last ? clock(Math.min(...me.lapTimes)) : DASH}</dd>
        </div>
      </dl>
    </section>
  );
}

const DRS_NAME: Readonly<Record<DrsStatus, string>> = {
  locked: 'Zablokowany',
  outside: 'Poza strefą',
  far: 'Za daleko',
  ready: 'Na tej prostej',
  open: 'Otwarty',
  used: 'Użyty',
  off: 'Wyłączony w tym wyścigu',
  wet: 'Wyłączony: mokry tor',
  yellow: 'Żółta flaga',
  neutral: 'Neutralizacja',
};
const drsName = ({ status, from }: Snapshot['drs']): string =>
  status === 'locked' ? `Od ${from}. okr.` : DRS_NAME[status];
/** Stan DRS słowem, a w strefie także zmierzony odstęp, od którego zależało prawo do otwarcia. */
function Drs({ s }: { s: Snapshot }) {
  const { status, gap, reason } = s.drs;
  // bez nikogo przed sobą odstęp na linii pomiaru nic nie mówi
  const alone = status === 'far' && (gap === null || gap >= 10);
  const name = alone ? 'Nikt z przodu' : status === 'ready' && reason === 'naciśnij D' ? 'Dostępny' : drsName(s.drs);
  return (
    <p className={`drs ${status}`} id="drs">
      <span>DRS</span>
      <b>{name}</b>
      {gap !== null && !alone && status !== 'outside' && status !== 'off' && (
        <small title="Odstęp na linii pomiaru">{gap.toFixed(3).replace('.', ',')} s</small>
      )}
    </p>
  );
}

const TYRE_WARNING: Readonly<Record<NonNullable<Snapshot['tyres']['warning']>, string>> = {
  low: 'czas na zjazd',
  risk: 'mogą pęknąć',
  loose: 'nie trzymają',
  gone: 'skończone',
};
/** Opony gracza: mieszanka, kondycja, temperatura słowem i ostrzeżenie, gdy przy tym tempie zostało niewiele. */
function TyreState({ s, burst }: { s: Snapshot; burst: boolean }) {
  const { compound, wear, feel, warning } = s.tyres;
  // ostatni ułamek procenta to nadal nie zero: zero oznacza opony skończone
  const percent = Math.ceil(wear * 100);
  return (
    <p className={`tyres ${feel}${warning ? ' warn' : ''}`} id="tyres">
      <TyreMark compound={compound} />
      <span>Opony</span>
      <b>{percent}%</b>
      {!burst && <em>{FEEL_NAME[feel]}</em>}
      {warning && <strong>{burst ? 'pęknięta' : TYRE_WARNING[warning]}</strong>}
    </p>
  );
}

const SHAPE = {
  wing: ['M2 3h7v3H2z', 'M11 3h7v3h-7z'],
  arm: ['M3 9h4v5H3z', 'M13 9h4v5h-4z'],
  floor: ['M5 16h4v9H5z', 'M11 16h4v9h-4z'],
  rear: ['M3 28h6v3H3z', 'M11 28h6v3h-6z'],
} as const;
const GRADE_NAME = { none: 'cała', light: 'lekko', medium: 'uszkodzone', serious: 'poważnie' } as const;

/** Uszkodzenia gracza: sylwetka auta z góry i jedno zdanie o najważniejszym z nich. Przód jest u góry. */
function DamageState({ d }: { d: DamageView }) {
  const parts = Object.keys(SHAPE) as Array<keyof typeof SHAPE>;
  return (
    <p className={`tyres damage ${d.grade}`} id="damage" title={`${d.name}${d.side ? `, ${d.side}` : ''}`}>
      <svg viewBox="0 0 20 34" aria-hidden="true">
        <path className="body" d="M8.5 2h3v30h-3z" />
        {parts.flatMap((p) =>
          SHAPE[p].map((path, k) => <path key={path} className={d.grades[p][k as 0 | 1]} d={path} />),
        )}
      </svg>
      <span>
        {d.name}
        {d.side && <small>{d.side}</small>}
      </span>
      <strong>{d.perLap >= 0.05 ? `+${d.perLap.toFixed(1).replace('.', ',')} s/okr.` : GRADE_NAME[d.grade]}</strong>
    </p>
  );
}

/** Co auto robi teraz: walka z konkretnym rywalem, jazda za kimś albo zwykłe tempo. */
function State({ s, me, front }: { s: Snapshot; me: CarRow; front: CarRow | undefined }) {
  const rival = me.rivalId ? s.people[me.rivalId]!.code : '';
  const [style, title, note] = ((): [string, string, string] => {
    if (me.inPit) return ['held', 'Aleja', me.inPit === 'stop' ? 'postój' : 'przejazd przez boksy'];
    if (me.out) return ['trouble', 'Rozbite', 'koniec wyścigu'];
    if (me.burst && !me.trouble) return ['trouble', 'Bez opony', 'powoli do boksu'];
    if (me.trouble === 'spin') return ['trouble', 'Obrót', 'wraca, gdy jest wolno'];
    if (me.trouble === 'wide') return ['trouble', 'Szeroko', 'wraca na tor'];
    if (s.control && s.control.kind !== 'green')
      return ['held', s.control.kind === 'vsc' ? 'VSC' : 'Za SC', 'wspólne, wolniejsze tempo'];
    if (s.damage?.limp && me.mode === 'free') return ['held', 'Ostrożnie', 'uszkodzone auto'];
    if (s.defence.left !== null) return ['defend', 'Obrona', `jeszcze ${Math.ceil(s.defence.left)} s`];
    if (s.defence.waiting) return ['defend', 'Obrona', 'czeka na miejsce'];
    if (me.mode === 'attack') return ['attack', 'Atak', `na ${rival}`];
    if (me.mode === 'beside') return ['attack', 'Obok', `z ${rival}`];
    if (me.mode === 'yield') return ['held', 'Odpuszczam', `przed ${rival}`];
    if (me.held) return ['held', 'Blisko rywala', `za ${front ? s.people[front.id]!.code : 'nim'}`];
    if (me.mode === 'tow') return [me.tempo, 'W cieniu', `za ${rival}`];
    return [me.tempo, TEMPO_NAME[me.tempo], 'tempo jazdy'];
  })();
  return (
    <p className={`mode ${style}`}>
      <b>{title}</b>
      <small>{note}</small>
    </p>
  );
}

function Neighbour({
  label,
  s,
  row,
  gap,
  near,
}: {
  label: string;
  s: Snapshot;
  row: CarRow | undefined;
  gap: CarRow['toPrevious'] | undefined;
  near: boolean;
}) {
  return (
    <div className={`tile ${near ? 'near' : ''}`}>
      <small>
        {label} {row ? <strong>{s.people[row.id]!.code}</strong> : ''}
      </small>
      <b>{row ? gapText(gap) : DASH}</b>
    </div>
  );
}

const COMMANDS: ReadonlyArray<[Tempo, string]> = [
  ['save', 'hamuj wcześniej'],
  ['normal', 'równe tempo'],
  ['attack', 'hamuj później'],
];

function Commands({ game, s, me }: { game: Game; s: Snapshot; me: CarRow }) {
  const { left, waiting, blocked } = s.defence;
  const { laps, toGo } = s.tyres;
  const manual = s.drsMode === 'manual' && s.drsEnabled;
  // o jeden wyjazd od kary: przy ataku kierowca hamuje najpóźniej
  const risky = me.limits >= FIA.limitWarnings;
  const sent = (key: string): string => (s.net?.pending === key ? ' sent' : '');
  return (
    <section id="cmds" data-edge="bottom" aria-label="Polecenia dla Twojego auta">
      {COMMANDS.map(([tempo, note]) => (
        <button
          key={tempo}
          id={`c-${tempo}`}
          className={`cmd${sent(tempo)}`}
          aria-pressed={me.tempo === tempo}
          disabled={done(me)}
          {...press(() => game.setTempo(tempo))}
        >
          <b>{TEMPO_NAME[tempo]}</b>
          <kbd>{keyName(s.keys[tempo])}</kbd>
          {tempo === 'attack' && risky ? <small className="risk">Limity: ryzyko kary</small> : <small>{note}</small>}
          <em
            className={laps[tempo] >= toGo ? 'range enough' : 'range'}
            title="Na ile okrążeń wystarczą te opony w tym tempie. Ptaszek: wystarczą do mety."
          >
            <span>opony: </span>
            {lapsText(laps[tempo])}
            {laps[tempo] >= toGo && ' ✓'}
          </em>
        </button>
      ))}
      <button
        id="c-defend"
        className={`cmd${blocked && left === null && !waiting ? ' waiting' : ''}${sent('defend')}`}
        aria-pressed={left !== null || waiting}
        disabled={done(me)}
        {...press(() => game.defend())}
        title="Broń wewnętrznej przed zakrętem. Jeden ruch na prostej, wolniejszy zakręt."
      >
        <b>Obrona</b>
        <kbd>{keyName(s.keys.defend)}</kbd>
        <small>
          {left !== null
            ? `jeszcze ${Math.ceil(left)} s`
            : waiting
              ? 'czeka na miejsce'
              : (blocked ?? 'broń wewnętrznej, wolniejszy zakręt')}
        </small>
      </button>
      <BoostButton game={game} s={s} me={me} sent={sent('boost')} />
      {manual && (
        <button
          id="c-drs"
          className={`cmd${s.drs.status === 'ready' || s.drs.open ? '' : ' waiting'}${sent('drs')}`}
          aria-pressed={s.drs.open}
          disabled={done(me)}
          {...press(() => game.pressDrs())}
          title="Otwórz skrzydło w strefie DRS. Zamyka się samo przy hamowaniu."
        >
          <b>DRS</b>
          <kbd>{keyName(s.keys.drs)}</kbd>
          <small>{drsName(s.drs).toLowerCase()}</small>
        </button>
      )}
    </section>
  );
}

/** Boost: jeden przycisk z zapasem energii. Każda kreska to jeden impuls, a pod nią stan albo powód, dla którego nie ruszy. */
function BoostButton({ game, s, me, sent }: { game: Game; s: Snapshot; me: CarRow; sent: string }) {
  const { store, active, blocked, impulses } = s.energy;
  return (
    <button
      id="c-boost"
      className={`cmd${blocked && !active ? ' waiting' : ''}${sent}`}
      aria-pressed={active}
      disabled={done(me)}
      {...press(() => game.boost())}
      title="Krótki impuls mocy z baterii. Bateria ładuje się przy hamowaniu, a automat też z niej korzysta."
    >
      <b>Boost</b>
      <kbd>{keyName(s.keys.boost)}</kbd>
      <i className="cells" role="img" aria-label={`Energia ${Math.floor(store * 100)}%`}>
        {[0, 1, 2, 3].map((k) => (
          <u key={k} style={{ '--full': Math.max(0, Math.min(1, store * 4 - k)).toFixed(2) } as CSSProperties} />
        ))}
      </i>
      <small>{active ? 'działa' : (blocked ?? (impulses === 1 ? 'gotowy, 1 raz' : `gotowy, ${impulses} razy`))}</small>
    </button>
  );
}

/** Środek ekranu u góry: flaga, sprawa u sędziów i ostatni komunikat o walce, zawsze jedno pod drugim. */
function News({ game, s }: { game: Game; s: Snapshot }) {
  return (
    <div id="news">
      <FlagBanner s={s} />
      <StewardPanel game={game} s={s} />
      <Battle s={s} />
      <Radio s={s} />
    </div>
  );
}

/** Ostatni komunikat o walce gracza. */
function Battle({ s }: { s: Snapshot }) {
  if (!s.message || s.phase === 'countdown') return null;
  return (
    <p id="battle" className={s.message.tone} role="status">
      <b>{s.message.text}</b>
    </p>
  );
}

function Tools({ game, s }: { game: Game; s: Snapshot }) {
  const [menu, setMenu] = useState(false);
  return (
    <aside id="right">
      <div id="cams">
        <button onClick={() => game.toggleShot()} title={`Zmień widok (${keyName(s.keys.shot)})`}>
          <Icon name={s.shot === 'own' ? 'map' : 'car'} />
          <span>{s.shot === 'own' ? 'Cały tor' : 'Bolid'}</span>
        </button>
        <button onClick={() => game.zoom(0.8)} title="Przybliż (+)" aria-label="Przybliż">
          <Icon name="plus" />
        </button>
        <button onClick={() => game.zoom(1.25)} title="Oddal (-)" aria-label="Oddal">
          <Icon name="minus" />
        </button>
        <button
          onClick={() => game.toggleHud()}
          title={`Ukryj panele (F1 lub ${keyName(s.keys.hud)})`}
          aria-label="Ukryj panele"
        >
          <Icon name="eye" />
        </button>
        <Mute game={game} s={s} />
        <button
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
          title="Szybkie ustawienia"
          aria-label="Szybkie ustawienia"
        >
          <Icon name="gear" />
        </button>
        <button id="c-pause" onClick={() => game.open('pauza')} title="Pauza i menu (Esc)" aria-label="Pauza i menu">
          <Icon name="pause" />
        </button>
      </div>
      <CameraBar game={game} s={s} />
      {menu && (
        <div id="menu">
          <Volume game={game} s={s} />
          <QualityPicker game={game} s={s} />
          <DrsPicker game={game} s={s} />
          {s.pit && <FilmPicker game={game} s={s} />}
          <button onClick={() => (setMenu(false), game.toggleDiagnostics())}>Diagnostyka (F2)</button>
          <small>Wyścig trwa także przy tym oknie. Pauza i wyjście: przycisk obok albo Esc.</small>
        </div>
      )}
      {s.shot === 'own' && !menu && <TrackMap game={game} s={s} />}
    </aside>
  );
}

function Watching({ game, s }: { game: Game; s: Snapshot }) {
  if (s.follow === SAFETY_CAR_ID)
    return (
      <section id="watching" role="status">
        <p>
          <b>Oglądasz Safety Car</b>
          <small>{`${kmh(s.map.safetyCar?.speed ?? 0)} km/h`}</small>
        </p>
        <button className="primary" onClick={() => game.backToMe()}>
          <Icon name="back" /> Wróć do mnie
        </button>
      </section>
    );
  const r = s.rows.find((x) => x.id === s.follow)!;
  const stop = rivalStop(s);
  return (
    <section id="watching" className={stop ? 'stopping' : undefined} role="status">
      <p>
        <b>
          Obserwujesz: {s.people[s.follow]!.name} #{s.people[s.follow]!.number}
        </b>
        <small>{stop ?? `${kmh(r.speed)} km/h, polecenia nadal dotyczą Twojego #${s.people[s.me]!.number}`}</small>
      </p>
      <button className="primary" onClick={() => game.backToMe()}>
        <Icon name="back" /> Wróć do mnie
      </button>
    </section>
  );
}

/** Pasek od razu po mecie gracza: wynik, kto jeszcze jedzie i przejście do tabeli bez czekania. */
function Finished({ game, s, me }: { game: Game; s: Snapshot; me: CarRow }) {
  const racing = s.rows.filter((r) => !done(r));
  return (
    <section id="watching" className="finished" role="status">
      <p>
        <b>
          {me.out ? `Auto rozbite: ${me.out.corner}` : `Meta: P${me.position}, ${clock(me.finishTime!)}`}
          {!me.out && me.penalty > 0 && ` z karą +${me.penalty} s`}
        </b>
        <small>
          {racing.length
            ? `Na torze jeszcze: ${racing.map((r) => s.people[r.id]!.name).join(', ')}`
            : 'Wszyscy na mecie'}
        </small>
      </p>
      <button className="primary" onClick={() => game.showResults(true)}>
        Wyniki
      </button>
    </section>
  );
}

function Lights({ s }: { s: Snapshot }) {
  if (s.phase === 'countdown')
    return (
      <section id="lights" role="status" aria-label={`Światła startowe: ${s.lights} z 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <i key={n} className={n <= s.lights ? 'on' : ''} />
        ))}
      </section>
    );
  if (s.sinceStart >= 0 && s.sinceStart < 1.6)
    return (
      <section id="lights" className="gone" role="status">
        <b>Start!</b>
      </section>
    );
  return null;
}
