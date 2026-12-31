/**
 * Minimapa z sektorami, DRS, metą, aleją i autami oraz rząd przycisków widoku. Kształt, strefy i aleja pochodzą z danych
 * toru, więc nowy tor nie wymaga tu żadnej zmiany.
 */
import { memo, useEffect, useMemo, useState } from 'react';
import type { CarRow, Game, Snapshot } from '../../app/game.ts';
import { keyName } from '../../app/keys.ts';
import { GAME } from '../../rules/fia2025.ts';
import { compoundName } from '../../sim/pit/names.ts';
import { SAFETY_CAR_ID } from '../../sim/seen.ts';
import { mod, type Track } from '../../sim/track.ts';
import { DASH } from '../format.ts';
import {
  flagsOf,
  laneAngle,
  lanePath,
  lanePoint,
  MapFrame,
  outline,
  placeLabels,
  sectorAt,
  type LaneShape,
  type Point,
  type ZoneShape,
} from '../map/geometry.ts';
import { hintOf } from '../map/hint.ts';
import { LAYERS, readLayers, withLayer, type Layers } from '../map/layers.ts';
import { CameraBar } from '../broadcast/CameraBar.tsx';
import { DrsPicker, FilmPicker } from '../RaceOptions.tsx';
import { QualityPicker } from '../Settings.tsx';
import { Volume } from '../Sound.tsx';
import { inkOn, Icon } from './icons.tsx';
import { nowText } from '../weather.ts';
import { same } from './quiet.ts';

const SECTORS = [0, 1, 2] as const;
const move = ([x, y]: Point, angle = 0): string =>
  `translate(${x.toFixed(1)} ${y.toFixed(1)})${angle ? ` rotate(${angle.toFixed(1)})` : ''}`;

/** Wymiary w pikselach, wspólne dla każdego toru. */
const SMALL = {
  road: 5.2,
  dot: 4.4,
  me: 1,
  halo: 11.5,
  margin: 21,
  lane: 8,
  drs: 6,
  sign: [17, 22] as readonly number[],
};
const LARGE = {
  road: 7.5,
  dot: 6,
  me: 1.25,
  halo: 15,
  margin: 34,
  lane: 13,
  drs: 8.5,
  sign: [21, 27] as readonly number[],
};

/** Szuka miejsca na napis obok odcinka toru: jak najdalej od nitki, brzegu i napisów, które już stoją. */
function place(f: MapFrame, from: number, to: number, away: readonly number[], used: Point[], half: number): Point {
  const { length } = f.track;
  let best = f.at(from, away[0]!);
  let most = -1;
  for (const part of [0.5, 0.35, 0.65, 0.2, 0.8])
    for (const off of away.flatMap((o) => [o, -o])) {
      const [x, y] = f.at(from + (to - from) * part, off);
      if (x < half + 2 || y < 11 || x > f.width - half - 2 || y > f.height - 11) continue;
      let room = Infinity;
      for (let s = 0; s < length; s += 30) {
        const [a, b] = f.at(s);
        room = Math.min(room, Math.hypot((a - x) * (12 / half), b - y));
      }
      for (const [a, b] of used) room = Math.min(room, Math.hypot(a - x, (b - y) * 1.6) - half * 1.1);
      if (room > most + 0.8) {
        most = room;
        best = [x, y];
      }
    }
  used.push(best);
  return best;
}

