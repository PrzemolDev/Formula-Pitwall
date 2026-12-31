import { useEffect, useState } from 'react';
import type { Game, Snapshot } from '../app/game.ts';
import type { DamageView } from '../app/damage-view.ts';
import type { PitLive, PitView, WheelStatus } from '../app/pit-view.ts';
import { keyName } from '../app/keys.ts';
import { compoundName, compoundNote } from '../sim/pit/names.ts';
import type { Compound, PitRecord } from '../sim/pit/state.ts';
import type { PassKind } from '../rules/stewards.ts';
import { TYRES } from '../render/scene/tyre.ts';

import { press } from './press.ts';

const tenths = (v: number): string => v.toFixed(1).replace('.', ',');
const seconds = (v: number): string => `${tenths(v)} s`;

/** Litera opony w jej kolorze. Nazwa zawsze stoi obok albo w opisie dla czytnika. */
export function TyreMark({ compound }: { compound: Compound }) {
  return (
    <span className="tyre" style={{ color: TYRES[compound].color }} title={`Opony: ${compoundName(compound)}`}>
      {compound}
    </span>
  );
}

/** Kara odbywana w alei: przejazd bez zatrzymania albo zatrzymanie bez obsługi. */
export const PASS_NAME: Readonly<Record<PassKind, string>> = { drive: 'Przejazd karny', stop: 'Stop & Go 10 s' };

const windowText = ([from, to]: readonly [number, number]): string =>
  from === to ? `${to}` : to === from + 1 ? `${from} lub ${to}` : `${from}–${to}`;

const PassMark = () => (
  <span className="tyre pass" title="Kara do odbycia w alei">
    !
  </span>
);

/** Boksy: przycisk BOX z prognozą, zmiana i odwołanie zjazdu, a w czasie postoju tablica z zegarem. */
export function Pit({ game, s }: { game: Game; s: Snapshot }) {
  const { pit } = s;
  const [open, setOpen] = useState(false);
  const mine = pit?.live?.driverId === s.me;
  const closed = !pit || !!pit.live || !!pit.blocked || pit.committed;
  // lista opon nie może zostać otwarta, gdy wybór przestał być możliwy
  useEffect(() => {
    if (closed) setOpen(false);
  }, [closed]);
  if (!pit || s.rows.some((r) => r.id === s.me && (r.finishTime !== null || r.out))) return null;
  return (
    <section id="pit" className={s.shot === 'full' ? 'map' : undefined} data-edge="bottom" aria-label="Zjazd do boksu">
      {pit.live && mine && <StopBoard s={s} live={pit.live} />}
      {open && !closed && (
        <Choice
          pit={pit}
          wing={s.damage?.wing ?? null}
          setWing={(on) => game.setWing(on)}
          pick={(c) => {
            game.box(c);
            setOpen(false);
          }}
        />
      )}
      {!mine &&
        (pit.summary ? (
          <Summary record={pit.summary} />
        ) : (
          <Call game={game} s={s} pit={pit} open={open} toggle={() => setOpen(!open)} />
        ))}
    </section>
  );
}

function Choice({
  pit,
  pick,
  wing,
  setWing,
}: {
  pit: PitView;
  pick: (c: Compound) => void;
  wing: DamageView['wing'];
  setWing: (on: boolean) => void;
}) {
  return (
    <div className="choice" role="group" aria-label="Opony na zmianę">
      {pit.choices.map((c) => (
        <button
          key={c}
          aria-pressed={!pit.order?.penalty && (pit.order?.compound ?? null) === c}
          {...press(() => pick(c))}
        >
          <TyreMark compound={c} />
          <span>
            <b>{compoundName(c)}</b>
            <small>
              {compoundNote(c)}
              {c === pit.suggestion && !pit.order ? ', zalecane' : ''}
            </small>
          </span>
        </button>
      ))}
      {wing && (
        <button id="c-wing" aria-pressed={wing.planned} {...press(() => setWing(!wing.planned))}>
          <span className="tyre pass" aria-hidden="true">
            {wing.planned ? '✓' : '–'}
          </span>
          <span>
            <b>Nowe skrzydło</b>
            <small>{wing.planned ? `tak, +${seconds(wing.seconds)}` : 'nie, zostaje stare'}</small>
          </span>
        </button>
      )}
    </div>
  );
}

