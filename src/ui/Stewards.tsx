import type { Game, Snapshot } from '../app/game.ts';
import { keyName } from '../app/keys.ts';
import { FIA, GAME } from '../rules/fia2025.ts';
import { ARTICLES, type RuleId } from '../rules/types.ts';
import { press } from './press.ts';

/** Numer karty przepisu z artykułem, jeśli gra go zna. */
export const ruleText = (rule: string): string => {
  const article = ARTICLES[rule as RuleId];
  return article ? `${rule}, ${article}` : rule;
};

/** Neutralizacja całego toru, a bez niej żółta flaga na odcinku gracza albo na następnym. Zawsze jeden pasek. */
export function FlagBanner({ s }: { s: Snapshot }) {
  if (s.phase !== 'racing') return null;
  if (s.control && (s.control.kind !== 'green' || !s.yellowHere))
    return (
      <p id="control" className={s.control.kind} role="status">
        <b>{s.control.title}</b> <span className="note">{s.control.note}</span>
        <span className="brief" aria-hidden="true">
          {s.control.brief}
        </span>
      </p>
    );
  if (!s.yellowHere) return null;
  return (
    <p id="yellow" role="status">
      <b>Żółta flaga</b> <span>{s.yellowHere.corner}, zakaz wyprzedzania</span>
    </p>
  );
}

/** Sprawa u sędziów: pozycja do oddania z ostrzeżeniem o karze albo decyzja z powodem i przepisem. */
export function StewardPanel({ game, s }: { game: Game; s: Snapshot }) {
  const { giveBack, card } = s;
  if (giveBack) {
    const rival = s.people[giveBack.rivalId]!.name;
    const why = giveBack.why === 'cut' ? 'zdobyta poza torem' : 'zdobyta pod żółtą flagą';
    const later = Math.ceil(giveBack.left);
    return (
      <section id="case" className="bad" role="status">
        <p>
          <b>{giveBack.keep ? `Zatrzymujesz pozycję przed ${rival}` : `Oddajesz pozycję: ${rival}`}</b>
          <small>
            {giveBack.keep
              ? `Duże ryzyko kary: +${FIA.bigPenalty} s. Decyzja za ${later} s`
              : `${why}, zostało ${later} s${giveBack.others ? `, potem jeszcze ${giveBack.others}` : ''}`}
          </small>
        </p>
        <button
          id="c-keep"
          className={s.net?.pending === 'keep' ? 'sent' : ''}
          aria-pressed={giveBack.keep}
          {...press(() => game.toggleKeep())}
        >
          <b>
            {giveBack.keep ? 'Jednak oddaj' : 'Nie oddawaj'} <kbd>{keyName(s.keys.keep)}</kbd>
          </b>
          {!giveBack.keep && <small>duże ryzyko kary</small>}
        </button>
      </section>
    );
  }
  if (!card) return null;
  return (
    <section id="case" className={card.tone} role="status">
      <p>
        <b>{card.title}</b>
        <small>
          {card.reason}
          {card.rule && <span className="rule"> ({ruleText(card.rule)})</span>}
          {card.kind === 'noted' && `, decyzja w ciągu ${GAME.decidedAfter} s`}
        </small>
      </p>
    </section>
  );
}
