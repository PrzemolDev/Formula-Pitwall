/**
 * Wszystko, co stoi przy torze i reaguje na wyścig: znaki, panele, sędziowie, światła, telebimy i wyposażenie.
 * Moduł tylko czyta fakty o wyścigu. Nic z niego nie wraca do symulacji.
 */
import * as THREE from 'three';
import type { PitLane } from '../../sim/pit/lane.ts';
import { mod, type Track } from '../../sim/track.ts';
import { inLane } from '../pit/where.ts';
import { KEPT_SHARP } from '../scene/motion-blur.ts';
import { FX } from '../effects.ts';
import type { SeenCar } from '../life/pulse.ts';
import type { ScenePath } from '../scene/path.ts';
import type { TracksideFacts } from './facts.ts';
import { Barriers } from './barriers.ts';
import { problems } from './check.ts';
import { Ground } from './ground.ts';
import { Atlas, Decals, Frame, Solids } from './kit.ts';
import { exitLight, Lamps, LightPanels, startLights } from './lights.ts';
import { LivePicture, type Shot } from './live.ts';
import { objectsOf, type Kind, type ObjectList, type TrackObject } from './objects.ts';
import { planFor } from './places.ts';
import { Posts } from './posts.ts';
import { Preview } from './preview.ts';
import { cameras, equipment, escapes, fences, standNumbers, tunnelLights } from './props.ts';
import { pageOf, Screens, subject } from './screens.ts';
import { signalsAt } from './signals.ts';
import {
  cells,
  distances,
  drsLines,
  drsSigns,
  gridNumbers,
  pitSigns,
  sectors,
  type DrsMarks,
  type Kit,
  type Spot,
} from './signs.ts';

export type { DrsMarks } from './signs.ts';

/**
 * Poziomy szczegółów: dalej niż tyle metrów od kamery znikają napisy, ludzie i cienkie pręty ze słupami band. Wracają
 * dopiero trochę bliżej, więc na granicy nic nie przeskakuje tam i z powrotem.
 */
const FAR = { text: 900, people: 420, fine: 270 };
type Level = keyof typeof FAR;
const RETURN = 0.88;
/** Pola startowe namalowane na asfalcie. */
const SLOTS = 22;
/** Pełny cykl migania paneli (s). */
const BLINK = 0.8;

interface Eye {
  readonly x: number;
  readonly z: number;
  readonly dist: number;
}

export interface TracksideOptions {
  /** Zegar sceny (s) i auta, za którymi patrzą ludzie zza band. */
  readonly time: number;
  readonly cars: readonly SeenCar[];
  /** Stałe symbole bez migania i machania. */
  readonly calm: boolean;
  /** Co ile sekund odświeżać telebimy. */
  readonly screenEvery: number;
  /** Kamera tej klatki: telebim poza kadrem nie maluje nowego obrazu. */
  readonly camera: THREE.Camera;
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
  /** Sędziowie i reszta ludzi zza band: czytają ich testy i narzędzia. */
  readonly posts: Posts;
  private readonly lamps: Lamps;
  private readonly barriers: Barriers;
  private readonly fine = new THREE.Group();
  private readonly near: Record<Level, boolean> = { text: true, people: true, fine: true };
  private readonly screens: Screens;
  /** Próba obrazu z toru na telebimach; bez niej ekrany pokazują same informacje. */
  readonly live: LivePicture;
  private readonly cameras: ReadonlyArray<{ readonly s: number; readonly eye: THREE.Vector3 }>;
  private readonly path: ScenePath;
  private shot: Shot | null = null;
  private readonly fence: THREE.Mesh | null;
  /** Tablice DRS w dwóch wersjach: czynne i przekreślone, gdy dyrekcja wyłączyła DRS. Linie na jezdni są wspólne. */
  private readonly drs = { lines: new THREE.Group(), open: new THREE.Group(), closed: new THREE.Group() };
  /** Gdzie naprawdę stoją znaki, panele i ekrany: do pomiaru czytelności i podglądu w trybie deweloperskim. */
  readonly spots: Spot[] = [];
  /** Rozmycie ruchu omija znaki. */
  readonly sharpSigns = true;
  /** Spis obiektów tego wyścigu, razem ze strefami DRS, które w nim obowiązują. */
  list: ObjectList;
  private readonly fixed: Pick<Kit, 'atlas' | 'ground' | 'plan'>;
  private readonly lane: PitLane | null;
  private readonly track: Track;
  private readonly cells: ReturnType<typeof cells>;
  private marks = '';
  private preview: Preview | null = null;
  private clock = 0;

