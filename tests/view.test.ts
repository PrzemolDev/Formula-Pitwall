import { describe, expect, it } from 'vitest';
import { messageFor } from '../src/app/messages.ts';
import { CameraRig, duelTarget, projectGround, sightTarget, type CameraTarget } from '../src/render/camera.ts';
import { nearestAlong, placeLabels, type LabelBox } from '../src/render/labels.ts';
import { distanceBoards } from '../src/render/scene/boards.ts';
import { scenePath } from '../src/render/scene/path.ts';
import { zoneAhead } from '../src/sim/corners.ts';
import { getTrack } from '../src/sim/track.ts';
import type { RaceEvent } from '../src/sim/types.ts';
import { alone, random } from './helpers.ts';

const bounds = { x: 0, y: 0, w: 860, h: 390 };
const overlapping = (a: LabelBox, pa: { x: number; y: number }, b: LabelBox, pb: { x: number; y: number }): boolean =>
  Math.abs(pa.x - pb.x) < (a.w + b.w) / 2 && Math.abs(pa.y - pb.y) < (a.h + b.h) / 2;

describe('podpisy aut', () => {
  it('nie nakładają się, moje auto zostaje na miejscu, reszta mieści się na ekranie', () => {
    const rnd = random(3);
    for (let round = 0; round < 400; round++) {
      const cx = 100 + rnd() * 660;
      const cy = 80 + rnd() * 230;
      const labels: LabelBox[] = ['prz', 'lem', 'fer', 'var'].map((id, i) => ({
        id,
        x: cx + (rnd() - 0.5) * 60,
        y: cy + (rnd() - 0.5) * 60,
        w: i ? 34 : 46,
        h: i ? 34 : 46,
        fixed: i === 0,
      }));
      const placed = placeLabels(labels, bounds);
      expect(placed.get('prz')).toMatchObject({ x: labels[0]!.x, y: labels[0]!.y });
      labels.forEach((a, i) =>
        labels.slice(i + 1).forEach((b) => expect(overlapping(a, placed.get(a.id)!, b, placed.get(b.id)!)).toBe(false)),
      );
      for (const l of labels) {
        const p = placed.get(l.id)!;
        expect(p.x - l.w / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + l.w / 2).toBeLessThanOrEqual(860);
      }
    }
  });

  it('nie nakładają się także w ciasnej grupie przy brzegu ekranu, z sylwetką auta jako przeszkodą', () => {
    const rnd = random(11);
    for (let round = 0; round < 3000; round++) {
      const x = 60 + rnd() * 740;
      const y = 60 + rnd() * 270;
      const labels: LabelBox[] = [
        { id: 'prz', x, y: y - 40, w: 92, h: 33, fixed: true },
        { id: 'body', x, y, w: 40, h: 30, fixed: true },
        ...['lem', 'fer', 'var'].map((id) => ({
          id,
          x: x + (rnd() - 0.5) * 80,
          y: y + (rnd() - 0.5) * 80,
          w: 80,
          h: 30,
        })),
      ];
      const placed = placeLabels(labels, bounds);
      labels.forEach((a, i) =>
        labels.slice(i + 1).forEach((b) => {
          if (a.fixed && b.fixed) return;
          expect(overlapping(a, placed.get(a.id)!, b, placed.get(b.id)!)).toBe(false);
        }),
      );
    }
  });

  it('odległość aut liczy się po pętli toru, także przy dublowaniu i na linii mety', () => {
    expect(nearestAlong([100, 160, 400], 5793)).toBe(60);
    expect(nearestAlong([100, 5793 + 103], 5793)).toBeCloseTo(3);
    expect(nearestAlong([5793 * 2 - 4, 5], 5793)).toBeCloseTo(9);
  });

  it('podpis dodatkowy znika przy braku miejsca i wraca, gdy się zwolni', () => {
    const car: LabelBox = { id: 'a', x: 200, y: 200, w: 40, h: 40 };
    const caption = (x: number): LabelBox => ({ id: 'c', x, y: 200, w: 100, h: 20, optional: true });
    expect(placeLabels([car, caption(230)], bounds).get('c')!.visible).toBe(false);
    expect(placeLabels([car, caption(400)], bounds).get('c')!.visible).toBe(true);
  });
});

