/** Gra ze znajomymi: zaproszenie, dołączanie, pokój i jego zasady. Dane pochodzą z serwera gospodarza. */
import { useEffect, useRef, useState } from 'react';
import type { Game, NetState, Snapshot } from '../../app/game.ts';
import { linkOf } from '../../app/invitation.ts';
import { TEAM_LOOKS } from '../../render/teams.ts';
import { MAX_PLAYERS, NAME_LENGTH, type Player, type RoomState } from '../../net/protocol.ts';
import { roster } from '../../sim/setup.ts';
import { trackInfo } from '../../sim/track.ts';
import { versionText } from '../../version.ts';
import { copyText } from '../copy.ts';
import { JoinForm } from './Join.tsx';
import { colorsOf, Drv, FlagMark, Foot, Ic, Outline, Screen, shown, Ty } from './parts.tsx';
import { CarsPick, LapsPick, LayoutPick, MoreRules, MoodPick, RulesList, ScenarioPick } from './Rules.tsx';
import { FormatPick, Programme } from './Weekend.tsx';
import { nextSession } from '../../weekend/weekend.ts';
import { count, lapsWord, minutes, moodText } from './words.ts';
import picture from './img/monza.jpg';

type Online = NetState & { readonly room: RoomState };
/** Pokój, z którym jest teraz połączenie. */
const online = (net: NetState | null): Online | null =>
  net?.room && net.status === 'online' ? { ...net, room: net.room } : null;
/** Weekend trwa, więc zasad i miejsc nie da się zmienić. */
export const going = ({ weekend }: RoomState): boolean => weekend !== null && nextSession(weekend) !== null;
const mine = ({ room, driverId }: Online): Player | undefined => room.players.find((p) => p.driverId === driverId);

/** Gracze w bolidach, których nie ma w mniejszej stawce. */
export const seatsLost = (room: RoomState, people: Snapshot['people']): readonly string[] =>
  room.players.filter((p) => roster(5).every((d) => d.id !== p.driverId)).map((p) => people[p.driverId]!.name);

/** Zaproszenie od znajomego: nick, numer i jeden przycisk. */
export function Invited({ game, s }: { game: Game; s: Snapshot }) {
  const net = online(s.net);
  if (!net) return <Joining game={game} s={s} />;
  const { room } = net;
  const host = room.players.find((p) => p.host);
  const others = room.players.filter((p) => p.driverId !== net.driverId);
  const free = MAX_PLAYERS - room.players.length;
  return (
    <Screen name="link" scale={s.prefs.scale} picture={picture}>
      <div className="inv">
        <p className="by">{host ? `${host.name} zaprasza na wyścig` : 'Zaproszenie na wyścig'}</p>
        <h1>
          {trackInfo(room.track).name},
          <br />
          {lapsWord(room.laps)}
        </h1>
        <p className="lead">
          Około {minutes(room)}, {moodText(room)}.{' '}
          {others.length
            ? `W pokoju: ${count(others.length, 'osoba', 'osoby', 'osób')}`
            : 'W pokoju nie ma jeszcze nikogo'}
          , {free ? `wolnych miejsc: ${free}` : 'wszystkie miejsca są zajęte'}.
        </p>
        <div className="who">
          {others.map((p) => (
            <Drv key={p.driverId} d={shown(s.people[p.driverId]!, true)} />
          ))}
        </div>
        <Enter game={game} s={s} />
        <p className="hint">
          Bez zakładania konta. Kod pokoju: <b>{net.code}</b>
        </p>
      </div>
    </Screen>
  );
}

