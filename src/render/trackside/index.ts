/**
 * Wszystko, co stoi przy torze i reaguje na wyścig: znaki, panele, sędziowie, światła, telebimy i wyposażenie.
 * Moduł tylko czyta fakty o wyścigu. Nic z niego nie wraca do symulacji.
 */
import * as THREE from 'three';
import type { PitLane } from '../../sim/pit/lane.ts';
import { GRID } from '../../sim/params.ts';
import { mod, type Track } from '../../sim/track.ts';
import { inLane } from '../pit/where.ts';
import type { ScenePath } from '../scene/path.ts';
import type { TracksideFacts } from './facts.ts';
import { Ground } from './ground.ts';
import { Atlas, Decals, Frame, Solids } from './kit.ts';
import { exitLight, Lamps, LightPanels, startLights } from './lights.ts';
import { planFor } from './places.ts';
import { Posts } from './posts.ts';
import { cameras, equipment, escapes, fences, standNumbers, tunnelLights } from './props.ts';
import { Screens } from './screens.ts';
import { signalsAt } from './signals.ts';
import { cells, distances, drsSigns, gridNumbers, pitSigns, sectors, type DrsMarks, type Kit } from './signs.ts';

export type { DrsMarks } from './signs.ts';

/** Z większej wysokości cyfr i tak nie da się przeczytać, więc znikają. */
const READABLE = 900;
const PEOPLE = 420;
/** Pola startowe namalowane na asfalcie. */
const SLOTS = 22;
/** Pełny cykl migania paneli (s). */
const BLINK = 0.8;

export interface TracksideOptions {
  /** Stałe symbole bez migania i machania. */
  readonly calm: boolean;
  /** Co ile sekund odświeżać telebimy. */
  readonly screenEvery: number;
}

export class Trackside {
  readonly group = new THREE.Group();
  private readonly atlas = new Atlas();
  private readonly full: THREE.CanvasTexture;
  private readonly plain: THREE.CanvasTexture;
  private readonly solid = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  private readonly glow = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  private readonly face: THREE.MeshStandardMaterial;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly panels: LightPanels;
  private readonly posts: Posts;
  private readonly lamps: Lamps;
  private readonly screens: Screens;
  private readonly fence: THREE.Mesh | null;
  private readonly drs = new THREE.Group();
  private readonly kit: Omit<Kit, 'solids' | 'glow' | 'faces' | 'paint'>;
  private readonly cells: ReturnType<typeof cells>;
  private marks = '';
  private clock = 0;

  constructor(path: ScenePath, track: Track, lane: PitLane | null) {
    const ground = new Ground(path, track, lane);
    const { atlas } = this;
    this.kit = { atlas, ground, plan: planFor(track) };
    const c = (this.cells = cells(atlas));
    const kit = this.open();
    distances(kit, c, track);
    sectors(kit, c, track);
    gridNumbers(kit, c, SLOTS);
    escapes(kit, c);
    cameras(kit);
    equipment(kit);
    standNumbers(kit, c);
    tunnelLights(kit);
    const lamps = startLights(kit, Math.min(SLOTS, Math.ceil((GRID.first + 11 * GRID.spacing) / GRID.spacing)));
    if (lane) {
      pitSigns(kit, c, lane, track);
      // światło stoi przy końcu ogranicznika, po stronie toru
      const u = Math.min(lane.n - 1, lane.limitTo + 6);
      const p = inLane(path, lane, u, -lane.garages * (path.cfg.city ? 4.6 : 4.1));
      lamps.push(...exitLight(kit.solids, Frame.facing(p, Math.atan2(p.tz, p.tx))));
    }
    this.fence = fences(kit);
    this.panels = new LightPanels(kit);
    this.posts = new Posts(kit, c);
    this.lamps = new Lamps(lamps);
    this.screens = new Screens(kit);
    // wszystkie napisy są już zamówione, więc można namalować wspólną teksturę
    this.full = atlas.texture(true);
    this.plain = atlas.texture(false);
    this.face = new THREE.MeshStandardMaterial({
      map: this.full,
      emissiveMap: this.full,
      emissive: '#ffffff',
      // tablica odbija światło, więc w cieniu trybuny też ma być czytelna
      emissiveIntensity: 0.35,
      roughness: 0.9,
    });
    this.paint = new THREE.MeshStandardMaterial({
      map: this.full,
      transparent: true,
      depthWrite: false,
      roughness: 0.9,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -20,
    });
    this.close(kit, this.group);
    this.group.add(this.drs, this.panels.group, this.posts.group, this.lamps.mesh, this.screens.mesh);
    if (this.fence) this.group.add(this.fence);
  }

  private open(): Kit {
    return {
      ...this.kit,
      solids: new Solids(),
      glow: new Solids(),
      faces: new Decals(this.atlas),
      paint: new Decals(this.atlas),
    };
  }
  /** Składa zebrane obiekty w kilka siatek. */
  private close({ solids, glow, faces, paint }: Kit, into: THREE.Group): void {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, order: number, shadow: boolean): void => {
      const mesh = new THREE.Mesh(g, m);
      mesh.receiveShadow = true;
      mesh.castShadow = shadow;
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      into.add(mesh);
    };
    if (!solids.empty) add(solids.build(), this.solid, 0, true);
    if (!glow.empty) add(glow.build(), this.glow, 0, false);
    if (!faces.empty) add(faces.build(), this.face, 0, false);
    if (!paint.empty) add(paint.build(), this.paint, 7, false);
  }

  /** Nocą tablice są podświetlone, żeby były czytelne poza światłem masztów. */
  setNight(night: boolean): void {
    this.face.emissiveIntensity = night ? 0.7 : 0.35;
  }

  /** Strefy DRS tego wyścigu. Pusta lista: wyścig bez DRS, więc bez oznaczeń. */
  setDrs(zones: readonly DrsMarks[]): void {
    const key = zones.map((z) => `${z.detection}|${z.activation}`).join() || '-';
    if (key === this.marks) return;
    this.marks = key;
    this.emptyDrs();
    const kit = this.open();
    drsSigns(kit, this.cells, zones);
    this.close(kit, this.drs);
  }
  private emptyDrs(): void {
    for (const m of this.drs.children) (m as THREE.Mesh).geometry.dispose();
    this.drs.clear();
  }

  /** distance: odległość kamery od obserwowanego auta (m). */
  update(facts: TracksideFacts, distance: number, dt: number, { calm, screenEvery }: TracksideOptions): void {
    this.clock += dt;
    const map = distance > READABLE ? this.plain : this.full;
    if (this.face.map !== map) this.face.map = this.face.emissiveMap = this.paint.map = map;
    const { flags } = facts;
    this.panels.set(signalsAt(this.panels.places, flags), !calm && mod(this.clock, BLINK) > BLINK / 2);
    this.posts.set(signalsAt(this.posts.places, flags), this.clock, calm);
    this.posts.near(distance < PEOPLE);
    this.lamps.set(facts.phase === 'countdown' ? facts.lights : 0, facts.exitOpen);
    this.screens.update(facts, dt, screenEvery);
  }

  dispose(): void {
    this.emptyDrs();
    for (const part of [this.panels, this.posts, this.lamps, this.screens]) part.dispose();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    if (this.fence) {
      const m = this.fence.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.dispose();
    }
    for (const d of [this.solid, this.glow, this.face, this.paint, this.full, this.plain]) d.dispose();
  }
}