describe('kamera', () => {
  const track = getTrack('monza');
  const path = scenePath(track);

  it('nie obraca się gwałtownie w szykanach i trzyma auto w wolnym polu ekranu', () => {
    for (const fps of [30, 60, 120]) {
      const rig = new CameraRig(path);
      const race = alone('attack', 1);
      const car = race.car('prz');
      const view = { x: 300, y: 80, w: 1000, h: 560 };
      const screen = { w: 1366, h: 768 };
      const target = (): { x: number; z: number; s: number } => {
        const p = path.at(car.distance, car.lateral);
        return { x: p.x, z: p.z, s: car.distance };
      };
      rig.update(target(), view, screen, 0, true);
      let fastest = 0;
      let farthest = 0;
      const steps = 60 / fps;
      for (let i = 0; car.finishTime === null; i++) {
        if (steps >= 1) for (let k = 0; k < steps; k++) race.advance();
        else if (i % 2) race.advance();
        const head = rig.state.head;
        const c = rig.update(target(), view, screen, 1 / fps);
        // pierwsze 2 s to dojazd po zmianie ujęcia
        if (i > 2 * fps) fastest = Math.max(fastest, Math.abs(c.head - head) * fps);
        const t = target();
        const [x, y] = projectGround(c, t.x, t.z, screen.w / screen.h);
        farthest = Math.max(farthest, Math.abs(x) * screen.w, Math.abs(y) * screen.h);
      }
      expect(fastest).toBeLessThan(0.56);
      expect(farthest / 2).toBeLessThan(90);
    }
  });

  it('widok całego toru mieści każdy punkt nitki w wolnym polu', () => {
    for (const [w, h, x, y, vw, vh] of [
      [1920, 1080, 442, 80, 1478, 890],
      [1366, 768, 362, 62, 1004, 618],
      [860, 390, 276, 42, 584, 286],
    ] as const) {
      const rig = new CameraRig(path);
      rig.setShot('full');
      const c = rig.update({ x: 0, z: 0, s: 0 }, { x, y, w: vw, h: vh }, { w, h }, 0, true);
      for (let i = 0; i < path.N; i += 5) {
        const [px, py] = projectGround(c, path.X[i]!, path.Z[i]!, w / h);
        expect(Math.abs(px * w)).toBeLessThan(vw);
        expect(Math.abs(py * h)).toBeLessThan(vh);
      }
    }
  });
});

