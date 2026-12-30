import { describe, expect, it } from 'vitest';
import { zonesOf } from '../src/render/scene/boards.ts';
import { automaticPlan, planFor, type TrackPlan } from '../src/render/trackside/places.ts';
import { clearings, crowded, objectsOf } from '../src/render/trackside/objects.ts';
import { buildTrack, mod, TRACKS, wallFace } from '../src/sim/track.ts';
import { buildTrackside } from '../tools/otoczenie/bez-ekranu.ts';
import { hill, loop } from './petla.ts';

const track = loop();
const plain = loop({ drs: false });
const plan = automaticPlan(track);
const ids = (t = track, p: TrackPlan = planFor(t)): string[] => objectsOf(t, { plan: p }).objects.map((o) => o.id);
const apart = (a: number, b: number): number => Math.min(mod(a - b, track.length), mod(b - a, track.length));

describe('nowy tor bez ręcznego planu', () => {
  it('nie ma go w menu, a wszystkie znaki, panele i ekrany stawia ten sam kod co na torach z gry', () => {
    expect(TRACKS.map((t) => t.id)).not.toContain(track.id);
    expect(planFor(track).automatic).toBe(true);
    const { trackside, notes, path } = buildTrackside(track, hill);
    const { objects } = trackside.list;
    const kinds = new Set(objects.map((o) => o.kind));
    for (const kind of ['tablica', 'drs-strefa', 'drs-pomiar', 'sektor', 'meta', 'panel', 'posterunek', 'telebim'])
      expect([...kinds]).toContain(kind);
    // każdy znak ze spisu został naprawdę zbudowany, w swoim miejscu i na wysokości toru w tym miejscu
    for (const o of objects.filter((o) => /^(tablica|drs|sektor|meta|panel|telebim)/.test(o.kind))) {
      const spot = trackside.spots.find((x) => x.id === o.id)!;
      expect(spot, o.id).toBeDefined();
      const low = Math.min(...spot.face.map((p) => p[1])) - path.at(o.s).y;
      expect(low, o.id).toBeGreaterThan(0.2);
      expect(low, o.id).toBeLessThan(5);
    }
    expect(notes.filter((n) => n.kind !== 'tłok' && n.kind !== 'widok')).toEqual([]);
    trackside.dispose();
  });

  it('tablice odliczają do skrętu, także przed zakrętem tuż za metą, i żadna się nie powtarza', () => {
    const { objects } = objectsOf(track);
    const boards = objects.filter((o) => o.kind === 'tablica');
    const zones = zonesOf(track);
    for (const b of boards) {
      const left = Math.min(...zones.map((z) => mod(z.turnIn - b.s, track.length)));
      expect(left, b.id).toBeCloseTo(Number(b.text), 5);
    }
    expect(new Set(boards.map((b) => `${Math.round(b.s)}|${b.side}`)).size).toBe(boards.length);
    const first = boards.filter((b) => b.id.endsWith('-za-meta')).map((b) => b.s);
    expect(first).toHaveLength(3);
    expect(first.filter((s) => s > track.length - 120)).toHaveLength(2);
    expect(first.filter((s) => s < 60)).toHaveLength(1);
  });

  it('nic nie stoi na torze ani na jego drugiej nitce przy nawrocie, a znaki nie zasłaniają się nawzajem', () => {
    const { trackside, path } = buildTrackside(track, hill);
    for (const { id, face } of trackside.spots)
      for (const [x, , z] of face) expect(path.near(x, z)[0], id).toBeGreaterThan(track.halfWidth);
    expect(crowded(track, trackside.list.objects).map(([a, b]) => `${a.id} ${b.id}`)).toEqual([]);
    trackside.dispose();
  });

  it('ten sam tor daje zawsze ten sam układ, a nazwy się nie powtarzają', () => {
    expect(objectsOf(loop())).toEqual(objectsOf(track));
    expect(new Set(ids()).size).toBe(ids().length);
    for (const o of objectsOf(track).objects) expect(o.s >= 0 && o.s < track.length, o.id).toBe(true);
  });

  it('program nie zgaduje: bez danych nie ma stref DRS, tunelu, dróg awaryjnych ani wjazdu do alei', () => {
    expect(ids(plain).some((id) => id.startsWith('drs-'))).toBe(false);
    expect(ids(plain)).not.toContain('wjazd-do-alei');
    expect([plan.tunnel, plan.escapes]).toEqual([null, []]);
    // brak DRS niczego poza znakami DRS nie zabiera
    const lost = ids().filter((id) => !ids(plain).includes(id));
    expect(lost.every((id) => id.startsWith('drs-'))).toBe(true);
    const { trackside } = buildTrackside(plain, hill);
    expect(trackside.spots.some((x) => x.id.startsWith('drs-'))).toBe(false);
    trackside.dispose();
  });
});

