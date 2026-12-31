/** Panel strategii: na końcu którego okrążenia zjechać, po jakie opony i ile to będzie kosztować. */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Game } from '../../app/game.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { TEMPO_NAME } from '../format.ts';
import { press } from '../press.ts';
import { Icon, Sign, TyreIcon } from './icons.tsx';
import { lasts, pl, planLine, tooShort, type PlanModel } from './model.ts';
import { quiet } from './quiet.ts';

/** Tyle numerów okrążeń mieści się na osi. */
const NUMBERS = 14;
/** Tyle uwag naraz da się przeczytać w biegu. */
const NOTES = 2;

const limit = (v: number, low: number, high: number): number => Math.max(low, Math.min(high, v));

export const Strategy = quiet(function Strategy({ game, m, close }: { game: Game; m: PlanModel; close: () => void }) {
  const [tyre, pick] = useState<Compound>(m.tyre);
  const [wanted, setLap] = useState(m.lap);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('[role=radio][aria-checked=true]')?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // to samo naciśnięcie nie może jeszcze otworzyć pauzy
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // tylko przy otwarciu: close zawsze robi to samo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const last = m.laps - 1;
  // wybrane okrążenie mogło już minąć: zostaje najbliższe możliwe
  const lap = limit(wanted, Math.min(m.earliest, last), last);
  const n = m.laps - m.from + 1;
  const X = (laps: number): string => `${limit((laps / n) * 100, 0, 100).toFixed(2)}%`;
  /** Koniec okrążenia zjazdu na osi, droga nowych opon do mety i miejsce, w którym skończą się obecne. */
  const cut = lap - m.from + 1;
  const rest = m.laps - lap;
  const end = m.driven + m.now.laps;
  const late = end < cut;
  /** Podpis obok miejsca na osi: przy prawym brzegu staje po lewej stronie, bo dalej by się nie zmieścił. */
  const at = (laps: number) =>
    laps / n > (late ? 0.6 : 0.7) ? { className: 'back', style: { right: X(n - laps) } } : { style: { left: X(laps) } };
  /** Na krótkim pasku za zjazdem nie ma miejsca na napis. */
  const tight = rest / n < 0.24;
  /** Uwaga o mecie dotyczy wybranego okrążenia i opon, a nie najbliższego zjazdu, który zna prognoza. */
  const chosen = m.tyres.find((t) => t.id === tyre);
  // m.from: plan liczy się od nowa na każdym okrążeniu, a nie w każdej klatce
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan = useMemo(() => game.outlookFor(tyre, lap), [game, tyre, lap, m.from, m.now.tyre]);
  const line = plan && planLine(m.now.tyre, plan);
  const short = chosen && !plan && !lasts(chosen.laps, rest);
  const notes: PlanModel['notes'] = [
    ...(short ? [{ text: tooShort(chosen.name), tone: 'bad' as const }] : []),
    ...m.notes,
  ];
  const step = Math.ceil(n / NUMBERS);
  const changed = !m.order || m.order.pass || m.order.lap !== lap || m.order.tyre !== tyre;
  const send = (): void => {
    game.box(tyre, lap);
    close();
  };
  return (
    <section id="strategy" ref={box} aria-label="Strategia boksów">
      <header>
        <Sign n="pit" />
        <b>Strategia boksów</b>
        <small>Wybierz okrążenie zjazdu i opony</small>
        <button aria-label="Zamknij" onClick={close}>
          <Icon n="close" s={18} />
        </button>
      </header>
      <div className="sp" style={{ '--x': cut / n, '--n': n / step } as CSSProperties}>
        <div className="axis">
          <span>
            Okrążenie
            <button onClick={() => setLap(lap - 1)} disabled={lap <= m.earliest} aria-label="Zjazd okrążenie wcześniej">
              <Icon n="minus" s={16} />
            </button>
            <button onClick={() => setLap(lap + 1)} disabled={lap >= last} aria-label="Zjazd okrążenie później">
              <Icon n="plus" s={16} />
            </button>
          </span>
          <p>
            {Array.from({ length: n }, (_, k) => {
              const L = m.from + k;
              const possible = L >= m.earliest && L <= last;
              return (
                <button
                  key={L}
                  className={L === lap ? 'on' : ''}
                  aria-pressed={L === lap}
                  disabled={!possible}
                  title={possible ? `Zjazd na końcu okrążenia ${L}` : 'Na tym okrążeniu nie ma już zjazdu'}
                  aria-label={`Okrążenie ${L}`}
                  onClick={() => setLap(L)}
                >
                  {L === lap || (k % step === 0 && Math.abs(L - lap) >= step) ? L : ''}
                </button>
              );
            })}
          </p>
        </div>
        <div className="plan now-t">
          <span className="n">
            <TyreIcon t={m.now.tyre} />
            <span>
              <b>Teraz</b>
              <small>{TEMPO_NAME[m.tempo].toLowerCase()}</small>
            </span>
          </span>
          <p>
            <i className="was" style={{ left: X(m.driven), width: X(Math.min(m.now.laps, n - m.driven)) }} />
            <i className={late ? 'fill late' : 'fill'} style={{ left: X(m.driven), width: X(cut - m.driven) }} />
            <em {...at(late ? cut : Math.max(cut, end))}>
              {late ? 'mogą nie wytrzymać' : `na ok. ${pl(m.now.laps)} okr.`}
            </em>
          </p>
        </div>
        <div className="choice" role="radiogroup" aria-label="Opony na zmianę">
          {m.tyres.map((t) => {
            const ok = lasts(t.laps, rest);
            const word = <span>{ok ? 'do mety' : `${pl(t.laps)} okr.`}</span>;
            return (
              <button
                key={t.id}
                role="radio"
                aria-checked={t.id === tyre}
                className={t.id === tyre ? 'plan on' : 'plan'}
                title={t.note}
                {...press(() => pick(t.id))}
              >
                <span className="n">
                  <TyreIcon t={t.id} />
                  <span>
                    <b>{t.name}</b>
                    <small>{t.id === m.suggested ? 'zalecane' : (t.slower ?? `nowe na ${pl(t.laps)} okr.`)}</small>
                  </span>
                </span>
                <span className="p">
                  <i className={ok ? 'fill ok' : 'fill'} style={{ left: X(cut), width: X(Math.min(rest, t.laps)) }}>
                    {!tight && word}
                  </i>
                  {tight && <em {...at(cut)}>{word}</em>}
                </span>
              </button>
            );
          })}
        </div>
        <i className="cut" />
      </div>
      {m.weather && (
        <div className="sky">
          <p>
            <b>Pogoda</b> {m.weather.now}. {m.weather.ahead}
          </p>
          {/* spodziewana woda na linii jazdy na tej samej osi okrążeń */}
          <small>Woda na torze</small>
          <p className="water" aria-label="Spodziewana woda na torze">
            <i style={{ left: 0, width: X(1), opacity: m.weather.water[0] ?? 0 }} />
            {m.weather.water.map((w, k) => (
              <i key={k} style={{ left: X(k + 1), width: X(1), opacity: w }} title={`Okr. ${m.from + k + 1}`} />
            ))}
          </p>
        </div>
      )}
      {line && (
        <p className="way" role="status">
          <b>{line.title}</b> {line.why}
        </p>
      )}
      {notes.slice(0, NOTES).map((x) => (
        <p key={x.text} className={`tip ${x.tone}`}>
          <Icon n={x.tone === 'bad' ? 'warn' : 'tyre'} s={16} />
          {x.text}
        </p>
      ))}
      <footer>
        <p className="cost">
          <span>
            {lap === m.cost.lap ? 'Stracisz ok.' : `Przy zjeździe na okr. ${m.cost.lap} stracisz ok.`}{' '}
            <b>{m.cost.loss} s</b>
          </span>
          <span>
            i wrócisz na <b>{m.cost.place}</b>
          </span>
          {m.cost.cheap && <em>taniej niż zwykle</em>}
        </p>
        {m.wing && (
          <button
            id="c-wing"
            className={m.wing.on ? 'wing on' : 'wing'}
            aria-pressed={m.wing.on}
            {...press(() => game.setWing(!m.wing!.on))}
          >
            <Icon n="wrench" s={18} />
            Nowe skrzydło <b>{m.wing.on ? `tak, +${m.wing.seconds} s` : 'nie'}</b>
          </button>
        )}
        <button className="yes" disabled={!changed || m.mark === 'sent'} {...press(send)}>
          <Icon n="check" />
          {m.order && !m.order.pass ? 'Zmień plan' : 'Potwierdź zjazd'}, okr. {lap}
        </button>
      </footer>
    </section>
  );
});
