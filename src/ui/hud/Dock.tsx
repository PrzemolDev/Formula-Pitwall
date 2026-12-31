/**
 * Dół ekranu pośrodku: co robi kierowca i czy wolno wyprzedzać, pasek poleceń i kafelek boksów, a nad nimi walka
 * o pozycję i postój. Polecenia zawsze dotyczą własnego auta, także gdy kamera pokazuje rywala.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import type { Message } from '../../app/messages.ts';
import { compoundName } from '../../sim/pit/names.ts';
import { SAFETY_CAR_ID } from '../../sim/seen.ts';
import { kmh, TEMPO_NAME } from '../format.ts';
import { press } from '../press.ts';
import { Rate } from './Gaps.tsx';
import { Emblem, Icon, PassIcon, Sign, TyreIcon, type SignName } from './icons.tsx';
import {
  pl,
  rivalStop,
  shortReason,
  WHEEL,
  WHEELS,
  PASS,
  type CommandsModel,
  type DrsModel,
  type DuelModel,
  type Mark,
  type Note,
  type NowModel,
  type OrderModel,
  type PitTile,
  type StopModel,
  type SumPart,
  type TempoModel,
} from './model.ts';
import { quiet } from './quiet.ts';

const MARKS = { sent: ['clock', 'wysłano'], ok: ['check', 'przyjęte'], no: ['close', 'odrzucone'] } as const;
const MarkText = ({ mark }: { mark: NonNullable<Mark> }) => (
  <small className={`st ${mark}`}>
    <Icon n={MARKS[mark][0]} s={14} />
    {MARKS[mark][1]}
  </small>
);
const markClass = (mark: Mark): string => (mark ? ` ${{ sent: 'sent', ok: 'okd', no: 'nod' }[mark]}` : '');

// ---- kierowca i zakaz wyprzedzania ----
export const Now = quiet(function Now({ m, news }: { m: NowModel; news: Message | null }) {
  return (
    <div className="now">
      {news ? (
        <p id="battle" className={news.tone} role="status">
          <b>{news.text}</b>
        </p>
      ) : (
        <p className="drv">
          <Icon n={m.icon} s={18} />
          <span>Kierowca</span>
          <b>{m.text}</b>
          {m.rate && <Rate {...m.rate} bare />}
        </p>
      )}
      {!m.quiet && (
        <p className={m.ban ? 'pass no' : 'pass yea'} role="status">
          <Icon n={m.ban ? 'lock' : m.flagAhead ? 'flag' : 'check'} s={17} />
          {m.ban ?? (m.flagAhead ? 'Dozwolone, zaraz żółta flaga' : 'Wyprzedzanie dozwolone')}
        </p>
      )}
    </div>
  );
});

/** Oglądany rywal albo Safety Car. O rywalu tylko to, co widać: nazwa, prędkość i postój. */
export function Watching({ game, s, news }: { game: Game; s: Snapshot; news: Message | null }) {
  const safety = s.follow === SAFETY_CAR_ID;
  const row = s.rows.find((r) => r.id === s.follow);
  const speed = kmh((safety ? s.map.safetyCar?.speed : row?.speed) ?? 0);
  return (
    <section id="watching" className="now" role="status">
      <p>
        <Icon n="camera" s={18} />
        Oglądasz
        <b className="name">{safety ? 'Safety Car' : s.people[s.follow]!.name}</b>
        {news ? (
          <span id="battle" className={news.tone}>
            Twój bolid: <b>{news.text}</b>
          </span>
        ) : (
          <span>{rivalStop(s) ?? `${speed} km/h · polecenia nadal dotyczą Twojego auta`}</span>
        )}
      </p>
      <button className="primary" onClick={() => game.backToMe()}>
        <Icon n="back" s={18} />
        Wróć do mnie
      </button>
    </section>
  );
}

/** Najważniejsza rada o zjeździe, nad kafelkiem boksów. */
export const PitNote = quiet(function PitNote({ m }: { m: Note }) {
  return (
    <p id="pitnote" className={m.tone} role="status">
      <Icon n={m.tone === 'bad' ? 'warn' : 'tyre'} s={17} />
      {m.text}
    </p>
  );
});

