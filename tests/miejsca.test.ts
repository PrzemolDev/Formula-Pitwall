import { describe, expect, it } from 'vitest';
import { peoplePlaces } from '../src/render/scene/people-places.ts';
import { rowsOnSlope, standId, uniqueIds } from '../src/render/scene/seats.ts';
import { getTrack, TRACKS } from '../src/sim/track.ts';
import { buildTrackside } from '../tools/otoczenie/bez-ekranu.ts';
import { loop } from './petla.ts';

/** Prosta widownia 20 na 6 m: pierwszy rząd na wysokości 2 m, ostatni na 5 m. */
const corners = [
  { at: [0, 2, 0], depth: 0, along: 0 },
  { at: [20, 2, 0], depth: 0, along: 20 },
  { at: [20, 5, 6], depth: 6, along: 20 },
  { at: [0, 5, 6], depth: 6, along: 0 },
] as const;
const triangles = [
  [0, 1, 2],
  [0, 2, 3],
];

describe('rzędy trybun', () => {
  it('leżą na pochyłej widowni, w równych odstępach i na całej szerokości', () => {
    const rows = rowsOnSlope(corners, triangles, 1, null);
    expect(rows).toHaveLength(6);
    rows.forEach(({ a, b, aisles }, k) => {
      const depth = k + 0.5;
      for (const p of [a, b]) {
        expect(p[2]).toBeCloseTo(depth, 6);
        expect(p[1]).toBeCloseTo(2 + depth / 2, 6);
      }
      expect([a[0], b[0]]).toEqual([0, 20]);
      expect(aisles).toEqual([]);
    });
  });
  it('mają przejścia tam, gdzie je widać', () => {
    const [row] = rowsOnSlope(corners, triangles, 1, { every: 11, width: 1 });
    expect(row!.aisles).toEqual([0.5 / 20, 11.5 / 20]);
  });
  it('nazwa zależy od miejsca, a nie od kolejności', () => {
    expect(standId(5700, 100, 1, 5793)).toBe('trybuna-0004P');
    const list = [
      { id: 'trybuna-0100L', away: 30 },
      { id: 'trybuna-0100L', away: 12 },
    ];
    const named = uniqueIds(list, (x) => x.away);
    expect(named.map((x) => x.id)).toEqual(['trybuna-0100L-2', 'trybuna-0100L']);
    expect(uniqueIds([...list].reverse(), (x) => x.away).map((x) => x.id)).toEqual([
      'trybuna-0100L',
      'trybuna-0100L-2',
    ]);
  });
});

describe('spis miejsc dla ludzi', () => {
  for (const track of [...TRACKS.map(({ id }) => getTrack(id)), loop()])
    it(`${track.id}: niepowtarzalne nazwy, komplet sędziów, flag i obsługi`, () => {
      const { path, trackside } = buildTrackside(track);
      const places = peoplePlaces(track, path);
      expect(new Set(places.map((p) => p.id)).size).toBe(places.length);
      for (const p of places) for (const v of [p.s, p.x, p.y, p.z, p.yaw]) expect(Number.isFinite(v), p.id).toBe(true);
      const of = (kind: string): number => places.filter((p) => p.kind === kind).length;
      const posts = trackside.list.objects.filter((o) => o.kind === 'posterunek').length;
      expect(of('posterunek')).toBe(posts);
      expect(of('flaga')).toBe(posts);
      // siedemnaście osób na każdym z jedenastu stanowisk
      expect(of('obsluga') % 11).toBe(0);
    });
});