  constructor(path: ScenePath, track: Track, lane: PitLane | null) {
    const ground = new Ground(path, track, lane);
    const { atlas } = this;
    const plan = planFor(track);
    [this.track, this.lane] = [track, lane];
    this.fixed = { atlas, ground, plan };
    this.list = objectsOf(track, { plan, lane });
    const c = (this.cells = cells(atlas));
    const kit = this.open(this.list.objects);
    distances(kit, c);
    sectors(kit, c);
    gridNumbers(kit, c, SLOTS);
    escapes(kit, c);
    cameras(kit);
    equipment(kit);
    standNumbers(kit, c);
    tunnelLights(kit);
    const lamps = startLights(kit);
    if (lane) {
      pitSigns(kit, c, lane);
      // światło stoi przy końcu ogranicznika, po stronie toru
      const u = Math.min(lane.n - 1, lane.limitTo + 6);
      const p = inLane(path, lane, u, -lane.garages * (path.cfg.city ? 4.6 : 4.1));
      lamps.push(...exitLight(kit.solids, Frame.facing(p, Math.atan2(p.tz, p.tx))));
    }
    this.fence = fences(kit);
    this.barriers = new Barriers(path);
    this.panels = new LightPanels(kit);
    this.posts = new Posts(kit, c);
    this.lamps = new Lamps(lamps);
    this.live = new LivePicture();
    this.screens = new Screens(kit, this.live.texture);
    this.cameras = kit.of('kamera').map((at) => {
      const away = at.away ?? ground.barrier(at.s, at.side) + 2.2;
      const p = ground.at(at.s, at.side * away, (path.cfg.city ? 2.2 : 4.6) + 1.6);
      return { s: at.s, eye: new THREE.Vector3(p.x, p.y, p.z) };
    });
    this.path = path;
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
    this.group.add(this.fine, this.barriers.group);
    this.group.add(...Object.values(this.drs), this.panels.group, this.posts.group, this.lamps.mesh, this.screens.mesh);
    if (this.fence) this.group.add(this.fence);
  }

  private open(objects: readonly TrackObject[], spots: Spot[] = this.spots): Kit {
    const kinds = new Map<Kind, TrackObject[]>();
    for (const o of objects) kinds.set(o.kind, [...(kinds.get(o.kind) ?? []), o]);
    return {
      ...this.fixed,
      of: (kind) => kinds.get(kind) ?? [],
      spots,
      solids: new Solids(),
      sharp: new Solids(),
      fine: new Solids(),
      glow: new Solids(),
      signs: new Decals(this.atlas),
      faces: new Decals(this.atlas),
      paint: new Decals(this.atlas),
    };
  }
  /** Składa zebrane obiekty w kilka siatek. */
  private close({ solids, sharp, fine, glow, signs, faces, paint }: Kit, into: THREE.Group): void {
    const add = (
      part: Solids | Decals,
      m: THREE.Material,
      { order = 0, shadow = false, crisp = false, to = into } = {},
    ): void => {
      if (part.empty) return;
      const mesh = new THREE.Mesh(part.build(), m);
      mesh.receiveShadow = true;
      mesh.castShadow = shadow;
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      if (crisp) mesh.layers.enable(KEPT_SHARP);
      to.add(mesh);
    };
    add(solids, this.solid, { shadow: true });
    add(sharp, this.solid, { shadow: true, crisp: true });
    add(fine, this.solid, { to: this.fine });
    add(glow, this.glow);
    add(signs, this.face, { crisp: true });
    add(faces, this.face);
    add(paint, this.paint, { order: 7 });
  }

  /** Nocą tablice są podświetlone, żeby były czytelne poza światłem masztów. */
  setNight(night: boolean): void {
    this.face.emissiveIntensity = night ? 0.7 : 0.35;
    this.panels.setNight(night);
    this.screens.setNight(night);
  }