/** Jedna rada o uszkodzeniu: zjedź, wymień przy okazji albo jedź dalej. */
function repairAdvice({ advice, wing, perLap, part, grade }: DamageView): [tone: string, text: string] | null {
  const work = wing ? `+${seconds(wing.seconds)}` : '';
  // wybór gracza jest ważniejszy od rady
  if (wing && !wing.planned && advice !== 'stay') return ['bad', 'Skrzydło zostaje stare. '];
  if (advice === 'box') return ['bad', `Zjedź: skrzydło zabiera ${seconds(perLap)} na okrążeniu, wymiana ${work}. `];
  if (advice === 'stop') return ['', `Nowe skrzydło przy okazji, ${work}. `];
  if (wing && part === 'wing') return ['', 'Jedź dalej: zjazd po samo skrzydło się nie opłaca. '];
  // tych części mechanicy w wyścigu nie wymieniają
  return part !== 'wing' && grade !== 'light' ? ['', 'Jedź dalej: tego w boksie nie naprawią. '] : null;
}

const shortPlace = ({ best, worst }: NonNullable<PitView['forecast']>): string =>
  best === worst ? `P${best}` : `P${best}–P${worst}`;
const place = ({ best, worst, group }: NonNullable<PitView['forecast']>): string =>
  group
    ? `wyjazd w grupie, P${best}–P${worst}`
    : best === worst
      ? `wyjazd na P${best}`
      : `wyjazd na P${best}–P${worst}`;

