import { useState } from 'react';
import type { Game, Snapshot } from '../app/game.ts';

import { rulesetName } from '../rules/fia2025.ts';
import type { Mode } from '../sim/types.ts';
import type { DrsView } from '../sim/drs.ts';
import { TEMPO_NAME } from './format.ts';
import { copyText } from './copy.ts';
import { useDrag } from './drag.ts';
import { Icon } from './Icon.tsx';

const MODE_NAME: Readonly<Record<Mode, string>> = {
  free: 'jedzie swoje',
  tow: 'w cieniu',
  attack: 'atak',
  beside: 'obok, ma miejsce',
  yield: 'odpuszcza',
  defend: 'obrona',
};
const LANE_NAME: Readonly<Record<string, string>> = {
  '-10': 'proste wyjście, wejście z lewej',
  '-9': 'wczesne odsunięcie w lewo',
  '-8': 'długi łuk po lewej',
  '-7': 'późny szczyt, wejście z lewej',
  '-5': 'środek, bliżej lewej',
  '-4': 'kontra z lewej',
  '-3': 'nurkowanie z lewej',
  '-2': 'lewa krawędź',
  '-1': 'lewy',
  '0': 'linia wyścigowa',
  '1': 'prawy',
  '2': 'prawa krawędź',
  '3': 'nurkowanie z prawej',
  '4': 'kontra z prawej',
  '5': 'środek, bliżej prawej',
  '7': 'późny szczyt, wejście z prawej',
  '8': 'długi łuk po prawej',
  '9': 'wczesne odsunięcie w prawo',
  '10': 'proste wyjście, wejście z prawej',
};
const RATES = [1, 2, 4, 8];

/** Strefa, zmierzony odstęp, powód blokady i stan skrzydła. */
const drsText = ({ zone, gap, reason, rule, open }: DrsView): string =>
  [
    zone ? `strefa: ${zone}` : 'poza strefą',
    gap === null ? 'bez pomiaru' : `pomiar ${gap.toFixed(3).replace('.', ',')} s`,
    reason && `${reason}${rule ? ` (${rule})` : ''}`,
    `skrzydło ${open ? 'otwarte' : 'zamknięte'}`,
  ]
    .filter(Boolean)
    .join(', ');

/** Ostatni wybór toru w walce: co, kiedy, wobec kogo, z jakim odstępem i dlaczego nie drugi wariant. */
const choiceText = ({ choice, people }: Snapshot): string => {
  if (!choice) return 'jeszcze żaden';
  const { lane, rivalId, gap, other, why, time } = choice;
  const second = other === null ? why : `odrzucony: ${LANE_NAME[other]} (${why})`;
  const gapText = `${gap.toFixed(1).replace('.', ',')} m`;
  return `${LANE_NAME[lane]} wobec ${people[rivalId]?.code ?? rivalId}, ${gapText}, ${time.toFixed(0)} s wyścigu; ${second}`;
};

/** Co kierowca porównał przed ostatnią decyzją: spodziewana przewaga i szansa, że przed następnym hamowaniem będzie z przodu. */
const thoughtText = ({ thought }: Snapshot): string => {
  if (!thought) return 'jeszcze żadne';
  const { corner, options, choice, why, time } = thought;
  const list = options.map((o) => `${o.name} ${Math.round(o.chance * 100)}%${o.out ? ` (${o.out})` : ''}`).join(', ');
  return `${corner}, ${time.toFixed(0)} s: ${list}. Wybór: ${choice}, ${why}`;
};

export function Diagnostics({ game, s }: { game: Game; s: Snapshot }) {
  const { box, style, handle } = useDrag('pitwall-okno-f2');
  const [copied, setCopied] = useState<'' | 'ok' | 'manual'>('');
  const me = s.rows.find((r) => r.id === s.me)!;
  const copy = async (): Promise<void> => setCopied((await copyText(game.diagnosticsText())) ? 'ok' : 'manual');
  const rows: Array<[string, string]> = [
    ['FPS', s.fps.toFixed(0)],
    ['Klatka', `${s.frameMs.toFixed(1)} ms (najdłuższa ${s.worstFrameMs.toFixed(0)})`],
    ['Krok symulacji', String(s.step)],
    ['Prędkość', `${(me.speed * 3.6).toFixed(1)} km/h`],
    ['Dystans', `${me.distance.toFixed(1)} m`],
    ['Okrążenie', String(me.lap)],
    ['Tempo', TEMPO_NAME[me.tempo] + (me.held ? ', blisko rywala' : '')],
    ['Walka', MODE_NAME[me.mode] + (me.rivalId ? ` (${s.people[me.rivalId]!.code})` : '')],
    ['Tor jazdy', `${LANE_NAME[me.lane]}, ${me.lateral.toFixed(1)} m od osi`],
    ['Wybór toru', choiceText(s)],
    ['Porównanie', thoughtText(s)],
    ['DRS', drsText(s.drs)],
    ['Limity toru', `${me.limits}, kary ${me.penalty} s, kontakty ${me.contacts}`],
    ['Przepisy', rulesetName],
    ...(s.net
      ? ([
          ['Wyścig w pokoju', s.net.race === null ? 'jeszcze nie ruszył' : `nr ${s.net.race}`],
          ['Mój bolid', `#${s.people[s.me]!.number}`],
          ['Za serwerem', `${(s.net.behind * 1000).toFixed(0)} ms, łącze ${s.net.ping ?? '?'} ms`],
          ['Przywrócenia stanu', String(s.net.restores)],
        ] as Array<[string, string]>)
      : []),
  ];
  return (
    <section id="diag" aria-label="Diagnostyka" ref={box} style={style}>
      <header {...handle} title="Przeciągnij, żeby przesunąć. Dwuklik przywraca miejsce">
        <b>Diagnostyka</b>
        <button onClick={() => game.toggleDiagnostics()} aria-label="Zamknij diagnostykę">
          <Icon name="close" />
        </button>
      </header>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {!s.net && (
        <div className="rates" role="group" aria-label="Przyspieszenie czasu do testów">
          <span>Czas (test)</span>
          {RATES.map((r) => (
            <button key={r} aria-pressed={s.rate === r} onClick={() => game.setRate(r)}>
              ×{r}
            </button>
          ))}
        </div>
      )}
      {!s.net && (
        <div className="rates" role="group" aria-label="DRS w wyścigu, decyzja dyrekcji">
          <span>DRS (test)</span>
          {[true, false].map((on) => (
            <button key={String(on)} aria-pressed={s.drsEnabled === on} onClick={() => game.setDrsEnabled(on)}>
              {on ? 'włączony' : 'wyłączony'}
            </button>
          ))}
        </div>
      )}
      <button className="copy" onClick={() => void copy()}>
        {copied === 'ok' ? 'Skopiowano' : 'Kopiuj diagnostykę'}
      </button>
      <button className="copy" onClick={() => game.reportBug()}>
        Zgłoś błąd (F8)
      </button>
      {copied === 'manual' && (
        <textarea readOnly rows={4} value={game.diagnosticsText()} onFocus={(e) => e.target.select()} />
      )}
    </section>
  );
}
