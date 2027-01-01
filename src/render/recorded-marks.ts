/**
 * Ślady na jezdni w powtórce. Obraz na żywo dopisuje je w miarę jazdy, a powtórka bierze je z taśmy krok po kroku, więc
 * po przewinięciu guma i czarne ślady są takie same jak przy oglądaniu od startu.
 */
import type { DriveSample, SlideSample } from '../app/replay/trail.ts';
import type { Wear, WearState } from './scene/wear.ts';
import type { ScenePath } from './scene/path.ts';
import { BEHIND_WHEEL, slidesOf } from './slides.ts';
import type { Skids } from './trackside/skids.ts';
import { WHEELS } from './wheels.ts';

/** To, co powtórka wie o drodze aut. */
export interface RecordedTrail {
  readonly slides: readonly SlideSample[];
  count(step: number): number;
  drives(k: number): readonly DriveSample[];
}
/** Tyle stanów mapy gumy zostaje w pamięci, żeby cofanie długiego wyścigu nie liczyło jej od startu. */
const KEPT = 6;
/** Auto przez tyle kroków bez poślizgu kończy swój ślad. */
const ENDS = 1;

export class RecordedMarks {
  private readonly trail: RecordedTrail;
  private readonly last: number;
  private readonly every: number;
  private readonly saved = new Map<number, WearState>();
  private slide = 0;
  private drive = 0;
  private started = false;
  private readonly sliding = new Map<string, number>();

  constructor(trail: RecordedTrail, lastStep: number) {
    this.trail = trail;
    this.last = trail.count(lastStep);
    this.every = Math.max(1, Math.ceil(this.last / KEPT));
  }

  /** Doprowadza ślady do podanego kroku. again: skok w czasie, więc czarne ślady układają się od początku. */
  show(step: number, again: boolean, { skids, wear, path, halfWidth, dry }: Marks): void {
    const wanted = this.trail.count(step);
    if (!this.started || wanted < this.drive) {
      const from = [...this.saved.keys()].filter((k) => k <= wanted).reduce((a, b) => Math.max(a, b), 0);
      if (from) wear.load(this.saved.get(from)!);
      else wear.clear();
      this.drive = from;
      this.started = true;
    }
    for (; this.drive < wanted; this.drive++) {
      for (const { id, distance, lateral } of this.trail.drives(this.drive))
        if (!Number.isNaN(lateral)) wear.drive(id, distance, lateral, dry(distance));
      const done = this.drive + 1;
      if (done % this.every === 0 && !this.saved.has(done)) this.saved.set(done, wear.save());
    }
    const { slides } = this.trail;
    if (again || (this.slide > 0 && slides[this.slide - 1]!.step > step)) {
      skids.clear();
      this.sliding.clear();
      this.slide = 0;
    }
    for (; this.slide < slides.length && slides[this.slide]!.step <= step; this.slide++) {
      const s = slides[this.slide]!;
      this.finish(s.step, skids);
      if (!dry(s.distance)) continue;
      this.sliding.set(s.id, s.step);
      const p = path.at(s.distance, s.lateral);
      const h = Math.atan2(p.tz, p.tx) + Math.atan(s.slope) + s.yaw;
      const [c, d] = [Math.cos(h), Math.sin(h)];
      slidesOf(s, s.torn, halfWidth(s.distance), 1).forEach((how, i) => {
        const w = WHEELS[i]!;
        const [along, out] = [w.x - BEHIND_WHEEL, w.side * w.z];
        skids.mark(
          `${s.id}${i}`,
          how && [p.x + c * along - d * out, p.y + 0.045, p.z + d * along + c * out],
          how ?? 'lock',
        );
      });
    }
    this.finish(step + 1, skids);
  }

  /** Auta, które w poprzednim kroku już się nie ślizgały, kończą swoje ślady. */
  private finish(step: number, skids: Skids): void {
    for (const [id, last] of this.sliding) {
      if (step - last <= ENDS) continue;
      WHEELS.forEach((_, i) => skids.mark(`${id}${i}`, null));
      this.sliding.delete(id);
    }
  }
}

export interface Marks {
  readonly skids: Skids;
  readonly wear: Wear;
  readonly path: ScenePath;
  /** Połowa szerokości jezdni w tym miejscu toru. */
  readonly halfWidth: (s: number) => number;
  /** Czy na tym metrze toru jest na tyle sucho, że opona zostawia gumę. */
  dry(distance: number): boolean;
}