function Call({
  game,
  s,
  pit,
  open,
  toggle,
}: {
  game: Game;
  s: Snapshot;
  pit: PitView;
  open: boolean;
  toggle: () => void;
}) {
  const { forecast: f, order, askLap, blocked, committed, owed } = pit;
  const compound = order?.compound ?? pit.suggestion;
  const sent = s.net?.pending === 'pit' || s.net?.pending === 'serve' ? ' sent' : '';
  if (blocked || !f)
    return (
      <div className="call off">
        <p>
          <b>BOX</b> <small>{blocked ?? 'zjazd niemożliwy'}</small>
        </p>
      </div>
    );
  const near = f.near && s.people[f.near.driverId];
  const advised = s.damage && !f.pass && !committed ? repairAdvice(s.damage) : null;
  // na dwa krótkie wiersze mieści się jedna rada: o zjeździe po inne opony, a o samej pogodzie tylko wtedy, gdy nic nie nagli
  const news = s.weather?.advice;
  const sky = news && !committed && !order && !owed && (news.compound || !(pit.window && pit.lastSafe)) ? news : null;
  const left = order ? f.toCommit : f.toDecide;
  return (
    <div className={`call${order ? ' ordered' : ''}`}>
      {order ? (
        <p className="set">
          {f.pass ? <PassMark /> : <TyreMark compound={compound} />}
          <span>
            <b>
              {f.pass ? 'KARA' : 'BOX'}, okr. {order.lap}
            </b>
            <small>{f.pass ? PASS_NAME[f.pass].toLowerCase() : compoundName(compound)}</small>
          </span>
        </p>
      ) : (
        <button
          id="c-box"
          className={`box${askLap !== null ? ' ask' : ''}${sent}`}
          title={f.pass ? 'Zjedź po karę, bez zmiany opon (B)' : 'Wezwij auto do boksu na zalecane opony (B)'}
          {...press(() => game.box())}
        >
          {f.pass ? <PassMark /> : <TyreMark compound={compound} />}
          <span>
            <b>{f.pass ? 'KARA' : askLap === null ? 'BOX' : `Okr. ${askLap}?`}</b>
            <small>
              {f.pass
                ? PASS_NAME[f.pass].toLowerCase()
                : askLap === null
                  ? compoundName(compound)
                  : 'naciśnij jeszcze raz'}
            </small>
          </span>
          <kbd>{keyName(s.keys.box)}</kbd>
        </button>
      )}
      {!order && (
        <button
          className="more"
          aria-expanded={open}
          aria-label="Wybierz inne opony"
          title="Wybierz inne opony"
          {...press(toggle)}
        >
          {open ? '▾' : '▴'}
        </button>
      )}
      <p className="cost">
        <b>
          Strata ok. {seconds(f.loss)}, {order && !f.group ? shortPlace(f) : place(f)}
        </b>
        <small>
          {order && s.rows.some((r) => r.id === s.me && r.burst) && (
            <span className="bad">Pękła opona, więc zespół sam wzywa auto po nowe koła. </span>
          )}
          {owed && (
            <span className="bad">
              {f.pass
                ? `Tylko kara, bez zmiany opon. Zjedź do końca okr. ${owed.until}, inaczej +${owed.missed} s na mecie. `
                : `Kara (${PASS_NAME[owed.kind].toLowerCase()}) nadal czeka, do końca okr. ${owed.until}. `}
            </span>
          )}
          {advised?.[0] && <span className="bad">{advised[1]}</span>}
          {sky && <span className={sky.compound ? 'bad' : ''}>{sky.text}. </span>}
          {sky
            ? ''
            : committed
              ? 'Zjazd zatwierdzony, nie można go już zmienić.'
              : left !== null && left < 60 && !order && pit.window && pit.lastSafe
                ? `Zjedź teraz, następnego kółka opony mogą nie wytrzymać. Decyzja: jeszcze ${Math.ceil(left)} s.`
                : left !== null && left < 60
                  ? `${order ? 'Zmiana możliwa' : 'Decyzja na to okrążenie'}: jeszcze ${Math.ceil(left)} s.`
                  : left === null && !order
                    ? `Zjazd dopiero na końcu okrążenia ${f.lap}.`
                    : pit.window && !order
                      ? pit.lastSafe
                        ? 'Ostatni bezpieczny zjazd: koniec tego okrążenia.'
                        : `Opony każą zjechać: koniec okr. ${windowText(pit.window)}.`
                      : ''}{' '}
          {f.cheap && <span className="good">Teraz postój kosztuje mniej. </span>}
          {advised && !advised[0] && <span>{advised[1]}</span>}
          {pit.short && !committed && (
            <span className="bad">Opony nie dojadą do mety nawet z dwoma postojami: zwolnij. </span>
          )}
          {f.penalty > 0 && <span className="bad">w tym kara {f.penalty} s. </span>}
          {f.queue > 0.3 && <span className="bad">Kolejka za kolegą z zespołu {seconds(f.queue)}. </span>}
          {near && !sky && `Na wyjeździe blisko #${s.people[f.near!.driverId]!.number} ${near.code}. `}
        </small>
      </p>
      {order && !committed && (
        <>
          <button className={`change${sent}`} aria-expanded={open} {...press(toggle)}>
            Zmień
          </button>
          <button className={`change${sent}`} {...press(() => game.cancelBox())}>
            Odwołaj
          </button>
        </>
      )}
    </div>
  );
}

const WHEELS = ['lewe przednie', 'prawe przednie', 'lewe tylne', 'prawe tylne'] as const;
const WHEEL: Readonly<Record<WheelStatus, string>> = {
  waiting: 'czeka',
  off: 'odkręcane',
  bare: 'zdjęte',
  on: 'zakładane',
  retry: 'dokręcane drugi raz',
  done: 'gotowe',
};

const NOSE = { off: 'stare odkręcane', on: 'nowe zakładane' } as const;

/** Tyle sekund po zielonym świetle tablica pokazuje „Jedź!”. */
const GO_TIME = 1.5;

