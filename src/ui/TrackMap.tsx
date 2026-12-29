import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CarRow, Game, Snapshot } from '../app/game.ts';
import { GAME } from '../rules/fia2025.ts';
import { compoundName } from '../sim/pit/names.ts';
import { driver } from '../sim/setup.ts';
import { mod, sample, type Track } from '../sim/track.ts';
import { DASH } from './format.ts';
import { Icon } from './Icon.tsx';
import {
  flagsOf,
  laneAngle,
  lanePath,
  lanePoint,
  MapFrame,
  outline,
  placeLabels,
  sectorAt,
  type Flag,
  type LaneShape,
  type Point,
  type ZoneShape,
} from './map/geometry.ts';
import { hintOf } from './map/hint.ts';

export { outline };

const SECTORS = [0, 1, 2] as const;

/** Warstwy, które gracz może schować. Żółtej flagi i własnego auta nie da się wyłączyć. */
const LAYERS = [
  ['sectors', 'Sektory'],
  ['drs', 'DRS'],
  ['numbers', 'Numery'],
  ['pit', 'Boksy'],
] as const;
type Layer = (typeof LAYERS)[number][0];
type Layers = Readonly<Record<Layer, boolean>>;

const LAYERS_KEY = 'pitwall-mapa';
const readLayers = (): Layers => {
  let off: readonly string[] = [];
  try {
    off = (localStorage.getItem(LAYERS_KEY) ?? '').split(',');
  } catch {
    // pamięć przeglądarki bywa zablokowana: widać wszystko
  }
  return Object.fromEntries(LAYERS.map(([id]) => [id, !off.includes(id)])) as Layers;
};

/** Wymiary w pikselach ekranu, wspólne dla każdego toru. */
const SMALL = { road: 4.5, dot: 3.6, me: 0.78, margin: 15, lane: 9, drs: 6.5 };
const LARGE = { road: 6, dot: 5.2, me: 1, margin: 27, lane: 13, drs: 8.5 };
/** Na telefonie mapa ma kilkadziesiąt pikseli wysokości. */
const TINY = { ...SMALL, road: 3.5, me: 0.62, margin: 9 };
type Sizes = typeof SMALL;

/** Część mapy, która zmienia się tylko z torem, strefami, aleją i rozmiarem. */
function drawing(track: Track, zones: readonly ZoneShape[], lane: LaneShape | null, px: Sizes, w: number, h: number) {
  const frame = new MapFrame(track, w, h, px.margin);
  const [one, two] = track.sectorEnds;
  const L = track.length;
  // linia DRS biegnie po drugiej stronie nitki niż aleja
  const drsSide = -(lane?.side ?? 1) * px.drs;
  const names: Point = [(one + two) / 2, (two + L) / 2];
  return {
    frame,
    road: `${frame.path(0, L)}Z`,
    sectors: [frame.path(0, one), frame.path(one, two), frame.path(two, L)],
    ticks: [one, two].map((s) => ({ at: frame.at(s), angle: frame.angle(s) })),
    line: { at: frame.at(0), angle: frame.angle(0) },
    zones: zones.map((z) => ({
      ...z,
      d: frame.path(z.activation, z.end, drsSide),
      mark: frame.at(z.detection, drsSide),
    })),
    lane: lane && lanePath(frame, lane, px.lane),
    names: [one / 2, ...names].map((s) => clear(frame, s, 17)),
    arrows: [one / 2, ...names].map((s) => ({ at: frame.at(s + 130), angle: frame.angle(s + 130) })),
  };
}

/** Miejsce na napis obok nitki: po tej stronie, po której dalej do reszty toru. */
function clear(frame: MapFrame, s: number, off: number): Point {
  const { track } = frame;
  const room = ([x, y]: Point): number => {
    if (x < 10 || y < 9 || x > frame.width - 10 || y > frame.height - 9) return 0;
    let least = Infinity;
    for (let d = 0; d < track.length; d += 25) {
      const [px, py] = frame.at(d);
      least = Math.min(least, Math.hypot(px - x, py - y));
    }
    return least;
  };
  const [a, b] = [frame.at(s, off), frame.at(s, -off)];
  return room(a) >= room(b) ? a : b;
}