describe('poprawki pojedynczych obiektów', () => {
  const with_ = (change: Partial<TrackPlan>): TrackPlan => ({ ...plan, ...change });

  it('wyłączony obiekt znika ze sceny, a drzewa i budynki nie zostawiają po nim dziury', () => {
    const own = objectsOf(track).objects.find((o) => o.id === 'tablica-100-nawrot')!;
    const off = with_({ off: [own.id] });
    expect(ids(track, off)).not.toContain(own.id);
    expect(objectsOf(track, { plan: off }).omitted).toContainEqual({ id: own.id, reason: expect.any(String) });
    const holes = (p: TrackPlan): number => clearings(track, p).filter(([s]) => apart(s, own.s) < 0.01).length;
    expect([holes(plan), holes(off)]).toEqual([1, 0]);
  });

  it('przesunięty obiekt zabiera ze sobą wolne miejsce, a zero metrów to też poprawne miejsce', () => {
    const [first] = plan.lights;
    const moved = with_({ automatic: false, fix: { 'panel-1': { s: 0, side: 1 } } });
    const panel = objectsOf(track, { plan: moved }).objects.find((o) => o.id === 'panel-1')!;
    expect([panel.s, panel.side]).toEqual([0, 1]);
    const places = clearings(track, moved).map(([s, side]) => `${s}|${side}`);
    expect(places).toContain('0|1');
    expect(places).not.toContain(`${first!.s}|${first!.side}`);
  });

  it('tablicy z liczbą nie da się przesunąć wzdłuż toru, a literówka w nazwie wychodzi w kontroli', () => {
    const id = 'tablica-100-nawrot';
    const at = (p: TrackPlan): number => objectsOf(track, { plan: p }).objects.find((o) => o.id === id)!.s;
    const bad = with_({ fix: { [id]: { s: 5 }, 'panel-99': { up: 1 } }, off: ['telebimm-1'] });
    expect(at(bad)).toBe(at(plan));
    const { wrong } = objectsOf(track, { plan: bad });
    expect(wrong).toHaveLength(3);
    for (const word of [id, 'panel-99', 'telebimm-1']) expect(wrong.some((w) => w.startsWith(word))).toBe(true);
    // zmiana strony jest dozwolona, bo liczba dalej się zgadza
    const other = with_({ automatic: false, fix: { [id]: { side: 1 } } });
    expect(objectsOf(track, { plan: other }).objects.find((o) => o.id === id)!.side).toBe(1);
  });

  it('nazwa nie zależy od metrów: dopisanie zakrętu dalej na torze niczego wcześniejszego nie przemianowuje', () => {
    const shorter = with_({ lights: plan.lights.slice(0, -1), screens: plan.screens.slice(0, -1) });
    const rest = ids(track, shorter);
    expect(
      ids()
        .filter((id) => !rest.includes(id))
        .sort(),
    ).toEqual([`panel-${plan.lights.length}`, `telebim-${plan.screens.length}`].sort());
  });
});

it('banda bliżej jezdni: tablica wisi na niej i dalej nie wystaje nad tor', () => {
  // wąska ulica: banda metr za krawędzią, bez pobocza
  const street = {
    ...track,
    walls: track.walls.map((w) => w.map(() => track.halfWidth)) as unknown as typeof track.walls,
  };
  expect(wallFace(street, 500, 1)).toBeLessThan(track.halfWidth + 1.2);
  const { trackside, path } = buildTrackside(street);
  for (const { id, face } of trackside.spots.filter((x) => /^(tablica|panel)/.test(x.id)))
    for (const [x, , z] of face) expect(path.near(x, z)[0], id).toBeGreaterThan(track.halfWidth - 0.7);
  trackside.dispose();
});

it('budowanie toru z samego opisu daje to samo co za pierwszym razem', () => {
  expect(typeof buildTrack).toBe('function');
  expect(Array.from(loop().x.slice(0, 50))).toEqual(Array.from(track.x.slice(0, 50)));
});