  /** Strefy DRS tego wyścigu. Pusta lista: wyścig bez DRS, więc bez oznaczeń. */
  setDrs(zones: readonly DrsMarks[]): void {
    const key = zones.map((z) => `${z.detection}|${z.activation}`).join() || '-';
    if (key === this.marks) return;
    this.marks = key;
    this.emptyDrs();
    const { lines, open, closed } = this.drs;
    this.list = objectsOf(this.track, { plan: this.fixed.plan, zones, lane: this.lane });
    this.label(false);
    const own = this.list.objects.filter((o) => o.kind === 'drs-pomiar' || o.kind === 'drs-strefa');
    // znaki DRS stoją zawsze za resztą spisu, więc przy zmianie stref wystarczy uciąć stary koniec
    this.spots.splice(this.spots.findIndex((x) => x.id.startsWith('drs-')) >>> 0);
    const kits = [this.open(own), this.open(own), this.open(own, [])] as const;
    drsLines(kits[0], this.cells, zones);
    drsSigns(kits[1], this.cells, false);
    drsSigns(kits[2], this.cells, true);
    this.close(kits[0], lines);
    this.close(kits[1], open);
    this.close(kits[2], closed);
  }
  private emptyDrs(): void {
    for (const g of Object.values(this.drs)) {
      for (const m of g.children) (m as THREE.Mesh).geometry.dispose();
      g.clear();
    }
  }

  private level(distance: number): void {
    for (const k of Object.keys(FAR) as Level[]) this.near[k] = distance < FAR[k] * (this.near[k] ? 1 : RETURN);
  }

  /** eye: punkt, na który patrzy kamera, i odległość od niego (m). */
  update(facts: TracksideFacts, eye: Eye, dt: number, options: TracksideOptions): void {
    const { calm, screenEvery, time, cars, camera } = options;
    this.clock += dt;
    this.level(eye.dist);
    const { near } = this;
    const map = near.text ? this.full : this.plain;
    if (this.face.map !== map) this.face.map = this.face.emissiveMap = this.paint.map = map;
    const { flags } = facts;
    this.drs.open.visible = !facts.drsClosed;
    this.drs.closed.visible = facts.drsClosed;
    this.panels.set(signalsAt(this.panels.places, flags), !calm && mod(this.clock, BLINK) > BLINK / 2);
    this.posts.set(signalsAt(this.posts.places, flags), cars, time, calm, FX.staff.value);
    this.posts.near(near.people);
    this.fine.visible = near.fine;
    this.barriers.update(eye.x, eye.z, near.fine);
    if (FX.labels.value > 0.5 !== !!this.preview) this.label(!this.preview);
    this.lamps.set(facts.phase === 'countdown' ? facts.lights : 0, facts.exitOpen);
    this.shot = this.aim(facts);
    this.screens.update(facts, dt, screenEvery, this.shot !== null && this.live.frames > 0, camera);
  }

  /** Podgląd nazw i uwag dla autora toru, tylko w trybie deweloperskim. */
  private label(on: boolean): void {
    if (this.preview) {
      this.group.remove(this.preview.group);
      this.preview.dispose();
      this.preview = null;
    }
    if (!on) return;
    const { track, path, list } = this;
    this.preview = new Preview(track, this.fixed.ground, list.objects, problems(track, path, list, this.spots));
    this.group.add(this.preview.group);
  }

  /** Kamera telewizyjna najbliższa pokazywanemu autu albo null, gdy ekran ma pokazać informacje. */
  private aim(facts: TracksideFacts): Shot | null {
    if (FX.live.value < 0.5 || !['race', 'map', 'fight'].includes(pageOf(facts))) return null;
    const car = subject(facts);
    if (!car || car.pit) return null;
    const { len } = this.path;
    const away = (s: number): number => Math.abs(mod(s - car.s + len / 2 - 40, len) - len / 2);
    const best = this.cameras.reduce((a, b) => (away(b.s) < away(a.s) ? b : a), this.cameras[0]!);
    if (!best || away(best.s) > 420) return null;
    const p = this.path.at(car.s, this.path.line(car.s), 0.6);
    return { eye: best.eye, target: new THREE.Vector3(p.x, p.y, p.z) };
  }

  /** Klatka obrazu z toru, tylko gdy któryś ekran widać. Wywołaj tuż przed narysowaniem gry. */
  broadcast(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    eye: THREE.Camera,
    dt: number,
    hidden: THREE.Object3D[],
  ): void {
    if (!this.shot || !this.live.seen(this.screens.faces, eye, renderer.domElement.width) || !this.live.due(dt)) return;
    this.live.shoot(renderer, scene, this.shot, [this.screens.mesh, ...hidden]);
  }

  dispose(): void {
    this.emptyDrs();
    this.label(false);
    for (const part of [this.panels, this.posts, this.lamps, this.screens, this.live, this.barriers]) part.dispose();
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
