/**
 * Trening i kwalifikacje na ekranie: tabela czasów z granicą awansu i panel własnego przejazdu. Te same dwa panele ma duży
 * HUD i HUD na telefon. Niczego nie liczą: czytają widok sesji i wydają polecenia graczowi.
 */
import { useState, type CSSProperties } from 'react';
import type { Game, Snapshot } from '../app/game.ts';
import { keyName } from '../app/keys.ts';
import { STAGE_TEXT, type SectorView, type SessionRowView, type SessionView } from '../app/session-view.ts';
import { TYRES } from '../render/scene/tyre.ts';
import type { Compound, Tempo } from '../sim/params.ts';
import { compoundName } from '../sim/pit/names.ts';
import { PROGRAMMES, type Programme } from '../sim/quali.ts';
import { clock, DASH, TEMPO_NAME } from './format.ts';
import { press } from './press.ts';
import './session.css';

const signed = (s: number): string => `${s < 0 ? '−' : '+'}${Math.abs(s).toFixed(3).replace('.', ',')}`;
const Tyre = ({ c }: { c: Compound }) => (
  <i className="st" style={{ '--ty': TYRES[c].color } as CSSProperties} title={`Opony: ${compoundName(c)}`}>
    {c}
  </i>
);

function phaseText(v: SessionView): string {
  if (v.phase === 'break') return v.part + 1 < v.parts.length ? `Za chwilę ${v.parts[v.part + 1]}` : 'Koniec sesji';
  if (v.phase === 'flag') return v.kind === 'lap' ? 'Trwają próby' : 'Koniec czasu, trwają ostatnie próby';
  return v.kind === 'lap' ? 'Każdy jedzie jedno okrążenie, osobno' : 'Do końca czasu';
}

/** Ile wierszy mieści się na telefonie: czołówka, okolica gracza i granica awansu. */
const SHORT = 5;
function shortRows(rows: readonly SessionRowView[], me: string, go: number): readonly SessionRowView[] {
  const keep = new Set<number>([0]);
  const mine = rows.findIndex((r) => r.id === me);
  for (const i of [mine, go - 1, go, mine - 1, mine + 1])
    if (i >= 0 && i < rows.length && keep.size < SHORT) keep.add(i);
  return rows.filter((_, i) => keep.has(i));
}