function Enter({ game, s }: { game: Game; s: Snapshot }) {
  const [nick, setNick] = useState(s.nick ?? '');
  const [number, setNumber] = useState(String(s.people[s.me]!.number));
  const enter = (): void => {
    if (nick.trim()) game.setNick(nick);
    if (number && Number(number) !== s.people[s.me]!.number)
      game.setLook({ ...(s.look ?? TEAM_LOOKS[s.me]!), number: Number(number) });
    game.go('lobby', true);
  };
  return (
    <form
      className="join"
      onSubmit={(e) => {
        e.preventDefault();
        enter();
      }}
    >
      <label htmlFor="jn">
        Twój nick
        <input
          id="jn"
          value={nick}
          placeholder={s.people[s.me]!.name}
          maxLength={NAME_LENGTH}
          autoComplete="off"
          onChange={(e) => setNick(e.target.value)}
        />
      </label>
      <label htmlFor="jx">
        Numer
        <input
          id="jx"
          value={number}
          inputMode="numeric"
          maxLength={2}
          autoComplete="off"
          onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      <button className="pri">Dołącz do pokoju</button>
    </form>
  );
}

/** Łączenie z gospodarzem albo powód, dla którego się nie udało. */
function Joining({ game, s }: { game: Game; s: Snapshot }) {
  const net = s.net!;
  const refused = net.status === 'refused';
  // pierwsza odpowiedź przychodzi zwykle w ułamku sekundy, więc zerwana próba to już powód do sprawdzenia listy
  const silent = net.status === 'lost' && !net.answered;
  const address = s.lastRoom?.address;
  // serwer odpowiada, tylko nie ma jeszcze miejsca albo gospodarza
  const waiting = !refused && net.problem !== null;
  return (
    <Screen name="link" scale={s.prefs.scale} picture={picture}>
      <div className="inv">
        <p className="by">{refused ? 'Nie można dołączyć' : `Pokój ${net.code ?? ''}`}</p>
        <h1>{refused ? 'Bez połączenia' : waiting ? 'Poczekaj' : silent ? 'Brak odpowiedzi' : 'Łączę'}</h1>
        <p className="lead" role="status">
          {net.problem ??
            (silent
              ? `Pod adresem ${address} nikt nie odpowiada. Próbuję dalej co kilka sekund.`
              : net.status === 'lost'
                ? 'Połączenie zostało przerwane. Próbuję wrócić co kilka sekund.'
                : 'To powinno zająć chwilę.')}
        </p>
        {!refused && !waiting && (
          <ul className="checks">
            <li>Gospodarz musi mieć uruchomiony serwer gry.</li>
            <li>Tunel WireGuard musi być włączony na obu komputerach.</li>
            <li>Zapora Windows u gospodarza musi przepuszczać grę.</li>
          </ul>
        )}
        <div className="row">
          <button
            className="pri"
            onClick={() => (s.lastRoom ? game.connect(s.lastRoom) : location.reload())}
            hidden={!refused}
          >
            Spróbuj ponownie
          </button>
          <button className="sec" onClick={() => game.leave()}>
            Wróć do menu
          </button>
          {location.protocol === 'file:' && s.lastRoom && (
            <a className="sec" href={linkOf(s.lastRoom)}>
              Otwórz grę z komputera gospodarza
            </a>
          )}
        </div>
      </div>
    </Screen>
  );
}

/** Zakładanie pokoju albo dołączanie, a po połączeniu zasady wyścigu. */
export function RoomSetup({ game, s }: { game: Game; s: Snapshot }) {
  const net = online(s.net);
  if (s.net && !net) return <Joining game={game} s={s} />;
  if (net) return <RoomRules game={game} s={s} net={net} />;
  return (
    <Screen name="pokoj" scale={s.prefs.scale} picture={picture}>
      <div className="scr">
        <h1>Graj ze znajomymi</h1>
        <div className="cols c2">
          <section className="card">
            <h2>Dołącz do znajomego</h2>
            <JoinForm game={game} s={s} />
            <p className="hint">
              Wklej link, który gospodarz skopiował ze swojego pokoju. Tunel WireGuard musi być włączony, chyba że
              gracie w jednej sieci domowej.
            </p>
            {s.lastRoom && (
              <button className="gpl" onClick={() => game.connect(s.lastRoom!)}>
                <Ic name="link" />
                <span>
                  <b>Wróć do ostatniego pokoju</b>
                  {s.lastRoom.address}, kod {s.lastRoom.room}
                </span>
              </button>
            )}
          </section>
          <section className="card">
            <h2>Załóż pokój</h2>
            <ol className="steps">
              <li>
                Włącz swój tunel WireGuard i uruchom <b>START.cmd</b> z folderu gry.
              </li>
              <li>
                Wybierz <b>Ze znajomymi</b> i adres swojego tunelu. Zostaw to okno otwarte.
              </li>
              <li>Pokój otworzy się sam w przeglądarce. Wybierz zasady i wyślij znajomym link.</li>
            </ol>
            <p className="cap">
              Miejsca dla <b>{MAX_PLAYERS}</b> osób, każdy na siebie. Resztą z 5 albo 10 bolidów pojedzie komputer.
            </p>
          </section>
        </div>
      </div>
      <Foot>
        <a href="#menu">Wstecz</a>
      </Foot>
    </Screen>
  );
}