interface Shape {
  readonly track: Track;
  readonly zones: readonly ZoneShape[];
  readonly lane: LaneShape | null;
  readonly big: boolean;
  readonly w: number;
  readonly h: number;
}
function drawing({ track, zones, lane, big, w, h }: Shape) {
  const px = big ? LARGE : SMALL;
  const frame = new MapFrame(track, w, h, px.margin);
  const L = track.length;
  const ends = [0, ...track.sectorEnds, L];
  const used: Point[] = [];
  // linia DRS biegnie po drugiej stronie nitki niż aleja
  const side = -(lane?.side ?? 1) * px.drs;
  return {
    ...{ frame, px },
    road: `${frame.path(0, L)}Z`,
    sectors: SECTORS.map((k) => frame.path(ends[k]!, ends[k + 1]!)),
    plates: SECTORS.map((k) => place(frame, ends[k]!, ends[k + 1]!, px.sign, used, 12)),
    ticks: track.sectorEnds.map((s) => ({ at: frame.at(s), angle: frame.angle(s) })),
    line: { at: frame.at(0), angle: frame.angle(0) },
    lane: lane && lanePath(frame, lane, px.lane),
    zones: zones.map((z) => ({
      d: frame.path(z.activation, z.end, side),
      mark: frame.at(z.detection, side),
      sign: place(frame, z.activation, z.activation + mod(z.end - z.activation, L), [...px.sign, 30], used, 17),
    })),
  };
}
type Drawing = ReturnType<typeof drawing>;

interface Still {
  readonly map: Drawing;
  readonly big: boolean;
  readonly layers: Layers;
  readonly neutral: boolean;
  /** Odcinki z żółtą flagą, sektory z ostrzeżeniem i zamknięte strefy. */
  readonly flags: ReadonlyArray<{ readonly from: number; readonly to: number }>;
  readonly warned: readonly number[];
  readonly shut: readonly boolean[];
  readonly open: boolean;
}
/** Wszystko poza autami: rysuje się od nowa tylko po zmianie flagi, stref, warstw albo rozmiaru. */
const Ground = memo(function Ground({ map, big, layers, neutral, flags, warned, shut, open }: Still) {
  const { px, frame } = map;
  return (
    <>
      {layers.pit && map.lane && <path d={map.lane} className="lane" />}
      <path d={map.road} className={neutral ? 'edge neutral' : 'edge'} strokeWidth={px.road + (neutral ? 6 : 4)} />
      {layers.sectors ? (
        map.sectors.map((d, k) => <path key={k} d={d} className={`sec s${k + 1}`} strokeWidth={px.road} />)
      ) : (
        <path d={map.road} className="sec" strokeWidth={px.road} />
      )}
      {flags.map(({ from, to }) => (
        <g key={from} className="flag">
          <path d={frame.path(from, to)} strokeWidth={px.road + 5} />
          <path className="dash" d={frame.path(from, to)} strokeWidth={px.road + 5} />
        </g>
      ))}
      {layers.drs &&
        map.zones.map((z, k) => (
          <g key={k} className={`zone${shut[k] ? ' shut' : open ? ' live' : ''}`}>
            <path d={z.d} />
            {big && <path className="mark" d="M0-4.500L4.500 0 0 4.500-4.500 0Z" transform={move(z.mark)} />}
          </g>
        ))}
      {layers.sectors &&
        map.ticks.map(({ at, angle }, k) => (
          <path key={k} className="tick" d={`M0-${px.road + 2}V${px.road + 2}`} transform={move(at, angle)} />
        ))}
      <g className="line" transform={move(map.line.at, map.line.angle)}>
        <rect x="-3.500" y="-7.500" width="7" height="15" />
        <path d="M-3.500-7.500H0V-3.700H-3.500zM0-3.700H3.500V0H0zM-3.500 0H0V3.700H-3.500zM0 3.700H3.500V7.500H0z" />
      </g>
      {(layers.sectors ? SECTORS : warned).map((k) => (
        <g key={k} className={`plate s${k + 1}${warned.includes(k) ? ' warn' : ''}`} transform={move(map.plates[k]!)}>
          <rect x="-11.500" y="-8.500" width="23" height="17" rx="3" />
          <text y="1">S{k + 1}</text>
        </g>
      ))}
      {layers.drs &&
        map.zones.map((z, k) => (
          <g key={k} className={`dl${shut[k] ? ' shut' : open ? ' live' : ''}`} transform={move(z.sign)}>
            <rect x="-16" y="-8" width="32" height="16" rx="3" />
            <text y="1">DRS</text>
          </g>
        ))}
    </>
  );
}, same);

interface MapProps {
  readonly game: Game;
  readonly s: Snapshot;
  readonly compact: boolean;
}