// ---- walka ----
/** Przy tym odstępie (s) pasek walki jest pusty. */
const FAR = 0.8;
export const Duel = quiet(function Duel({ m }: { m: DuelModel }) {
  const gap = Math.abs(m.gap ?? 0);
  return (
    <section id="duel" role="status" aria-label="Walka o pozycję">
      <span className="dr me">
        <b>{m.me.code}</b>
        <Emblem of={m.me.livery} />
      </span>
      <div>
        <b>{m.beside ? 'OBOK' : m.gap === null ? '–' : `${pl(gap, 2)} s`}</b>
        <i>
          <u style={{ width: `${(m.beside ? 1 : Math.max(0, 1 - gap / FAR)) * 100}%` }} />
        </i>
        <small>
          {m.holds ? 'Bronisz' : 'Walka o'} P{m.position}
          {m.drs && ' · DRS aktywny'}
        </small>
      </div>
      <span className="dr">
        <Emblem of={m.rival.livery} />
        <b>{m.rival.code}</b>
      </span>
    </section>
  );
});

// ---- postój ----
export const StopBoard = quiet(function StopBoard({ m }: { m: StopModel }) {
  return (
    <section className={`stop ${m.tone}`} role="status">
      <p>
        <b>{m.title}</b>
        <small>{m.note}</small>
      </p>
      {m.wheels.length > 0 && (
        <ul className="wheels" aria-label="Koła">
          {m.wheels.map((w, i) => (
            <li key={WHEELS[i]} className={w} title={`Koło ${WHEELS[i]}: ${WHEEL[w]}`} />
          ))}
        </ul>
      )}
      {m.tyre && <TyreIcon t={m.tyre} big />}
      <output>{m.clock}</output>
    </section>
  );
});
export const Summary = quiet(function Summary({ m }: { m: readonly SumPart[] }) {
  return (
    <dl className="summary" role="status">
      {m.map((x) => (
        <div key={x.name}>
          <dt>{x.name}</dt>
          <dd>{x.value}</dd>
          <dd className="note">{x.note}</dd>
        </div>
      ))}
    </dl>
  );
});

// ---- polecenia ----
const TEMPO_NOTE = { save: 'opony dłużej', normal: 'równe tempo', attack: 'opony krócej' } as const;
const TEMPO_TITLE = {
  save: 'Kierowca hamuje wcześniej i oszczędza opony',
  normal: 'Równe tempo',
  attack: 'Kierowca hamuje później, a opony zużywają się szybciej',
} as const;

function Tempo({ game, t, over }: { game: Game; t: TempoModel; over: string | null }) {
  return (
    <button
      id={`c-${t.tempo}`}
      className={`cb${t.on ? ' on' : ''}${markClass(t.mark)}`}
      aria-pressed={t.on}
      disabled={!!over}
      title={over ?? TEMPO_TITLE[t.tempo]}
      {...press(() => game.setTempo(t.tempo))}
    >
      <span className="ik">
        <Sign n={t.tempo} />
        <kbd>{t.key}</kbd>
      </span>
      <span className="tx">
        <span className="nm">
          <b>{TEMPO_NAME[t.tempo]}</b>
          {t.on && <Icon n="check" s={17} />}
        </span>
        {t.mark && !(t.mark === 'ok' && t.on) ? (
          <MarkText mark={t.mark} />
        ) : t.risky ? (
          <small className="risk" title="Limity toru: następny wyjazd to kara">
            ryzyko kary
          </small>
        ) : t.range ? (
          <small className="rg" title={`Opony w tym tempie: ${pl(t.range.laps)} okr.`}>
            <i>
              <u style={{ width: `${t.range.part * 100}%` }} className={t.range.enough ? 'ok' : ''} />
            </i>
            {t.range.enough ? 'do mety' : `${pl(t.range.laps)} okr.`}
          </small>
        ) : (
          <small>{TEMPO_NOTE[t.tempo]}</small>
        )}
      </span>
    </button>
  );
}