function RoomRules({ game, s, net }: { game: Game; s: Snapshot; net: Online }) {
  const { room } = net;
  const disabled = !net.host || room.phase === 'race' || going(room);
  const rules = { setup: room, change: (part: object, move?: boolean) => game.client!.setup(part, move), disabled };
  return (
    <Screen name="pokoj" scale={s.prefs.scale} picture={picture}>
      <div className="scr">
        <h1>Zasady pokoju</h1>
        <div className="cols c2">
          <section className="card">
            <h2>Wyścig</h2>
            <FormatPick {...rules} />
            <LapsPick {...rules} />
            <CarsPick {...rules} sitting={seatsLost(room, s.people)} />
            <MoodPick {...rules} />
            <ScenarioPick {...rules} noRivals={room.players.length >= room.cars} />
            <LayoutPick {...rules} />
          </section>
          <section className="card">
            <h2>Zasady</h2>
            <TrackLine track={room.track} text={`${lapsWord(room.laps)}, ${moodText(room)}`} change={!disabled} />
            <RulesList setup={room} />
            {!disabled && (
              <details>
                <summary>Opcje zaawansowane</summary>
                <MoreRules {...rules} />
              </details>
            )}
            <p className="cap">
              Miejsca dla <b>{MAX_PLAYERS}</b> osób, każdy na siebie
            </p>
          </section>
        </div>
      </div>
      <Foot>
        <p>{net.host ? '' : 'Zasady wybiera gospodarz'}</p>
        <a className="pri" href="#lobby">
          Wróć do pokoju
        </a>
      </Foot>
    </Screen>
  );
}

const TrackLine = ({ track, text, change }: { track: string; text: string; change: boolean }) => (
  <a className="gpl" href="#gp">
    <Outline track={track} />
    <span>
      <b>{trackInfo(track).name}</b>
      {text}
    </span>
    <u>{change ? 'Zmień tor' : 'Zobacz tor'}</u>
  </a>
);