describe('kamera i komunikaty w czasie walki', () => {
  const me = { x: 0, z: 0, s: 100 };

  it('w pobliżu rywala kamera płynnie przesuwa się między oba auta i lekko się oddala', () => {
    expect(duelTarget(me, [{ x: 80, z: 0 }])).toEqual({ ...me, stretch: 1 });
    const near = duelTarget(me, [
      { x: 80, z: 0 },
      { x: 10, z: 0 },
    ]);
    expect(near.x).toBeCloseTo(5, 5);
    expect(near.stretch).toBeGreaterThan(1);
    // bez skoku obrazu, gdy odległość rośnie po kawałku
    for (let d = 1; d < 90; d += 0.5) {
      const [a, b] = [d, d + 0.5].map((x) => duelTarget(me, [{ x, z: 0 }])) as [CameraTarget, CameraTarget];
      expect(Math.abs(a.x - b.x)).toBeLessThan(0.8);
      expect(Math.abs(a.stretch! - b.stretch!)).toBeLessThan(0.02);
    }
  });

  it('przy znanym budynku kamera odsuwa się płynnie, a potem wraca do ustawienia gracza', () => {
    const sight = { from: 1000, to: 1100, x: 60, z: 0, height: 80 };
    const at = (s: number): CameraTarget => sightTarget({ x: 0, z: 0, s, stretch: 1 }, [sight], 5000);
    expect(at(700)).toEqual({ x: 0, z: 0, s: 700, stretch: 1 });
    expect(at(1300)).toEqual({ x: 0, z: 0, s: 1300, stretch: 1 });
    expect(at(1050).stretch).toBeGreaterThan(1.4);
    expect(at(1050).x).toBeGreaterThan(5);
    for (let s = 850; s < 1250; s++) expect(Math.abs(at(s).stretch! - at(s + 1).stretch!)).toBeLessThan(0.02);

    const path = scenePath(getTrack('monza'));
    const rig = new CameraRig(path);
    const view = { x: 0, y: 0, w: 1280, h: 720 };
    rig.zoomBy(1.6);
    const drive = (target: CameraTarget): number => {
      for (let i = 0; i < 600; i++) rig.update(target, view, view, 1 / 60);
      return rig.state.dist;
    };
    const before = drive({ x: 0, z: 0, s: 0, stretch: 1 });
    expect(drive({ x: 0, z: 0, s: 0, stretch: 1.6, lean: 0.16 })).toBeGreaterThan(before * 1.5);
    expect(rig.zoom.own).toBe(1.6);
    expect(drive({ x: 0, z: 0, s: 0, stretch: 1 })).toBeCloseTo(before, 2);
    const head = rig.state.head;
    drive({ x: 0, z: 0, s: 0, stretch: 1, glance: { x: 80, z: 80, weight: 1 } });
    expect(Math.abs(rig.state.head - head)).toBeGreaterThan(0.1);
    drive({ x: 0, z: 0, s: 0, stretch: 1 });
    expect(rig.state.head).toBeCloseTo(head, 3);
  });

  it('gracz widzi tylko zdarzenia ze swoim udziałem, opisane z jego strony', () => {
    const event = (e: Partial<RaceEvent>): RaceEvent => ({
      step: 1,
      time: 1,
      kind: 'pass',
      driverId: 'prz',
      rivalId: 'lem',
      corner: 'Rettifilo',
      lap: 1,
      inside: true,
      lead: 0,
      reason: '',
      rule: null,
      ...e,
    });
    const say = (e: Partial<RaceEvent>) => messageFor(event(e), 'prz', (id) => id.toUpperCase(), 2);
    expect(say({})).toMatchObject({ text: 'Udany atak: P2', tone: 'good' });
    expect(say({ driverId: 'var', rivalId: 'prz' })).toMatchObject({ text: 'VAR Cię wyprzedza: P2', tone: 'bad' });
    expect(say({ driverId: 'var', rivalId: 'lem' })).toBeNull();
    expect(say({ kind: 'attack' })?.text).toBe('Atak na LEM po wewnętrznej');
    expect(say({ kind: 'refused', rivalId: null, reason: 'trwa hamowanie' })?.text).toBe('Bez obrony: trwa hamowanie');
  });
});

describe('znaki przy torze', () => {
  const track = getTrack('monza');
  const boards = distanceBoards(track);

  it('tablice 150, 100 i 50 stoją po zewnętrznej, dokładnie tyle metrów przed skrętem, i nie wchodzą na inny łuk', () => {
    expect(boards.map((b) => b.text)).toEqual(
      Array.from({ length: boards.length }, (_, i) => ['150', '100', '50'][i % 3]),
    );
    expect(boards.length).toBe(15);
    for (const b of boards) {
      const { zone } = zoneAhead(track, b.s);
      expect(Math.abs(b.s + Number(b.text) - zone.turnIn)).toBeLessThan(1e-9);
      expect(b.side).toBe(-zone.inside);
    }
  });

  it('każdy znak ma wolne miejsce: tablice nie nachodzą na siebie ani na znaki DRS', () => {
    const all = [...boards.map((b) => b.s), ...track.drs.flatMap((z) => [z.detection, z.activation])];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(Math.abs(a - b)).toBeGreaterThan(10)));
  });
});