interface CmdProps {
  readonly id: string;
  readonly sign: SignName;
  readonly name: string;
  readonly m: OrderModel;
  readonly over: string | null;
  readonly title: string;
  readonly act: () => void;
  readonly ready?: boolean;
  readonly children?: ReactNode;
}
/** Zablokowanego przycisku nie wyłącza: naciśnięcie nadal odpowiada powodem, tak jak klawisz. */
function Cmd({ id, sign, name, m, over, title, act, ready, children }: CmdProps) {
  const no = m.blocked || !!over;
  return (
    <button
      id={id}
      className={`cb cm${m.active ? ' act' : no ? ' no' : ready ? ' rdy' : ''}${markClass(m.mark)}`}
      aria-pressed={m.active}
      aria-disabled={no}
      disabled={!!over}
      title={over ?? (m.blocked ? `Teraz niedostępne: ${m.text}` : title)}
      {...press(act)}
    >
      <span className="ik">
        <Sign n={no ? 'lock' : sign} />
        <kbd>{m.key}</kbd>
      </span>
      <span className="tx">
        <span className="nm">
          <b>{name}</b>
        </span>
        {/* przy odmowie więcej mówi jej powód */}
        {m.mark && !(m.mark === 'ok' && m.active) && !(m.mark === 'no' && no) ? (
          <MarkText mark={m.mark} />
        ) : (
          <small>{over ? 'koniec' : shortReason(m.text)}</small>
        )}
      </span>
      {children}
    </button>
  );
}
function Drs({ game, m, over }: { game: Game; m: DrsModel; over: string | null }) {
  if (m.manual)
    return (
      <Cmd
        {...{ id: 'c-drs', sign: 'drs', name: 'DRS', m, over, ready: m.ready }}
        title="Otwórz skrzydło w strefie DRS. Zamyka się samo przy hamowaniu"
        act={() => game.pressDrs()}
      />
    );
  // w automacie skrzydło otwiera kierowca, więc to stan, a nie przycisk
  return (
    <div
      id="drs"
      className={`cb cm auto${m.active ? ' act' : ''}`}
      role="status"
      title="DRS otwiera kierowca. Sterowanie zmienisz w szybkich ustawieniach"
    >
      <span className="ik">
        <Sign n="drs" />
        <em>auto</em>
      </span>
      <span className="tx">
        <span className="nm">
          <b>DRS</b>
        </span>
        <small>{over ? 'koniec' : shortReason(m.text)}</small>
      </span>
    </div>
  );
}

export const Commands = quiet(function Commands({ game, m }: { game: Game; m: CommandsModel }) {
  const { over, defend, boost, drs } = m;
  return (
    <section id="cmds" data-edge="bottom" aria-label="Polecenia dla Twojego kierowcy">
      <div className="cg tempo" role="group" aria-label="Tempo">
        {m.tempos.map((t) => (
          <Tempo key={t.tempo} {...{ game, t, over }} />
        ))}
      </div>
      <div className="cg" role="group" aria-label="Walka">
        <Cmd
          {...{ id: 'c-defend', sign: 'defend', name: 'Obrona', m: defend, over }}
          title="Broń wewnętrznej przed zakrętem. Jeden ruch na prostej, wolniejszy zakręt"
          act={() => game.defend()}
        >
          {defend.part > 0 && (
            <i className="cl" aria-hidden="true">
              <u style={{ '--f': defend.part } as CSSProperties} />
            </i>
          )}
        </Cmd>
        <Cmd
          {...{ id: 'c-boost', sign: 'boost', name: 'Boost', m: boost, over }}
          title="Krótki impuls mocy z baterii. Bateria ładuje się przy hamowaniu, a kierowca też z niej korzysta"
          act={() => game.boost()}
        >
          <i className="cl" role="img" aria-label={`Energia ${Math.floor(boost.store * 100)}%`}>
            {[0, 1, 2, 3].map((k) => (
              <u key={k} style={{ '--f': Math.max(0, Math.min(1, boost.store * 4 - k)) } as CSSProperties} />
            ))}
          </i>
        </Cmd>
        <Drs {...{ game, m: drs, over }} />
      </div>
    </section>
  );
});

