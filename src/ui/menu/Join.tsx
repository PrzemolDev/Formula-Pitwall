import { useId, useState } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { isKnown, readInvitation } from '../../app/invitation.ts';

/** Pole na zaproszenie. Sam kod wystarcza, gdy gra zna już adres gospodarza: z tej strony albo z ostatniego pokoju. */
export function JoinForm({ game, s, short }: { game: Game; s: Snapshot; short?: boolean }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const id = useId();
  const join = (): void => {
    const known = location.protocol === 'file:' ? (s.lastRoom?.address ?? null) : location.host;
    const found = readInvitation(text, known);
    if (typeof found === 'string') setProblem(found);
    else game.connect(found, !isKnown(found));
  };
  return (
    <form
      className={short ? 'code' : 'code long'}
      onSubmit={(e) => {
        e.preventDefault();
        join();
      }}
    >
      <label htmlFor={id}>{short ? 'Masz kod?' : 'Link od gospodarza albo adres i kod'}</label>
      <input
        id={id}
        className="invitation"
        value={text}
        placeholder={short ? 'link lub kod' : 'np. http://192.0.2.1:5317/?pokoj=…'}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-describedby={problem ? `${id}p` : undefined}
        aria-invalid={!!problem}
        onChange={(e) => {
          setText(e.target.value);
          setProblem('');
        }}
      />
      <button className="pri">Dołącz</button>
      {problem && (
        <p id={`${id}p`} className="bad" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