/** Pokój przed wyścigiem: kto prowadzi który bolid, czy jest gotowy i jakie ma połączenie. */
export function Lobby({ game, s }: { game: Game; s: Snapshot }) {
  const net = online(s.net);
  if (!net) return <Joining game={game} s={s} />;
  const { room } = net;
  const me = mine(net);
  const client = game.client!;
  const running = room.phase === 'race';
  const host = room.players.find((p) => p.host);
  const wanted = s.look?.number;
  const given = s.people[s.me]!.number;
  return (
    <Screen name="lobby" scale={s.prefs.scale} picture={picture}>
      <div className="scr">
        <header className="lh">
          <div>
            <h1>{host ? `Pokój: ${host.name}` : 'Pokój wyścigu'}</h1>
            <p className="lead">
              {trackInfo(room.track).name}, {lapsWord(room.laps)}, {moodText(room)}, każdy na siebie
            </p>
          </div>
          {net.link && <Code link={net.link} code={net.code ?? ''} />}
        </header>
        <div className="cols lob">
          <section className="card">
            {wanted !== undefined && wanted !== given && (
              <p className="alert" role="status">
                <b>Numer {wanted} jest zajęty</b>
                Kto był pierwszy, zostaje. Jedziesz z numerem {given}, a inny wolny numer wybierzesz w garażu.
              </p>
            )}
            <ol className="osoby" aria-label="Bolidy">
              {roster(room.cars).map((d) => (
                <Seat
                  key={d.id}
                  {...{ s, net, id: d.id, locked: running }}
                  take={() => client.takeSeat(d.id)}
                  free={() => client.freeSeat(d.id)}
                />
              ))}
            </ol>
            {(room.format !== 'race' || room.notice) && (
              <>
                <h2 className="next">Weekend</h2>
                {room.notice && net.host && <p className="alert">{room.notice}</p>}
                <Programme setup={room} weekend={room.weekend} />
                {room.weekend && (
                  <a className="lnk" href="#weekend">
                    Wyniki, pola startowe i opony
                  </a>
                )}
              </>
            )}
            <h2 className="next">Zasady</h2>
            <TrackLine
              track={room.track}
              text={`${lapsWord(room.laps)}, ok. ${minutes(room)}`}
              change={net.host && !running && !going(room)}
            />
            <RulesList setup={room} />
            <a className="lnk" href="#pokoj">
              {net.host && !running && !going(room) ? 'Zmień zasady' : 'Zobacz zasady'}
            </a>
          </section>
          <section className="side">
            <div className="card">
              <h2>Twój bolid</h2>
              <MyName key={net.driverId} value={me?.name ?? ''} save={(name) => game.setNick(name)} />
              <a className="gpl lookbutton" href="#garaz">
                <i className="num" style={colorsOf(s.people[s.me]!.look.c1, s.people[s.me]!.look.c2)}>
                  {given}
                </i>
                <span>
                  <b>{s.people[s.me]!.team}</b>
                  numer, malowanie i sponsorzy
                </span>
                <u>Garaż</u>
              </a>
              <a className="gpl tyrebutton" href={room.weekend ? '#weekend' : '#start'}>
                <Ty c={room.weather === 'rain' ? 'W' : s.startTyre} big />
                <span>
                  <b>Opony na start</b>
                  {room.weather === 'rain'
                    ? 'w ulewie wszyscy mają deszczowe'
                    : room.weather === 'dynamic'
                      ? 'prognoza i pola startowe'
                      : 'i pola startowe'}
                </span>
                <u>{room.weather === 'rain' ? 'Zobacz' : 'Zmień'}</u>
              </a>
            </div>
            <div className="card">
              <h2>Zaproszenie</h2>
              <InviteField link={net.link ?? ''} />
              <p className="hint">
                Znajomi otwierają ten link w przeglądarce, z włączonym tunelem WireGuard. Nic nie instalują.
              </p>
              <p className="hint wersja">Gra u wszystkich: {versionText}</p>
            </div>
          </section>
        </div>
      </div>
      <Foot>
        <p role="status">{statusText(net)}</p>
        <button onClick={() => game.leave()}>Opuść pokój</button>
        <StartButton game={game} net={net} />
      </Foot>
    </Screen>
  );
}

const statusText = ({ room, problem }: Online): string =>
  problem ??
  (room.phase === 'race'
    ? 'Wyścig już trwa. Dołączysz do następnego, zostań na tej stronie.'
    : (room.waiting ??
      (room.players.length < room.cars ? 'Wszyscy gotowi. Wolnymi bolidami pojedzie komputer.' : 'Wszyscy gotowi.')));