// ---- boksy ----
/** Po zmianie stanu kafelka drugie kliknięcie z podwójnego trafiłoby w inny przycisk, więc przez chwilę nic nie robi (ms). */
const SETTLE = 350;

/**
 * Kafelek boksów ma w pasku stałą szerokość. Napis i przyciski „Zmień” i „Odwołaj” stoją w osobnych kolumnach siatki,
 * więc przy żadnym numerze okrążenia i żadnym stanie nie mogą na siebie wejść.
 */
export const PitBox = quiet(function PitBox({ game, m, open, toggle }: PitBoxProps) {
  const { state, tyre, pass, lap, mark } = m;
  const kind = state === 'set' || state === 'locked' ? 'set' : 'call';
  const since = useRef(0);
  const [before, setBefore] = useState(kind);
  useEffect(() => {
    if (before === kind) return;
    since.current = performance.now();
    setBefore(kind);
  }, [before, kind]);
  const act = (fn: () => void) =>
    press(() => {
      if (performance.now() - since.current > SETTLE && mark !== 'sent') fn();
    });
  const icon = pass ? <PassIcon /> : <TyreIcon t={tyre} big />;
  if (kind === 'set')
    return (
      <div className={`cg pit set${markClass(mark)}`} role="group" aria-label="Zjazd do boksu">
        <p className="cb go" role="status">
          {icon}
          <span className="tx">
            <b className="nm">
              {pass ? 'Kara' : 'Zjazd'}, okr. {lap}
            </b>
            {mark && mark !== 'ok' ? (
              <MarkText mark={mark} />
            ) : (
              <small>{state === 'locked' ? 'już nie zmienisz' : 'potwierdzony'}</small>
            )}
          </span>
        </p>
        {state === 'set' && (
          <span className="two">
            <button className="cb sm change" aria-expanded={open} {...act(toggle)}>
              Zmień
            </button>
            <button className="cb sm change" {...act(() => game.cancelBox())}>
              Odwołaj
            </button>
          </span>
        )}
      </div>
    );
  const off = state === 'off';
  return (
    <div className={`cg pit${off ? ' no' : ''}`} role="group" aria-label="Zjazd do boksu">
      <button
        id="c-box"
        className={`cb go${state === 'ask' ? ' ask' : ''}${markClass(mark)}`}
        disabled={off}
        title={
          off
            ? `Bez zjazdu: ${m.why}`
            : pass
              ? `Zjedź po karę (${PASS[pass]}), bez zmiany opon`
              : `Zjedź na końcu okrążenia ${lap} na zalecane opony: ${compoundName(tyre).toLowerCase()}`
        }
        {...act(() => game.box())}
      >
        <span className="ik">
          <Sign n={off ? 'lock' : 'pit'} />
          <kbd>{m.key}</kbd>
        </span>
        <span className="tx">
          <b className="nm">{state === 'ask' ? `Okr. ${lap}?` : pass ? 'Kara' : 'Boksy'}</b>
          {mark ? (
            <MarkText mark={mark} />
          ) : (
            <small>
              {off
                ? m.reason
                : state === 'ask'
                  ? 'jeszcze raz'
                  : pass
                    ? PASS[pass]
                    : `po ${compoundName(tyre).toLowerCase()}`}
            </small>
          )}
        </span>
      </button>
      <button
        className="cb sm more"
        aria-expanded={open}
        disabled={off}
        title="Okrążenie zjazdu, opony i strata"
        {...act(toggle)}
      >
        <Icon n={open ? 'down' : 'up'} s={18} />
        Strategia
      </button>
    </div>
  );
});
interface PitBoxProps {
  readonly game: Game;
  readonly m: PitTile;
  readonly open: boolean;
  readonly toggle: () => void;
}
