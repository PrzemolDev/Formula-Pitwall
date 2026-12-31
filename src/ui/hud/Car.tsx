/** Lewy dolny róg: prędkość, opony z zasięgiem, uszkodzenia i rozwijana telemetria własnego bolidu. */
import { useState, type CSSProperties } from 'react';
import type { Snapshot } from '../../app/game.ts';
import { DASH } from '../format.ts';
import { compoundName } from '../../sim/pit/names.ts';
import { Icon, TyreIcon } from './icons.tsx';
import { carOf, pl, telemetryOf, type CarModel, type TelemetryModel } from './model.ts';
import { quiet } from './quiet.ts';

/** open: null, dopóki gracz sam nie otworzył albo nie zamknął telemetrii; wtedy decyduje tryb HUD-u. */
export function Car({ s }: { s: Snapshot }) {
  const { advanced } = s.prefs;
  const [open, setOpen] = useState<{ readonly mode: boolean; readonly on: boolean } | null>(null);
  const shown = open?.mode === advanced ? open.on : advanced;
  return (
    <section id="board" data-edge="left" aria-label="Twój bolid">
      {shown && <Telemetry m={telemetryOf(s)} />}
      <Main m={carOf(s)} shown={shown} toggle={() => setOpen({ mode: advanced, on: !shown })} />
    </section>
  );
}

const Main = quiet(function Main({ m, shown, toggle }: { m: CarModel; shown: boolean; toggle: () => void }) {
  return (
    <>
      <div className="main">
        <p className="speed">
          <b>{m.speed}</b> <small>km/h</small>
        </p>
        <p id="tyres" className={`tyres ${m.tone}`}>
          <TyreIcon t={m.tyre} big />
          <span>
            <b>
              {compoundName(m.tyre)} {m.percent}%
            </b>
            <em>{m.state}</em>
          </span>
        </p>
        <button
          className="mbtn"
          aria-expanded={shown}
          onClick={toggle}
          title="Obroty, gaz, hamulec i czasy okrążeń"
          aria-label="Telemetria"
        >
          <Icon n={shown ? 'down' : 'up'} s={18} />
        </button>
      </div>
      {!m.over && m.toGo > 0 && <Range m={m} />}
      {m.damage && (
        <p id="damage" className={`dmg ${m.damage.grade}`} title={`${m.damage.name}, ${m.damage.side}`}>
          <Outline grades={m.damage.grades} />
          <span>
            {m.damage.name}
            {m.damage.side && <small>{m.damage.side}</small>}
          </span>
          <strong>{m.cost}</strong>
        </p>
      )}
    </>
  );
});

/** Najdłuższy zasięg, który da się jeszcze czytelnie podzielić na okrążenia. */
const SEGMENTS = 16;
function Range({ m: { laps, toGo, enough } }: { m: CarModel }) {
  const n = Math.max(1, Math.ceil(toGo));
  return (
    <div className="range">
      {enough ? (
        <p className="ok">
          <Icon n="check" s={18} />
          <b>Opony wystarczą do mety</b>
        </p>
      ) : (
        <p>
          <b>Opony na ok. {pl(laps)} okr.</b>
          <span>do mety {pl(toGo)}</span>
        </p>
      )}
      <i className={enough ? 'bar ok' : 'bar'} aria-hidden="true">
        {n > SEGMENTS ? (
          <u style={{ '--f': Math.min(1, laps / toGo) } as CSSProperties} />
        ) : (
          Array.from({ length: n }, (_, k) => (
            <u key={k} style={{ '--f': Math.max(0, Math.min(1, laps - k)) } as CSSProperties} />
          ))
        )}
        <Icon n="flag" s={14} />
      </i>
    </div>
  );
}

const SHAPE = {
  wing: ['M2 3h7v3H2z', 'M11 3h7v3h-7z'],
  arm: ['M3 9h4v5H3z', 'M13 9h4v5h-4z'],
  floor: ['M5 16h4v9H5z', 'M11 16h4v9h-4z'],
  rear: ['M3 28h6v3H3z', 'M11 28h6v3h-6z'],
} as const;
/** Sylwetka auta z góry, przód u góry: uszkodzone części mają kolor. */
const Outline = ({ grades }: { grades: NonNullable<CarModel['damage']>['grades'] }) => (
  <svg viewBox="0 0 20 34" aria-hidden="true">
    <path className="body" d="M8.500 2h3v30h-3z" />
    {(Object.keys(SHAPE) as Array<keyof typeof SHAPE>).flatMap((part) =>
      SHAPE[part].map((d, k) => <path key={d} className={grades[part][k as 0 | 1]} d={d} />),
    )}
  </svg>
);

const [LOW, HIGH] = [3000, 12400];
function Arc({ rpm, gear }: { rpm: number; gear: number }) {
  const spot = (f: number): string => {
    const a = Math.PI * (0.8 + 1.4 * f);
    return `${(40 + 33 * Math.cos(a)).toFixed(1)} ${(40 + 33 * Math.sin(a)).toFixed(1)}`;
  };
  const v = Math.max(0.01, Math.min(1, (rpm - LOW) / (HIGH - LOW)));
  return (
    <svg className="arc" viewBox="0 0 80 70" aria-hidden="true">
      <path d={`M${spot(0)}A33 33 0 1 1 ${spot(1)}`} className="bg" />
      <path d={`M${spot(0)}A33 33 0 ${1.4 * v > 1 ? 1 : 0} 1 ${spot(v)}`} />
      <text x="40" y="41">
        {gear}
      </text>
      <text x="40" y="60" className="s">
        bieg
      </text>
    </svg>
  );
}
/** Prędkość i hamowanie to dane z wyścigu. Bieg, obroty i gaz są z nich odtworzone, tak samo jak dźwięk silnika. */
const Telemetry = quiet(function Telemetry({ m }: { m: TelemetryModel }) {
  return (
    <div className="tele">
      <div className="ped" title="Bieg, obroty i gaz są odtworzone z prędkości, tak samo jak dźwięk silnika">
        <Arc rpm={m.rpm} gear={m.gear} />
        <dl>
          <dt>Gaz</dt>
          <dd className="gas">
            <i style={{ width: `${m.throttle * 100}%` }} />
          </dd>
          <dt>Hamulec</dt>
          <dd className="brk">
            <i style={{ width: `${m.brake * 100}%` }} />
          </dd>
          <dt>Obroty</dt>
          <dd className="num">{pl(m.rpm / 1000)} tys.</dd>
        </dl>
      </div>
      <dl className="facts">
        <dt>Wiek opon</dt>
        <dd>{m.tyreAge ? `${m.tyreAge} okr.` : 'nowe'}</dd>
        <dt>DRS</dt>
        <dd>
          {m.drs}
          {m.drsGap && <small title="Odstęp na linii pomiaru"> · {m.drsGap} s</small>}
        </dd>
        <dt>To okrążenie</dt>
        <dd>{m.now ?? DASH}</dd>
        <dt>Ostatnie</dt>
        <dd>{m.last ?? DASH}</dd>
        <dt>Najlepsze</dt>
        <dd>{m.best ?? DASH}</dd>
      </dl>
    </div>
  );
});