export function SessionTower({ game, s, v, small }: { game: Game; s: Snapshot; v: SessionView; small: boolean }) {
  const [all, setAll] = useState(false);
  const long = small && v.rows.length > SHORT;
  const rows = long && !all ? shortRows(v.rows, s.me, v.go) : v.rows;
  return (
    <section id="ses-table" className={small ? 'small' : ''} data-edge="left" aria-label={`Tabela: ${v.name}`}>
      <header>
        <b>{v.name}</b>
        {v.left !== null && (
          <time className={v.phase === 'run' && v.left < 30 ? 'low' : ''} role="timer">
            {clock(v.left, 0)}
          </time>
        )}
        <small>{phaseText(v)}</small>
        {s.rate !== 1 && <em title="Przyspieszenie czasu">×{s.rate}</em>}
      </header>
      <ol>
        {rows.map((r) => (
          <li
            key={r.id}
            data-id={r.id}
            className={[
              r.id === s.me && 'me',
              r.id === s.follow && 'watched',
              r.out && 'out',
              v.go > 0 && r.place === v.go && 'cut',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <button onClick={() => game.watch(r.id)} title={`Obserwuj: ${s.people[r.id]!.name}`}>
              <b>{r.place}</b>
              <u style={{ background: s.people[r.id]!.look.c1 }} />
              <span>{s.people[r.id]!.code}</span>
              <small>{r.out ? `odpadł w ${r.out}` : STAGE_TEXT[r.stage]}</small>
              <strong>
                {r.time === null
                  ? DASH
                  : r.place === 1 || r.gap === null
                    ? clock(r.time)
                    : `+${r.gap.toFixed(3).replace('.', ',')}`}
              </strong>
              {r.compound ? <Tyre c={r.compound} /> : <i className="st none" />}
            </button>
          </li>
        ))}
      </ol>
      {long && (
        <button className="whole" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Skróć' : `Wszyscy (${v.rows.length})`}
        </button>
      )}
    </section>
  );
}

const PROGRAM: Readonly<Record<Programme, readonly [name: string, note: string]>> = {
  engineer: ['Inżynier', 'na zmianę szybkie okrążenia i długie przejazdy'],
  quali: ['Tempo kwalifikacyjne', 'pojedyncze szybkie okrążenia'],
  race: ['Tempo wyścigowe', 'długi przejazd na jednym komplecie'],
};

const Sector = ({ n, v }: { n: number; v: SectorView }) => (
  <li className={v.mark ?? ''} title={v.mark === 'best' ? 'Najlepszy sektor tej części' : undefined}>
    <small>S{n}</small>
    <b>{v.time === null ? DASH : v.time.toFixed(3).replace('.', ',')}</b>
    <em>{v.delta === null ? (v.mark === 'best' ? 'najlepszy' : '') : signed(v.delta)}</em>
  </li>
);

/** Zdanie o tym, co dzieje się z autem gracza. */
function story(v: SessionView): string {
  const { mine } = v;
  if (v.phase === 'break')
    return v.go > 0
      ? mine.active && mine.place > v.go
        ? 'Odpadasz w tej części'
        : 'Część zakończona'
      : 'Sesja zakończona';
  if (!mine.active) return 'Dalej jadą już inni. Możesz ich oglądać.';
  if (mine.bad && mine.stage === 'timed') return `Okrążenie skasowane: ${mine.bad}`;
  if (mine.stage === 'garage') {
    if (mine.leaves !== null) return mine.leaves < 1 ? 'Wyjeżdżasz' : `Wyjazd za ${Math.ceil(mine.leaves)} s`;
    if (v.kind !== 'lap' && mine.latest !== null)
      return mine.latest > 0
        ? `W garażu. Na próbę zdążysz jeszcze przez ${clock(mine.latest, 0)}`
        : 'Za mało czasu na następną próbę';
    return 'W garażu';
  }
  if (mine.road) return mine.road;
  if (mine.stage === 'prep') return 'Przygotowanie: opony i miejsce przed linią';
  if (mine.stage === 'abort') return 'Próba przerwana. Szykujemy następną na tych oponach';
  if (mine.stage === 'out') return 'Okrążenie wyjazdowe: czas ruszy na linii mety';
  if (mine.stage === 'cool') return 'Wolne okrążenie przed następną próbą';
  if (mine.stage === 'timed') return 'Okrążenie pomiarowe';
  if (mine.stage === 'in') return 'Wracasz do garażu';
  return mine.tries ? 'Twoje próby są skończone' : 'Bez próby w tej części';
}

export function SessionRun({ game, s, v, small }: { game: Game; s: Snapshot; v: SessionView; small: boolean }) {
  const { mine } = v;
  const [picked, pick] = useState<Compound | null>(null);
  const tyre = picked && mine.tyres.includes(picked) ? picked : (mine.chosen ?? mine.advised);
  const garage = mine.active && mine.stage === 'garage';
  const timed = mine.stage === 'timed';
  const me = s.rows.find((r) => r.id === s.me)!;
  const idle = !timed && v.kind !== 'lap';
  const ended = v.kind === 'practice' ? 'Zakończ trening' : 'Kończę tę część';
  // tempo wybrane na okrążeniu wyjazdowym obowiązuje od linii, więc przyciski są te same co na próbie
  const paces = timed || (v.kind !== 'lap' && mine.active && ['out', 'prep', 'cool', 'abort'].includes(mine.stage));
  const pace = timed ? me.tempo : mine.push;
  return (
    <section id="ses-run" className={small ? 'small' : ''} data-edge="bottom" aria-label="Twój przejazd">
      <div className="ses-top">
        <p className="ses-state" role="status">
          <b>{story(v)}</b>
          {v.line && <span className={v.line.good ? 'good' : 'bad'}>{v.line.text}</span>}
        </p>
        <p className="ses-time">
          <b>{mine.running !== null ? clock(mine.running, 1) : mine.best !== null ? clock(mine.best) : DASH}</b>
          <small>
            {mine.running !== null
              ? mine.best !== null
                ? `najlepsze ${clock(mine.best)}`
                : 'pierwsza próba'
              : mine.best !== null
                ? `Twój czas, P${mine.place}`
                : 'bez czasu'}
          </small>
        </p>
        <ul className="ses-sectors" aria-label="Sektory">
          {mine.sectors.map((x, i) => (
            <Sector key={i} n={i + 1} v={x} />
          ))}
        </ul>
      </div>
      <div className="ses-acts">
        {v.kind === 'practice' && mine.active && mine.stage !== 'done' && !timed && (
          <div role="group" aria-label="Program treningu" className="ses-programs">
            {PROGRAMMES.map((p) => (
              <button
                key={p}
                data-program={p}
                aria-pressed={mine.program === p}
                title={PROGRAM[p][1]}
                onClick={() => game.run({ run: 'program', program: p })}
              >
                <b>{PROGRAM[p][0]}</b>
              </button>
            ))}
          </div>
        )}
        {garage && (
          <div role="group" aria-label="Opony na wyjazd" className="ses-tyres">
            {mine.tyres.map((c) => (
              <button
                key={c}
                data-tyre={c}
                aria-pressed={tyre === c}
                title={`${compoundName(c)}${c === mine.advised ? ', radzi inżynier' : ''}`}
                onClick={() => {
                  pick(c);
                  // w sesji z jednym okrążeniem wyjazd jest ustalony, więc sam wybór opon jest całym poleceniem
                  if (v.kind === 'lap') game.run({ run: 'go', compound: c });
                }}
              >
                <Tyre c={c} />
                {c === mine.advised && <small>rada</small>}
              </button>
            ))}
          </div>
        )}
        {garage && v.kind !== 'lap' && (
          <button
            id="ses-go"
            className="main"
            disabled={mine.blocked !== null}
            title={mine.blocked ?? ''}
            {...press(() => mine.blocked === null && game.run({ run: 'go', compound: tyre }))}
          >
            <b>Wyjedź</b>
            <kbd>{keyName(s.keys.box)}</kbd>
          </button>
        )}
        {paces &&
          (['normal', 'attack'] as const satisfies readonly Tempo[]).map((t) => (
            <button key={t} id={`c-${t}`} aria-pressed={pace === t} {...press(() => game.setTempo(t))}>
              <b>{TEMPO_NAME[t]}</b>
              <kbd>{keyName(s.keys[t])}</kbd>
              <small>
                {timed ? (t === 'attack' ? 'szybciej, ale łatwiej o błąd' : 'pewniej') : 'na następną próbę'}
              </small>
            </button>
          ))}
        {timed && v.kind !== 'lap' && (
          <button id="ses-again" aria-pressed={mine.again} onClick={() => game.run({ run: 'again', on: !mine.again })}>
            <b>Jeszcze jedna próba</b>
            <small>bez zjazdu, na tych oponach</small>
          </button>
        )}
        {timed && v.kind !== 'lap' && (
          <button id="ses-abort" onClick={() => game.run({ run: 'abort' })}>
            <b>Przerwij próbę</b>
            <small>zostajesz na torze do następnej</small>
          </button>
        )}
        {mine.active && v.kind !== 'lap' && !['garage', 'in', 'done'].includes(mine.stage) && (
          <button id="ses-box" {...press(() => game.run({ run: 'box' }))}>
            <b>{timed ? 'Przerwij i zjedź' : 'Do garażu'}</b>
            <kbd>{keyName(s.keys.box)}</kbd>
          </button>
        )}
        {mine.active && v.kind !== 'lap' && mine.stage !== 'done' && (
          <button id="ses-auto" aria-pressed={mine.auto} onClick={() => game.run({ run: 'auto', on: !mine.auto })}>
            <b>{mine.auto ? 'Inżynier decyduje' : 'Zdaj się na inżyniera'}</b>
          </button>
        )}
        {mine.active && v.kind !== 'lap' && mine.stage !== 'done' && !mine.quit && v.phase === 'run' && !timed && (
          <button id="ses-done" onClick={() => game.run({ run: 'done' })}>
            <b>{ended}</b>
          </button>
        )}
        {!s.net && idle && v.phase !== 'break' && (
          <button id="ses-hurry" aria-pressed={s.rate !== 1} onClick={() => game.hurry(s.rate === 1)}>
            <b>{s.rate === 1 ? 'Przyspiesz czas' : 'Zwykły czas'}</b>
          </button>
        )}
        {!s.net && !mine.active && v.kind === 'quali' && v.phase !== 'done' && (
          <button id="ses-leave" className="main" onClick={() => game.toStartScreen()}>
            <b>Przejdź do wyników</b>
          </button>
        )}
        {s.follow !== s.me && (
          <button id="ses-back" onClick={() => game.backToMe()}>
            <b>Wróć do mnie</b>
          </button>
        )}
      </div>
    </section>
  );
}