/** Co dzieje się w alei: ogranicznik, kolejka, kara, praca przy kołach i światło. */
function boardText(s: Snapshot, live: PitLive): [tone: string, title: string, note: string] {
  const { phase, penaltyLeft, holdFor, sinceRelease, wheels } = live;
  const limit = `ogranicznik ${live.limitKmh} km/h`;
  if (sinceRelease !== null && sinceRelease < GO_TIME) return ['go', 'Jedź!', 'zielone światło'];
  if (phase === 'out') return ['go', 'Wyjazd z alei', live.limiter ? limit : 'pełny gaz'];
  if (phase === 'queue') return ['wait', 'Kolejka', 'stanowisko zajęte przez drugie auto zespołu'];
  if (phase === 'in' && live.penalty === 'drive')
    return ['wait', 'Przejazd karny', `bez zatrzymania, ${live.limiter ? limit : 'hamowanie do ogranicznika'}`];
  if (phase === 'in')
    return [
      '',
      live.penalty ? 'Zjazd na Stop & Go' : 'Wjazd do alei',
      live.limiter ? limit : 'hamowanie do ogranicznika',
    ];
  if (penaltyLeft > 0)
    return ['wait', `Kara ${seconds(penaltyLeft)}`, live.penalty ? 'Stop & Go: bez zmiany opon' : 'potem zmiana opon'];
  if (holdFor) return ['wait', 'Czekaj', `nadjeżdża ${s.people[holdFor]!.code}`];
  if (live.penalty) return ['go', 'Kara odbyta', 'zaraz ruszasz'];
  if (live.nose === 'off' || live.nose === 'on') return ['', 'Nowe skrzydło', NOSE[live.nose]];
  return ['', 'Zmiana opon', wheels.includes('retry') ? 'kłopot z jednym kołem' : 'auto na podnośnikach'];
}

/** Postój oglądanego rywala jednym zdaniem albo null, gdy nie jest w alei. */
export function rivalStop(s: Snapshot): string | null {
  const live = s.pit?.live;
  if (!live || live.driverId !== s.follow) return null;
  const [, title] = boardText(s, live);
  return `W boksie: ${title}${live.standing !== null ? `, postój ${seconds(live.standing)}` : ''}`;
}

function StopBoard({ s, live }: { s: Snapshot; live: PitLive }) {
  const { standing, wheels } = live;
  const [tone, title, note] = boardText(s, live);
  return (
    <div className={`stop ${tone}`} role="status">
      <p>
        <b>{title}</b>
        <small>{note}</small>
      </p>
      {wheels.length > 0 && (
        <ul className="wheels" aria-label="Koła">
          {wheels.map((w, i) => (
            <li key={WHEELS[i]} className={w} title={`Koło ${WHEELS[i]}: ${WHEEL[w]}`} />
          ))}
        </ul>
      )}
      {live.compound && !live.penalty && <TyreMark compound={live.compound} />}
      {standing !== null ? (
        <output title="Postój">{tenths(standing)}</output>
      ) : (
        live.toStall !== null && <output title="Do stanowiska">{Math.round(live.toStall)} m</output>
      )}
    </div>
  );
}

/** Same policzone wartości. Postój, przejazd i strata to trzy różne rzeczy, a postój składa się z nazwanych części. */
function Summary({ record: r }: { record: PitRecord }) {
  const inStop = r.pass ? [] : [`${r.wing ? 'opony i skrzydło' : 'obsługa'} ${tenths(r.service)}`];
  if (r.penalty) inStop.push(`kara ${tenths(r.penalty)}`);
  if (r.hold > 0.04) inStop.push(`czekanie ${tenths(r.hold)}`);
  const parts: Array<[name: string, value: string, note: string]> = [
    r.pass === 'drive'
      ? ['Kara', 'odbyta', 'przejazd bez zatrzymania']
      : [r.pass ? 'Stop & Go' : 'Postój', seconds(r.standing), inStop.join(' + ')],
    ['Przejazd', seconds(r.lane), r.queue > 0.04 ? `w tym kolejka ${tenths(r.queue)}` : 'cała aleja'],
    ['Strata', seconds(r.loss), 'względem toru'],
    ['Miejsce', `P${r.placeAfter}`, `przed zjazdem P${r.placeBefore}`],
  ];
  return (
    <dl className="summary" role="status">
      {parts.map(([name, value, note]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
          <dd className="note">{note}</dd>
        </div>
      ))}
    </dl>
  );
}
