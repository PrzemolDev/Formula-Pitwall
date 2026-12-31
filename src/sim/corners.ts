/**
 * Strefy hamowania: gdzie zaczyna się hamowanie, gdzie auto skręca, gdzie jest szczyt i gdzie zakręt się kończy.
 * Wynikają z przejazdu samotnego auta w tempie „Normalnie”, więc nowy tor nie wymaga wpisywania ich ręcznie.
 */
import { CAR } from './params.ts';
import { gripLeft, lateralLimit, resistance, roadTempo, speedProfile } from './profile.ts';
import { mod, sample, type Track } from './track.ts';
import { bestGrip } from './tyres.ts';

export interface BrakingZone {
  readonly name: string;
  /** Droga od linii startu, w metrach. */
  readonly brake: number;
  readonly turnIn: number;
  readonly apex: number;
  /** Koniec ostatniego łuku; może wypaść za linią startu, wtedy jest większy od długości toru. */
  readonly exit: number;
  /** Strona wewnętrzna pierwszego łuku: 1 = prawa, -1 = lewa. */
  readonly inside: -1 | 1;
}

const cache = new WeakMap<Track, readonly BrakingZone[]>();

export function brakingZones(track: Track): readonly BrakingZone[] {
  let zones = cache.get(track);
  if (!zones) cache.set(track, (zones = find(track)));
  return zones;
}

function find(track: Track): BrakingZone[] {
  const { n, ds } = track;
  const lane = track.lanes[0];
  // strefy przy zmiennej pogodzie powstają dla suchego toru, a dłuższe hamowanie na mokrym dolicza zoneAhead
  const p = roadTempo({ wet: track.wet }, 'normal');
  const top = speedProfile(track, p, lane).speed;
  // prędkość samotnego auta: profil hamowania i zakrętów ograniczony jeszcze mocą i przyczepnością
  const v = new Float64Array(n).fill(20);
  for (let j = 0; j < 3 * n; j++) {
    const i = j % n;
    const b = (i + 1) % n;
    const now = v[i]!;
    const tyres =
      p.traction * (CAR.traction + CAR.tractionAero * now * now) * gripLeft(now, lane.curvature[i]!, p.lateral);
    const a = Math.min((p.power * CAR.power) / now, tyres) - resistance(now);
    v[b] = Math.min(top[b]!, Math.sqrt(now * now + 2 * a * ds * lane.scale[i]!));
  }
  const brakes = (i: number): boolean => v[mod(i + 2, n)]! < v[mod(i, n)]! - 0.35;
  const demand = (i: number): number => {
    const u = v[mod(i, n)]!;
    return (u * u * lane.curvature[mod(i, n)]!) / (lateralLimit(u) * track.hold);
  };
  const zones: BrakingZone[] = [];
  let i = 0;
  while (i < n) {
    if (!brakes(i) || v[mod(i, n)]! < 60) {
      i++;
      continue;
    }
    const brake = i;
    while (demand(i) < 0.45) i++;
    const turnIn = i;
    while (demand(i + 1) > demand(i) || demand(i) < 0.8) i++;
    const apex = i;
    // zakręt trwa, dopóki auto skręca albo przed następnym łukiem nie zdąży się rozpędzić
    let calm = 0;
    while (calm * ds < 60) {
      calm = demand(i) < 0.35 && !brakes(i) ? calm + 1 : 0;
      i++;
    }
    const exit = i - calm;
    i = exit;
    const near = (s: number): number =>
      Math.abs(mod(s - apex * ds + track.length / 2, track.length) - track.length / 2);
    const corner = [...track.corners].sort((a, b) => near(a.s) - near(b.s))[0]!;
    zones.push({
      name: corner.name,
      brake: brake * ds,
      turnIn: turnIn * ds,
      apex: apex * ds,
      exit: exit * ds,
      inside: lane.signed[mod(apex, n)]! > 0 ? 1 : -1,
    });
  }
  return zones;
}

export interface ZoneAhead {
  readonly index: number;
  readonly zone: BrakingZone;
  /** Metry do początku hamowania, skrętu, szczytu i końca zakrętu; ujemne, gdy auto już je minęło. */
  readonly toBrake: number;
  readonly toTurnIn: number;
  readonly toApex: number;
  readonly toExit: number;
}

/** Strefa, w której auto właśnie jest, albo najbliższa przed nim. */
export function zoneAhead(track: Track, distance: number): ZoneAhead {
  const zones = brakingZones(track);
  const L = track.length;
  let best = 0;
  let nearest = Infinity;
  for (let k = 0; k < zones.length; k++) {
    const d = mod(zones[k]!.exit - distance, L);
    if (d < nearest) {
      nearest = d;
      best = k;
    }
  }
  const zone = zones[best]!;
  const shift = nearest - zone.exit;
  const { water } = track;
  const hold = water ? bestGrip(water.at(zone.turnIn, sample(track, track.lineLat, zone.turnIn))) : 1;
  const earlier = hold < 1 ? (zone.turnIn - zone.brake) * (1 / hold - 1) : 0;
  return {
    index: best,
    zone,
    toBrake: zone.brake + shift - earlier,
    toTurnIn: zone.turnIn + shift,
    toApex: zone.apex + shift,
    toExit: nearest,
  };
}