/** Gospodarz rozpoczyna wyścig, a goście zgłaszają gotowość. */
function StartButton({ game, net }: { game: Game; net: Online }) {
  const { room } = net;
  const client = game.client!;
  const ready = !!mine(net)?.ready;
  if (room.phase === 'race') return null;
  return net.host ? (
    <button className="pri go" disabled={room.waiting !== null || net.starting} onClick={() => client.start()}>
      {room.weekend && nextSession(room.weekend) ? `Start: ${nextSession(room.weekend)!.name}` : 'Start'}
    </button>
  ) : (
    <button className={`pri go${ready ? ' done' : ''}`} aria-pressed={ready} onClick={() => client.setReady(!ready)}>
      {ready ? 'Gotowe, czekamy na start' : 'Jestem gotowy do startu'}
    </button>
  );
}
/** Stopka pól startowych w pokoju: ten sam przycisk co w pokoju. */
export function RoomStart({ game, s }: { game: Game; s: Snapshot }) {
  const net = online(s.net);
  return net ? (
    <>
      <p role="status">{statusText(net)}</p>
      <a href="#lobby">Wstecz</a>
      <StartButton game={game} net={net} />
    </>
  ) : (
    <a href="#lobby">Wstecz</a>
  );
}

function Seat(p: { s: Snapshot; net: Online; id: string; locked: boolean; take: () => void; free: () => void }) {
  const { s, net, id } = p;
  const person = s.people[id]!;
  const player = net.room.players.find((x) => x.driverId === id);
  const own = id === net.driverId;
  const [style, state] = !player
    ? ['y', 'AI']
    : !player.online
      ? ['x', 'rozłączony']
      : player.host
        ? ['y', 'Gospodarz']
        : player.ready
          ? ['y', 'Gotowy']
          : ['n', 'Jeszcze nie'];
  return (
    <li className={`${own ? 'me' : ''} ${player && !player.online ? 'rozlaczony' : ''}`} data-seat={id}>
      <i style={colorsOf(person.look.c1, person.look.c2)}>{person.number}</i>
      <b>
        {person.name}
        {own && <sup>Ty</sup>}
      </b>
      <FlagMark flag={player ? person.flag : null} />
      <span>{person.team}</span>
      <em className={style}>
        {player?.online && (player.host || player.ready) && <Ic name="check" />}
        {state}
        {player?.online && player.ping !== null && <small>{player.ping} ms</small>}
      </em>
      {!player && !p.locked && (
        <button onClick={p.take} aria-label={`Weź bolid ${person.number}`}>
          Weź
        </button>
      )}
      {player && !own && net.host && !p.locked && (
        <button onClick={p.free} aria-label={`Zwolnij bolid ${person.number}`}>
          Zwolnij
        </button>
      )}
    </li>
  );
}

function Code({ link, code }: { link: string; code: string }) {
  const [text, setText] = useState('Kopiuj link');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (): Promise<void> => {
    setText((await copyText(link)) ? 'Skopiowano' : 'Skopiuj ręcznie');
    timer.current = window.setTimeout(() => setText('Kopiuj link'), 2000);
  };
  return (
    <div className="codeb">
      <small>Kod pokoju</small>
      <b>{code}</b>
      <button onClick={() => void copy()}>
        <Ic name="link" />
        <span role="status">{text}</span>
      </button>
    </div>
  );
}
/** Cały link do ręcznego skopiowania. Klucz gospodarza zostaje tylko w jego przeglądarce. */
const InviteField = ({ link }: { link: string }) => (
  <input id="invite" aria-label="Link dla znajomych" readOnly value={link} onFocus={(e) => e.target.select()} />
);

function MyName({ value, save }: { value: string; save: (name: string) => void }) {
  const [name, setName] = useState(value);
  const touched = useRef(false);
  // serwer mógł skrócić nazwę albo zmienić ją razem z bolidem
  useEffect(() => {
    if (!touched.current) setName(value);
  }, [value]);
  const done = (): void => {
    touched.current = false;
    if (name.trim() !== value) save(name);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        done();
      }}
    >
      <label htmlFor="myname">
        Twój nick
        <input
          id="myname"
          value={name}
          maxLength={NAME_LENGTH}
          autoComplete="off"
          onChange={(e) => {
            touched.current = true;
            setName(e.target.value);
          }}
          onBlur={done}
        />
      </label>
    </form>
  );
}