function useShape({ game, s, compact }: MapProps, big: boolean): Drawing {
  const { track } = game;
  const { zones, lane } = s.map;
  return useMemo(() => {
    const [, , bw, bh] = outline(track, 6).box.split(' ').map(Number) as [number, number, number, number];
    const w = big ? (compact ? 440 : 500) : compact ? 270 : 310;
    const wanted = (w - 2 * SMALL.margin) * (bh / bw) + 2 * SMALL.margin;
    const [least, most] = big ? (compact ? [230, 230] : [300, 300]) : compact ? [128, 156] : [156, 186];
    return drawing({ track, zones, lane, big, w, h: Math.round(Math.max(least!, Math.min(most!, wanted))) });
  }, [track, zones, lane, big, compact]);
}

export function Mini(p: MapProps) {
  const { game, s } = p;
  const [big, setBig] = useState(false);
  const [layers, setLayers] = useState(readLayers);
  useEffect(() => {
    if (!big) return;
    const close = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // to samo naciśnięcie nie może jeszcze otworzyć pauzy
      e.stopImmediatePropagation();
      setBig(false);
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [big]);

  const map = useShape(p, big);
  const { track } = game;
  const { zones, sectors, back, lane } = s.map;
  const L = track.length;
  const me = s.rows.find((r) => r.id === s.me)!;
  const flags = flagsOf(track, s.yellow, GAME.flagWarning);
  const neutral = s.control && s.control.kind !== 'green' ? s.control.kind : null;
  // pola startowe leżą przed linią, ale pierwszy sektor liczy się od zgaśnięcia świateł
  const now = me.lap === 0 ? 0 : sectorAt(track, me.distance);
  const hint = hintOf({
    ...{ neutral, length: L, distance: me.distance, lap: me.lap, finished: me.finishTime !== null, burst: me.burst },
    ...{ out: me.out !== null, inPit: me.inPit, flags, zones, drs: s.drs },
  });
  const shut = zones.map(
    (z) =>
      !!neutral ||
      s.yellow.some(
        ([a, b]) => mod(a - z.activation, L) < mod(z.end - z.activation, L) || mod(z.activation - a, L) < b - a,
      ),
  );
  const weather = [
    s.weather ? nowText(s.weather) : s.mood.weather === 'rain' && 'ulewa',
    s.mood.timeOfDay === 'night' && 'noc',
  ].filter(Boolean);
  const warning = hint.tone === 'warning';
  const order = s.pit?.order;
  return (
    <section id="mini" className={big ? 'large' : ''} aria-label="Minimapa wyścigu">
      <button
        className="face"
        aria-expanded={big}
        title={big ? 'Zmniejsz mapę (Esc)' : 'Powiększ mapę'}
        onClick={() => setBig(!big)}
      >
        <span className="top">
          <b>{s.track.name}</b>
          <small className={warning ? 'warning' : ''}>{warning ? hint.text : weather.join(', ')}</small>
          <Icon n={big ? 'close' : 'plus'} s={16} />
        </span>
        <svg
          className="tmap"
          width={map.frame.width}
          height={map.frame.height}
          viewBox={`0 0 ${map.frame.width} ${map.frame.height}`}
          role="img"
          aria-label={`Mapa toru ${track.name}`}
        >
          <Ground
            {...{ map, big, layers, shut, neutral: neutral !== null, open: s.drs.open }}
            flags={flags.map(({ from, to }) => ({ from, to }))}
            warned={[...new Set(flags.map((f) => f.sector))]}
          />
          <Cars
            {...{ s, map, lane, layers, big, me }}
            back={layers.pit && (big || !!order || !!me.inPit) ? back : null}
          />
        </svg>
        {(big || s.prefs.advanced) && !warning && (
          <span className={`tip ${hint.tone}`}>
            S{now + 1} · {hint.text}
          </span>
        )}
      </button>
      {big && (
        <div className="more">
          <dl>
            {SECTORS.map((k) => {
              const { last, delta } = sectors[k];
              return (
                <div key={k} className={`s${k + 1}`}>
                  <dt>S{k + 1}</dt>
                  <dd>{last === null ? DASH : last.toFixed(3).replace('.', ',')}</dd>
                  <dd className={delta === null ? 'none' : delta < 0 ? 'better' : 'worse'}>
                    {delta === null ? DASH : `${delta < 0 ? '−' : '+'}${Math.abs(delta).toFixed(3).replace('.', ',')}`}
                  </dd>
                </div>
              );
            })}
          </dl>
          <small className="about">Ostatni czas i różnica do Twojego najlepszego</small>
          <p className="legend">
            <span>
              <i className="l me" />
              Ty
            </span>
            <span>
              <i className="l watch" />
              oglądany
            </span>
            {layers.drs && zones.length > 0 && (
              <>
                <span>
                  <i className="l drs" />
                  strefa DRS
                </span>
                <span>
                  <i className="l det" />
                  pomiar DRS
                </span>
              </>
            )}
            {layers.pit && lane && (
              <span>
                <i className="l pits" />
                boksy
              </span>
            )}
            <span>
              <i className="l fin" />
              meta
            </span>
            {layers.pit && back !== null && s.pit?.forecast && (
              <span>
                <i className="l back" />
                {me.inPit
                  ? 'powrót na tor'
                  : order
                    ? `powrót po postoju, okr. ${order.lap}, ${compoundName(order.compound).toLowerCase()}`
                    : 'tu wrócisz, jeśli teraz zjedziesz'}
              </span>
            )}
          </p>
          <div className="layers" role="group" aria-label="Warstwy mapy">
            {LAYERS.filter(([id]) => (id !== 'drs' || zones.length > 0) && (id !== 'pit' || lane)).map(([id, name]) => (
              <button key={id} aria-pressed={layers[id]} onClick={() => setLayers(withLayer(layers, id))}>
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

interface CarsProps {
  readonly s: Snapshot;
  readonly map: Drawing;
  readonly lane: LaneShape | null;
  readonly layers: Layers;
  readonly big: boolean;
  readonly me: CarRow;
  readonly back: number | null;
}
function Cars({ s, map, lane, layers, big, me, back }: CarsProps) {
  const { frame, px } = map;
  const L = frame.track.length;
  const { inLane, safetyCar } = s.map;
  const spot = (r: CarRow): { at: Point; angle: number } => {
    const u = inLane[r.id];
    return lane && u !== undefined
      ? { at: lanePoint(frame, lane, u, px.lane), angle: laneAngle(frame, lane, u, px.lane) }
      : { at: frame.at(r.distance), angle: frame.angle(r.distance) };
  };
  const mine = spot(me);
  const rivals = s.rows
    .filter((r) => r !== me && !r.out?.cleared)
    .reverse()
    .map((r) => ({ r, at: spot(r).at }));
  const near = (r: CarRow): number => Math.abs(mod(r.distance - me.distance + L / 2, L) - L / 2);
  const labels =
    big && layers.numbers
      ? placeLabels(
          frame,
          [...rivals]
            .sort((a, b) => near(a.r) - near(b.r))
            .slice(0, 5)
            .map(({ r, at }) => {
              const [dx, dy] = frame.heading(r.distance);
              return { id: r.id, text: s.people[r.id]!.code, at, normal: [-dy, dx] };
            }),
          [mine.at, ...rivals.map(({ at }) => at), ...map.plates, ...map.zones.map((z) => z.sign)],
          [32, 15],
        )
      : [];
  const safety =
    safetyCar &&
    (lane && safetyCar.u !== null ? lanePoint(frame, lane, safetyCar.u, px.lane) : frame.at(safetyCar.distance));
  return (
    <>
      {back !== null && <circle className="back" r={px.dot + 2} transform={move(frame.at(back))} />}
      {rivals.map(({ r, at }) => {
        const { c1 } = s.people[r.id]!.look;
        return (
          <g key={r.id} className="rival" data-car={r.id} transform={move(at)}>
            <circle r={px.dot} fill={c1} className={inkOn(c1) === '#ffffff' ? 'dot light' : 'dot'} />
            {s.follow === r.id && <circle r={px.dot + 4} className="watch" />}
          </g>
        );
      })}
      {safety && (
        <g className="safety" transform={move(safety)}>
          <rect x="-11" y="-8" width="22" height="16" rx="3" />
          <text y="1">SC</text>
          {s.follow === SAFETY_CAR_ID && <circle r="17" className="watch" />}
        </g>
      )}
      {labels.map(({ id, text, x, y }) => (
        <text key={id} className="number" x={x} y={y}>
          {text}
        </text>
      ))}
      {!me.out?.cleared && (
        <>
          <circle r={px.halo} className="halo" transform={move(mine.at)} />
          <path
            className="me"
            data-car={me.id}
            d="M10 0L-7-7-4 0-7 7Z"
            transform={`${move(mine.at, mine.angle)} scale(${px.me})`}
          />
        </>
      )}
    </>
  );
}

/** Widok, przybliżenie, ukrywanie paneli, dźwięk, szybkie ustawienia i pauza, a pod nimi kamery i przełącznik trybu HUD-u. */
export function Tools({ game, s }: { game: Game; s: Snapshot }) {
  const [menu, setMenu] = useState(false);
  const { on } = s.sound;
  const { advanced } = s.prefs;
  const own = s.shot === 'own';
  const mute = `${on ? 'Wycisz' : 'Włącz dźwięk'} (${keyName(s.keys.sound)})`;
  return (
    <>
      <div id="cams">
        <button
          className="shot"
          onClick={() => game.toggleShot()}
          title={`${own ? 'Cały tor' : 'Bolid'} (${keyName(s.keys.shot)})`}
          aria-label={own ? 'Cały tor' : 'Bolid'}
        >
          <Icon n={own ? 'map' : 'car'} s={18} />
          <span>{own ? 'Cały tor' : 'Bolid'}</span>
        </button>
        <button onClick={() => game.zoom(0.8)} title="Przybliż (+)" aria-label="Przybliż">
          <Icon n="plus" s={18} />
        </button>
        <button onClick={() => game.zoom(1.25)} title="Oddal (-)" aria-label="Oddal">
          <Icon n="minus" s={18} />
        </button>
        <button
          onClick={() => game.toggleHud()}
          title={`Ukryj panele (F1 lub ${keyName(s.keys.hud)})`}
          aria-label="Ukryj panele"
        >
          <Icon n="eye" s={18} />
        </button>
        <button onClick={() => game.setSound({ on: !on })} title={mute} aria-label={mute}>
          <Icon n={on ? 'sound' : 'muted'} s={18} />
        </button>
        <button
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
          title="Szybkie ustawienia"
          aria-label="Szybkie ustawienia"
        >
          <Icon n="gear" s={18} />
        </button>
        <button id="c-pause" onClick={() => game.open('pauza')} title="Pauza i menu (Esc)" aria-label="Pauza i menu">
          <Icon n="pause" s={18} />
        </button>
      </div>
      <CameraBar game={game} s={s} />
      <div
        id="detail"
        role="radiogroup"
        aria-label={`Poziom szczegółów HUD-u, klawisz ${keyName(s.keys.detail)}`}
        title={`Przełącz klawiszem ${keyName(s.keys.detail)}`}
      >
        {[false, true].map((a) => (
          <button key={+a} role="radio" aria-checked={advanced === a} onClick={() => game.setPrefs({ advanced: a })}>
            {a ? 'Zaawansowany' : 'Uproszczony'}
          </button>
        ))}
        <i style={{ transform: `translateX(${advanced ? 100 : 0}%)` }} />
      </div>
      {menu && (
        <div id="menu">
          <Volume game={game} s={s} />
          <QualityPicker game={game} s={s} />
          <DrsPicker game={game} s={s} />
          {s.pit && <FilmPicker game={game} s={s} />}
          <button onClick={() => (setMenu(false), game.toggleDiagnostics())}>Diagnostyka (F2)</button>
          <small>Wyścig trwa także przy tym oknie. Pauza i wyjście: przycisk obok albo Esc.</small>
        </div>
      )}
    </>
  );
}
