/** Lewy górny róg: znak gry, okrążenia i kolejność z odstępami. Kliknięcie kierowcy przenosi na niego kamerę. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Game } from '../../app/game.ts';
import { SAFETY_CAR_ID } from '../../sim/seen.ts';
import { compoundName } from '../../sim/pit/names.ts';
import { Brand, Emblem, Icon, TyreIcon } from './icons.tsx';
import type { TowerModel, TowerRow } from './model.ts';
import { quiet } from './quiet.ts';

/** Tyle ms po zmianie miejsca wiersz ma strzałkę i podświetlenie. */
const MOVED = 2600;
/** Przy większej liczbie okrążeń podziałka zamienia się w ciągły pasek. */
const TICKS = 26;

/** Wiersz płynnie przejeżdża na nowe miejsce, a przez chwilę widać, czy awansował. */
function useMoves(rows: readonly TowerRow[], calm: boolean) {
  const list = useRef<HTMLOListElement>(null);
  const tops = useRef(new Map<string, number>());
  const places = useRef(new Map<string, number>());
  const [moved, setMoved] = useState<Readonly<Record<string, 'gain' | 'loss'>>>({});
  const order = rows.map((r) => r.id).join(' ');
  useLayoutEffect(() => {
    const change: Record<string, 'gain' | 'loss'> = {};
    list.current?.querySelectorAll<HTMLElement>('li[data-id]').forEach((li) => {
      const id = li.dataset['id']!;
      const [was, now] = [tops.current.get(id), li.offsetTop];
      tops.current.set(id, now);
      if (was !== undefined && was !== now && !calm)
        li.animate([{ transform: `translateY(${was - now}px)` }, { transform: 'none' }], {
          duration: 520,
          easing: 'cubic-bezier(.3,.8,.25,1)',
        });
    });
    rows.forEach(({ id }, i) => {
      const was = places.current.get(id);
      places.current.set(id, i);
      if (was !== undefined && was !== i) change[id] = i < was ? 'gain' : 'loss';
    });
    if (Object.keys(change).length) setMoved(change);
    // liczy się tylko zmiana kolejności
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);
  useEffect(() => {
    if (!Object.keys(moved).length) return;
    const timer = setTimeout(() => setMoved({}), MOVED);
    return () => clearTimeout(timer);
  }, [moved]);
  return { list, moved };
}

function Laps({ lap, laps }: { lap: number; laps: number }) {
  return (
    <i className="ticks" aria-hidden="true">
      {laps > TICKS ? (
        <u className="long" style={{ '--f': (lap - 1) / laps, '--n': 1 / laps } as CSSProperties} />
      ) : (
        Array.from({ length: laps }, (_, k) => (
          <u key={k} className={k + 1 < lap ? 'done' : k + 1 === lap ? 'cur' : ''} />
        ))
      )}
    </i>
  );
}

export const Tower = quiet(function Tower({ game, m, calm }: { game: Game; m: TowerModel; calm: boolean }) {
  const { list, moved } = useMoves(m.rows, calm);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section id="tower" data-edge="left" aria-label="Kolejność">
      <header id="strip" className="brand">
        <Brand />
        <p className="lap">
          <small>OKR.</small> <b>{m.lap}</b> <span>/ {m.laps}</span>
        </p>
        <Laps lap={m.lap} laps={m.laps} />
        {(m.time || m.ping !== null || m.rate !== null) && (
          <p className="facts">
            {m.time && (
              <span className="racetime">
                Czas wyścigu <b>{m.time}</b>
              </span>
            )}
            {m.rate !== null && (
              <span className="rate" title="Przyspieszenie czasu z panelu F2">
                ×{m.rate}
              </span>
            )}
            {m.ping !== null && (
              <span className={`ping${m.ping > 250 ? ' slow' : ''}`} title="Opóźnienie połączenia z gospodarzem">
                Łącze <b>{m.ping} ms</b>
              </span>
            )}
          </p>
        )}
      </header>
      <div className="cols">
        <span>Poz.</span>
        <span>Kierowca</span>
        <button
          onClick={() => game.setPrefs({ toLeader: !m.toLeader })}
          title="Przełącz sposób liczenia odstępu"
          aria-label={`Odstępy ${m.toLeader ? 'do lidera' : 'do poprzednika'}. Przełącz`}
        >
          <Icon n="swap" s={15} />
          {m.toLeader ? 'Do lidera' : 'Do poprzednika'}
        </button>
      </div>
      <ol ref={list}>
        {m.safety && (
          <li className={`row safety${m.safety.watched ? ' watched' : ''}`}>
            <button
              className={m.safety.watched ? 'hit watched' : 'hit'}
              onClick={() => game.watch(SAFETY_CAR_ID)}
              aria-pressed={m.safety.watched}
              title="Obserwuj Safety Car"
            >
              <span className="p">
                <Icon n="flag" s={18} />
              </span>
              <span className="emb plate">SC</span>
              <span className="who">
                <b>Safety Car</b>
              </span>
              <span className="gap word">{m.safety.where}</span>
            </button>
          </li>
        )}
        {m.rows.map((r) => (
          <Row
            key={r.id}
            {...{ game, r, open: open === r.id, moved: moved[r.id] ?? '' }}
            toggle={() => setOpen(open === r.id ? null : r.id)}
          />
        ))}
      </ol>
      {m.table && (
        <button
          className="whole"
          aria-expanded={m.table === 'full'}
          onClick={() => game.setPrefs({ fullTower: m.table === 'short' })}
        >
          <Icon n={m.table === 'full' ? 'up' : 'down'} s={16} />
          {m.table === 'full' ? 'Skróć tabelę' : `Cała tabela, ${m.cars} aut`}
        </button>
      )}
    </section>
  );
});