const move = ([x, y]: Point, angle = 0): string =>
  `translate(${x.toFixed(1)} ${y.toFixed(1)})${angle ? ` rotate(${angle.toFixed(1)})` : ''}`;

/** Ciemny kolor ekipy na ciemnym tle potrzebuje jasnej obwódki. */
function dark(color: string): boolean {
  const n = parseInt(color.slice(1), 16);
  return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255) < 60;
}

interface Drawn {
  readonly game: Game;
  readonly s: Snapshot;
  readonly layers: Layers;
  readonly large: boolean;
  readonly flags: readonly Flag[];
}

/** Sama mapa. Rozmiar czyta z ekranu, żeby jedna jednostka rysunku była jednym pikselem. */
function Drawing({ game, s, layers, large, flags }: Drawn) {
  const { track } = game;
  const { zones, lane, inLane, back } = s.map;
  const svg = useRef<SVGSVGElement>(null);
  const [{ w, h }, setSize] = useState({ w: 274, h: 150 });
  useLayoutEffect(() => {
    const el = svg.current!;
    const read = (): void => {
      const [w, h] = [el.clientWidth, el.clientHeight];
      if (w && h) setSize((old) => (old.w === w && old.h === h ? old : { w, h }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const px = large ? LARGE : h < 90 ? TINY : SMALL;
  const map = useMemo(() => drawing(track, zones, lane, px, w, h), [track, zones, lane, px, w, h]);
  const { frame } = map;
  const L = track.length;

  const spot = (r: CarRow): { at: Point; angle: number } => {
    const u = inLane[r.id];
    return lane && u !== undefined
      ? { at: lanePoint(frame, lane, u, px.lane), angle: laneAngle(frame, lane, u, px.lane) }
      : { at: frame.at(r.distance), angle: frame.angle(r.distance) };
  };
  const me = s.rows.find((r) => r.id === s.me)!;
  const mine = spot(me);
  const team = driver(s.me).team;
  const partner = (id: string): boolean => driver(id)?.team === team;
  // partner zespołu na wierzchu rywali, przed nim lider i kolejni
  const rivals = s.rows.filter((r) => r !== me && !r.out?.cleared).reverse();
  rivals.sort((a, b) => Number(partner(a.id)) - Number(partner(b.id)));
  const spots = new Map(rivals.map((r) => [r.id, spot(r)]));

  const neutral = !!s.control && s.control.kind !== 'green';
  const { safetyCar } = s.map;
  const safety =
    safetyCar &&
    (lane && safetyCar.u !== null ? lanePoint(frame, lane, safetyCar.u, px.lane) : frame.at(safetyCar.distance));

  const signs = flags.map((f) => clear(frame, f.at, 15));
  const near = (r: CarRow): number => Math.abs(mod(r.distance - me.distance + L / 2, L) - L / 2);
  const labels =
    large && layers.numbers
      ? placeLabels(
          frame,
          [...rivals]
            .sort((a, b) => near(a) - near(b))
            .slice(0, 4)
            .map((r) => {
              const [dx, dy] = frame.heading(r.distance);
              return { id: r.id, text: `${s.people[r.id]?.number ?? ''}`, at: spots.get(r.id)!.at, normal: [-dy, dx] };
            }),
          [mine.at, ...[...spots.values()].map(({ at }) => at), ...(layers.sectors ? map.names : []), ...signs],
        )
      : [];

  const shut = (z: ZoneShape): boolean =>
    s.yellow.some(
      ([a, b]) => mod(a - z.activation, L) < mod(z.end - z.activation, L) || mod(z.activation - a, L) < b - a,
    );
  const planning = layers.pit && back !== null && (large || !!s.pit?.order || me.inPit !== null);
  return (
    <svg ref={svg} className="trackmap" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Mapa toru ${track.name}`}>
      <path className={neutral ? 'edge neutral' : 'edge'} d={map.road} strokeWidth={px.road + (neutral ? 6 : 4)} />
      {layers.sectors ? (
        SECTORS.map((k) => <path key={k} className={`s${k + 1}`} d={map.sectors[k]} strokeWidth={px.road} />)
      ) : (
        <path className="road" d={map.road} strokeWidth={px.road} />
      )}
      {large &&
        map.arrows.map(({ at, angle }, k) => (
          <path key={k} className="way" d="M-2.5 -3.500L2 0L-2.5 3.500" transform={move(at, angle)} />
        ))}
      {layers.pit && map.lane && <path className="lane detail" d={map.lane} />}
      {layers.drs &&
        map.zones.map((z, k) => (
          <g key={k} className={shut(z) ? 'zone detail shut' : 'zone detail'}>
            <path d={z.d} />
            <path className="mark" d="M0 -4.500L4.500 0L0 4.500L-4.500 0Z" transform={move(z.mark)} />
          </g>
        ))}
      {flags.map((f) => (
        <path key={f.at} className="flag" d={frame.path(f.from, f.to)} strokeWidth={px.road + 4} />
      ))}
      {layers.sectors &&
        map.ticks.map(({ at, angle }, k) => (
          <path key={k} className="tick" d={`M0 ${-px.road}V${px.road}`} transform={move(at, angle)} />
        ))}
      <g className="line" transform={move(map.line.at, map.line.angle)}>
        <rect x="-4" y="-7" width="8" height="14" />
        <path d="M-3 -6h3v3h-3zM0 -3h3v3h-3zM-3 0h3v3h-3zM0 3h3v3h-3z" />
      </g>
      {flags.map((f, k) => (
        <g key={f.at} className="warn" transform={move(signs[k]!)}>
          <circle r="7.5" />
          <path d="M0 -4.500V1M0 3.300V4.300" />
        </g>
      ))}
      {large &&
        layers.sectors &&
        SECTORS.map((k) => (
          <text key={k} className={`name s${k + 1}`} x={map.names[k]![0]} y={map.names[k]![1]}>
            S{k + 1}
          </text>
        ))}
      {planning && <circle className="back detail" r={px.dot + 1.5} transform={move(frame.at(back))} />}
      {rivals.map((r) => {
        const { at } = spots.get(r.id)!;
        const { c1 } = s.people[r.id]!.look;
        return (
          <g key={r.id} className="rival detail" data-car={r.id} transform={move(at)}>
            {partner(r.id) && <circle className="partner" r={px.dot + 3} />}
            <circle className={dark(c1) ? 'dot light' : 'dot'} r={px.dot} fill={c1} />
          </g>
        );
      })}
      {safety && (
        <g className="safety" transform={move(safety)}>
          <rect x={-px.dot - 5.5} y={-px.dot - 2.5} width={2 * px.dot + 11} height={2 * px.dot + 5} rx="3" />
          <text style={{ fontSize: px.dot + 5.5 }}>SC</text>
        </g>
      )}
      {labels.map(({ id, text, x, y }) => (
        <text key={id} className="number" x={x} y={y}>
          {text}
        </text>
      ))}
      <path
        className="me"
        data-car={me.id}
        d="M11 0L-8.500 -8L-5 0L-8.500 8Z"
        transform={`${move(mine.at, mine.angle)} scale(${px.me})`}
      />
    </svg>
  );
}

const signed = (v: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(3).replace('.', ',')}`;

/**
 * Minimapa w rogu. Dotknięcie powiększa ją i pokazuje szczegóły, następne wraca do małej. Wyścig trwa cały czas.
 * Na telefonie mała mapa ma tylko własne auto, flagę i sektory (klasa detail w arkuszu stylów).
 */
function MiniMap({ game, s }: { game: Game; s: Snapshot }) {
  const [large, setLarge] = useState(false);
  const [layers, setLayers] = useState(readLayers);
  useEffect(() => {
    if (!large) return;
    const close = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // to samo naciśnięcie nie może jeszcze otworzyć pauzy
      e.stopImmediatePropagation();
      setLarge(false);
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [large]);
  const toggle = (id: Layer): void => {
    const next = { ...layers, [id]: !layers[id] };
    setLayers(next);
    try {
      localStorage.setItem(LAYERS_KEY, LAYERS.flatMap(([k]) => (next[k] ? [] : [k])).join(','));
    } catch {
      // brak zapisu nie przeszkadza w grze
    }
  };

  const { track } = game;
  const { zones, lane, sectors, back } = s.map;
  const me = s.rows.find((r) => r.id === s.me)!;
  const flags = flagsOf(track, s.yellow, GAME.flagWarning);
  // pola startowe leżą przed linią, ale pierwszy sektor liczy się od zgaśnięcia świateł
  const now = me.lap === 0 ? 0 : sectorAt(track, me.distance);
  const hint = hintOf({
    neutral: s.control && s.control.kind !== 'green' ? s.control.kind : null,
    length: track.length,
    distance: me.distance,
    lap: me.lap,
    finished: me.finishTime !== null,
    burst: me.burst,
    out: me.out !== null,
    inPit: me.inPit,
    flags,
    zones,
    drs: s.drs,
  });
  const order = s.pit?.order;
  return (
    <section id="mini" className={large ? 'large' : ''} aria-label="Minimapa wyścigu">
      <button
        className="face"
        aria-expanded={large}
        title={large ? 'Zmniejsz mapę (Esc)' : 'Powiększ mapę'}
        onClick={() => setLarge(!large)}
      >
        <span className="top">
          <b>{s.track.name}</b>
          <span className="keys">
            {SECTORS.map((k) => (
              <span key={k} className={`s${k + 1}`} aria-current={k === now || undefined}>
                S{k + 1}
              </span>
            ))}
          </span>
          {large && <Icon name="close" />}
        </span>
        <Drawing game={game} s={s} layers={layers} large={large} flags={flags} />
        <span className={`tip ${hint.tone}`}>
          {hint.tone !== 'warning' && <span>S{now + 1} · </span>}
          {hint.text}
        </span>
      </button>
      {large && (
        <div className="more">
          <dl>
            {SECTORS.map((k) => {
              const { last, delta } = sectors[k];
              return (
                <div key={k} className={`s${k + 1}`}>
                  <dt>S{k + 1}</dt>
                  <dd>{last === null ? DASH : last.toFixed(3).replace('.', ',')}</dd>
                  <dd className={delta === null ? 'none' : delta < 0 ? 'better' : 'worse'}>
                    {delta === null ? DASH : signed(delta)}
                  </dd>
                </div>
              );
            })}
          </dl>
          <small className="about">Ostatni czas i różnica do Twojego najlepszego</small>
          {layers.drs && zones.length > 0 && (
            <p className="legend">
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path className="mark" d="M6 1.500L10.500 6L6 10.500L1.500 6Z" />
              </svg>
              pomiar
              <svg className="wide" viewBox="0 0 26 12" aria-hidden="true">
                <path className="dash" d="M1 6H26" />
              </svg>
              strefa DRS
            </p>
          )}
          {layers.pit && back !== null && s.pit?.forecast && (
            <p className="legend">
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <circle className="back" cx="6" cy="6" r="4.500" />
              </svg>
              {me.inPit
                ? 'powrót na tor'
                : order
                  ? `powrót po postoju, okr. ${order.lap}, opony ${compoundName(order.compound).toLowerCase()}`
                  : 'tu wrócisz, jeśli teraz zjedziesz'}
            </p>
          )}
          <div className="layers" role="group" aria-label="Warstwy mapy">
            {LAYERS.filter(([id]) => (id !== 'drs' || zones.length > 0) && (id !== 'pit' || lane)).map(([id, name]) => (
              <button key={id} aria-pressed={layers[id]} onClick={() => toggle(id)}>
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** Nitka i linia startu bez danych z wyścigu. */
function StillMap({ track }: { track: Track }) {
  const { d, box } = useMemo(() => outline(track, 6), [track]);
  return (
    <svg className="trackmap still" viewBox={box} role="img" aria-label={`Mapa toru ${track.name}`}>
      <path className="edge" d={d} />
      <path className="road" d={d} />
      <circle className="start" cx={-sample(track, track.z, 0)} cy={sample(track, track.x, 0)} r="30" />
    </svg>
  );
}

/** Mapa toru: minimapa wyścigu albo, z still, sam prosty rysunek. */
export function TrackMap({ game, s, still = false }: { game: Game; s: Snapshot; still?: boolean }) {
  return still ? <StillMap track={game.track} /> : <MiniMap game={game} s={s} />;
}
