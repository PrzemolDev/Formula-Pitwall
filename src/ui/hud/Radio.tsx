/** Radio pod mapą: kto mówi, fala jego głosu, krótki tekst i historia. Tekst działa także przy wyciszonym dźwięku. */
import { useEffect, useRef, useState } from 'react';
import type { Game } from '../../app/game.ts';
import type { RadioNote } from '../../audio/radio.ts';
import { Icon } from './icons.tsx';
import { quiet } from './quiet.ts';

const WHO = { engineer: 'INŻYNIER', driver: 'KIEROWCA' } as const;
const BARS = 34;
/** Najniższa kreska i odstęp między pomiarami głośności (ms). */
const FLOOR = 0.09;
const EVERY = 70;

/**
 * Fala z prawdziwej głośności nagrania. Pomiar i kreski omijają Reacta, a gdy głosu nie słychać, fala leży płasko:
 * nie udaje mowy, której nie ma.
 */
function Voice({ game, still }: { game: Game; still: boolean }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const bars = [...box.current!.children] as HTMLElement[];
    if (still) return;
    const levels = bars.map(() => 0);
    const timer = setInterval(() => {
      levels.shift();
      levels.push(game.sound.voiceLevel ?? 0);
      bars.forEach((b, i) => (b.style.transform = `scaleY(${Math.max(FLOOR, levels[i]!).toFixed(2)})`));
    }, EVERY);
    return () => clearInterval(timer);
  }, [game, still]);
  return (
    <i className="voice" ref={box} aria-hidden="true">
      {Array.from({ length: BARS }, (_, i) => (
        <u key={i} />
      ))}
    </i>
  );
}

export interface RadioModel {
  /** Wiadomość na ekranie albo null, gdy radio milczy lub gracz wyłączył napisy. */
  readonly note: RadioNote | null;
  readonly log: readonly RadioNote[];
  readonly again: boolean;
  readonly plan: boolean;
}
const FATE = { now: ' · teraz', heard: '', cut: ' · przerwana', missed: ' · nieaktualna' } as const;

export const RadioPanel = quiet(function RadioPanel(p: {
  game: Game;
  m: RadioModel;
  calm: boolean;
  paused: boolean;
  plan: () => void;
}) {
  const { note, log, again } = p.m;
  const [open, setOpen] = useState(false);
  const history = (
    <button onClick={() => setOpen(!open)} aria-expanded={open} title="Historia radia" aria-label="Historia radia">
      <Icon n="list" s={18} />
    </button>
  );
  return (
    <>
      {note ? (
        <section id="radio" key={note.id} className={note.urgent ? 'urgent' : ''} role="status">
          <header>
            <span className="who">
              <Icon n="radio" s={19} />
            </span>
            <b>{WHO[note.who]}</b>
            <Voice game={p.game} still={p.calm} />
            {history}
          </header>
          <p>{note.text}</p>
          {note.plan && p.m.plan && (
            <button className="act" onClick={p.plan}>
              <Icon n="tyre" s={16} />
              Strategia
            </button>
          )}
          <i
            className="left"
            style={{ animationDuration: `${note.seconds}s`, animationPlayState: p.paused ? 'paused' : 'running' }}
          />
        </section>
      ) : (
        log.length > 0 && (
          <section id="radio-idle" aria-label="Radio">
            {again && (
              <button onClick={() => p.game.repeatRadio()} title={log[0]!.text}>
                <Icon n="again" s={17} />
                Powtórz ostatnią
              </button>
            )}
            <button onClick={() => setOpen(!open)} aria-expanded={open}>
              <Icon n="list" s={17} />
              Historia
            </button>
          </section>
        )
      )}
      {open && (
        <section id="hist" aria-label="Historia radia">
          <header>
            <b>Historia radia</b>
            <button onClick={() => setOpen(false)} aria-label="Zamknij">
              <Icon n="close" s={18} />
            </button>
          </header>
          <ol>
            {log.slice(0, 6).map((x) => (
              <li key={x.id} className={x.state}>
                <small>
                  okr. {x.lap}
                  {FATE[x.state]}
                </small>
                {x.text}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
});