interface RowProps {
  readonly game: Game;
  readonly r: TowerRow;
  readonly open: boolean;
  readonly moved: string;
  readonly toggle: () => void;
}
function Row({ game, r, open, moved, toggle }: RowProps) {
  const state = [
    r.me && 'me',
    r.watched && 'watched',
    r.dead && 'dead',
    r.skipped && 'skip',
    open && 'open',
    moved,
  ].filter(Boolean);
  return (
    <li data-id={r.id} className={['row', ...state].join(' ')}>
      <button
        className={['hit', r.me && 'me', r.watched && 'watched'].filter(Boolean).join(' ')}
        onClick={() => game.watch(r.id)}
        aria-pressed={r.watched}
        aria-label={`${r.position}. ${r.name}${r.me ? ', Twoje auto' : ''}, ${r.gap}. Obserwuj`}
        title={`Obserwuj: ${r.name}`}
      >
        <span className="p">{r.position}</span>
        <i className="mv" aria-hidden="true" />
        <Emblem of={r.livery} />
        <span className="who">
          <b>{r.code}</b>
          {r.me && <i className="you">TY</i>}
          {r.watched && <Icon n="camera" s={18} />}
        </span>
        <span className={r.word ? 'gap word' : 'gap'}>
          <em>{r.gap}</em>
          {r.penalty > 0 && <strong title="Kara doliczana do wyniku">kara +{r.penalty} s</strong>}
        </span>
        {r.tyre && <TyreIcon t={r.tyre} />}
      </button>
      <button className="exp" aria-expanded={open} aria-label={`Szczegóły: ${r.name}`} onClick={toggle}>
        <Icon n={open ? 'up' : 'down'} s={16} />
      </button>
      {open && (
        <div className="info">
          <b>{r.name}</b>
          <span>
            nr {r.number} · {r.livery.name}
          </span>
          <span>
            {r.tyre && `Opony ${compoundName(r.tyre).toLowerCase()}, ${r.age ? `${r.age} okr.` : 'nowe'} · `}
            {r.stops ? `postoje: ${r.stops}` : 'bez postoju'}
          </span>
        </div>
      )}
    </li>
  );
}
