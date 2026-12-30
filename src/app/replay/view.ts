/** Stan powtórki do narysowania paneli. Zawiera to, co widzi widz transmisji: kolejność, odstępy, opony i boksy. */
import { STEPS_PER_SECOND } from '../../sim/params.ts';
import { LIGHTS_OUT_STEP } from '../../sim/race.ts';
import type { Gap } from '../../sim/timing.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { trackInfo } from '../../sim/track.ts';
import type { People } from '../people.ts';
import type { Highlight } from './moments.ts';
import type { Rate, ReplayPlayer } from './player.ts';

export interface ReplayRow {
  readonly id: string;
  readonly position: number;
  readonly toLeader: Gap;
  readonly tyre: Compound;
  readonly state: 'racing' | 'pit' | 'finished' | 'out';
  readonly speed: number;
}
export interface ReplayView {
  /** Dlaczego powtórki nie da się pokazać. */
  readonly problem: string | null;
  readonly ready: boolean;
  readonly progress: number;
  readonly people: People;
  readonly me: string;
  readonly track: string;
  readonly laps: number;
  readonly lap: number;
  /** Czas wyścigu (s), ujemny przed startem. */
  readonly time: number;
  readonly lights: number;
  readonly step: number;
  readonly last: number;
  readonly playing: boolean;
  readonly rate: Rate;
  readonly only: boolean;
  readonly flag: 'yellow' | 'sc' | 'vsc' | null;
  readonly rows: readonly ReplayRow[];
  readonly moments: readonly Highlight[];
  readonly moment: Highlight | null;
}

export function replayView(player: ReplayPlayer): ReplayView {
  const { tape, race, source } = player;
  const { config } = source.recording;
  const order = race?.order() ?? [];
  const yellow = race?.officials.state.yellow.some((until) => until > race.time);
  const phase = race?.control?.state.phase;
  return {
    problem: tape.problem,
    ready: race !== null,
    progress: tape.progress,
    people: source.people,
    me: source.me,
    track: trackInfo(config.trackId).name,
    laps: config.laps,
    lap: Math.max(1, Math.min(config.laps, order[0]?.lap ?? 1)),
    time: (player.step - LIGHTS_OUT_STEP) / STEPS_PER_SECOND,
    lights: race?.phase === 'countdown' ? race.lights : 0,
    step: player.step,
    last: tape.last,
    playing: player.playing,
    rate: player.rate,
    only: player.only,
    flag:
      phase === 'sc' || phase === 'sc-in'
        ? 'sc'
        : phase === 'vsc' || phase === 'vsc-ending'
          ? 'vsc'
          : yellow
            ? 'yellow'
            : null,
    rows: order.map((c, i) => ({
      id: c.driverId,
      position: i + 1,
      toLeader:
        !i || c.out || order[0]!.out
          ? { kind: 'none' }
          : c.finishTime !== null && order[0]!.finishTime !== null && c.lapTimes.length === order[0]!.lapTimes.length
            ? { kind: 'time', seconds: c.finishTime + c.penalty - order[0]!.finishTime - order[0]!.penalty }
            : race!.timing.gap(race!.cars, race!.cars.indexOf(order[0]!), race!.cars.indexOf(c)),
      tyre: c.tyres.compound,
      state: c.out ? 'out' : c.finishTime !== null ? 'finished' : c.pit ? 'pit' : 'racing',
      speed: c.speed,
    })),
    moments: tape.moments,
    moment: player.moment,
  };
}
