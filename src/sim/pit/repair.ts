/**
 * Czy opłaca się naprawiać. Liczy to samo dla gracza, rywali i mechaników: ile sekund na okrążeniu zabiera szkoda, ile
 * trwa wymiana skrzydła i ile okrążeń zostało. Nikt nie zna przyszłości: to prognoza z bieżącego stanu auta.
 */
import { crippled, handling, INTACT, newWing, wingBroken, type Damage } from '../damage.ts';
import { DAMAGE, type Tempo } from '../params.ts';
import { roadTempo, withGrip } from '../profile.ts';
import type { Track } from '../track.ts';
import { lapClock } from './clock.ts';
import { wingTime } from './crew.ts';

/** Skutki zaokrąglone do setnych, żeby profili nie przybywało co krok. */
const near = (v: number): number => Math.round(v * 100) / 100;

/** O ile sekund wolniejsze jest okrążenie samotnego auta z tą szkodą. */
export function lapLoss(track: Track, d: Damage, tempo: Tempo): number {
  if (d === INTACT) return 0;
  const { hold, traction, fast, loose } = handling(d);
  // z poważną szkodą kierowca i tak jedzie najwyżej tak, jak przy Oszczędzaj
  const base = roadTempo(track, crippled(d) ? 'save' : tempo);
  const grip = withGrip(base, 1, near(hold));
  const hurt = { ...grip, traction: grip.traction * near(traction) };
  // niespokojne auto kosztuje jeszcze trochę w całym okrążeniu: kierowca łapie uślizgi, a opony pracują ciężej
  const { cost, slides: each } = DAMAGE;
  const rear = (loose - 1) / cost.loose;
  const floor = (fast - cost.rearFast * rear) / cost.floor;
  const slides = (each.rear * rear * rear + each.floor * floor * floor) * (track.length / 1000);
  const lap = lapClock(track, hurt, near(fast)).time[track.n]!;
  return Math.max(0, lap - lapClock(track, roadTempo(track, tempo)).time[track.n]! + slides);
}

/** Ile sekund do mety odda nowe skrzydło założone na końcu podanego okrążenia, już po odjęciu pracy mechaników. */
export const wingGain = (track: Track, laps: number, d: Damage, lap: number, tempo: Tempo): number =>
  wingBroken(d)
    ? (lapLoss(track, d, tempo) - lapLoss(track, newWing(d), tempo)) * Math.max(0, laps - lap) - wingTime
    : -Infinity;
