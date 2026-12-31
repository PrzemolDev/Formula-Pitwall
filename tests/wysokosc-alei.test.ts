/** Wysokość, po której auta jadą aleją: bez schodków i progów, bo podskakiwałyby na nich razem z kamerą. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { inLane } from '../src/render/pit/where.ts';
import { DAY } from '../src/render/scene/mood.ts';
import { scenePath } from '../src/render/scene/path.ts';
import { buildVenue, loadVenue } from '../src/render/scene/venue.ts';
import { buildCity } from '../src/render/scene/city/world.js';
import { pitLane } from '../src/sim/pit/lane.ts';
import { PIT } from '../src/sim/pit/params.ts';
import { getTrack, TRACKS } from '../src/sim/track.ts';
import { blankPage } from '../tools/otoczenie/bez-ekranu.ts';

// te dwie rzeczy rysuje karta graficzna, a na wysokość nie mają wpływu
vi.mock('../src/render/scene/env.ts', async (real) => ({
  ...(await real<typeof import('../src/render/scene/env.ts')>()),
  makeEnv: () => new THREE.WebGLRenderTarget(1, 1),
}));
vi.mock('../src/render/scene/surface.ts', async (real) => ({
  ...(await real<typeof import('../src/render/scene/surface.ts')>()),
  bakeSurfaces: () => ({ dispose: () => undefined }),
}));
// podgląd prawdziwej budowy: z niej test bierze narysowaną nawierzchnię
vi.mock('../src/render/scene/city/world.js', async (real) => {
  const world = await real<typeof import('../src/render/scene/city/world.js')>();
  return { ...world, buildCity: vi.fn(world.buildCity) };
});

describe('wysokość alei serwisowej', () => {
  it.each(TRACKS.map((t) => t.id))('%s: gładka na całej długości, zgodna z nawierzchnią i z torem', async (id) => {
    blankPage();
    const track = getTrack(id);
    const path = scenePath(track);
    const lane = pitLane(track)!;
    const quality = { world: 0, shadow: 0 };
    buildVenue(path, track, quality, {} as THREE.WebGLRenderer, await loadVenue(path), DAY);
    const { laneY } = vi.mocked(buildCity).mock.results.at(-1)!.value.P;
    const y = (u: number, w: number): number => inLane(path, lane, u, w).y;

    for (const w of [0, PIT.stall]) {
      let bend = [0, 0];
      let off = [0, 0];
      for (let u = lane.enter; u <= lane.leave; u++) {
        // zmiana nachylenia na metrze drogi: schodek 10 cm dawał tu 0,1
        const now = Math.abs(y(u + 1, w) - 2 * y(u, w) + y(u - 1, w));
        if (now > bend[0]!) bend = [now, u];
        const p = inLane(path, lane, u, w);
        const beside = w > 0 && (u < lane.stalls[0]! - 12 || u > lane.stalls.at(-1)! + 12);
        const gap = beside ? 0 : Math.abs(p.y - laneY(p.x, p.z));
        if (gap > off[0]!) off = [gap, u];
      }
      expect(bend[0], `próg w alei, metr ${bend[1]}, ${w} m od osi`).toBeLessThan(0.05);
      expect(off[0], `auto nie leży na nawierzchni, metr ${off[1]}, ${w} m od osi`).toBeLessThan(0.12);
    }
    // aleja nie przechyla się na bok, bo auto zapadałoby się jednym kołem w nawierzchnię
    let sunk = [0, 0];
    for (let u = lane.enter; u <= lane.leave; u++)
      for (const w of [-1, 1]) {
        // przy samym torze liczy się pochylenie jezdni, a nie alei
        if (Math.abs(lane.lateral[u]!) < track.halfWidth + 5) continue;
        const p = inLane(path, lane, u, 0);
        const depth = Math.abs(laneY(p.x - p.tz * w, p.z + p.tx * w) - p.y);
        if (depth > sunk[0]!) sunk = [depth, u];
      }
    expect(sunk[0], `koło w nawierzchni, metr ${sunk[1]}`).toBeLessThan(0.15);
    for (const u of [lane.enter, lane.leave]) expect(y(u, 0)).toBeCloseTo(path.at(lane.s[u]!).y, 3);
  });
});
