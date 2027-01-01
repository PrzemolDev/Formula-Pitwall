/** Widok 3D: scena, bolidy, kamera i podpisy. Dostaje gotowe położenia aut i niczego nie zmienia w wyścigu. */
import * as THREE from 'three';
import { GAME } from '../rules/fia2025.ts';
import { halfAt, mod, sample, type Track } from '../sim/track.ts';
import { puddleAt, soaked, underRoof } from '../sim/water.ts';
import type { Driver } from '../sim/setup.ts';
import { CameraRig, duelTarget, FOV, sightTarget, type CameraState, type CameraTarget, type Rect } from './camera.ts';
import { nearestAlong, placeLabels, stillThere, type LabelBox } from './labels.ts';
import type { Look } from '../look/look.ts';
import { FX } from './effects.ts';
import { Eye, toneOf } from './scene/tone.ts';
import { setContactLight, setSun } from './scene/contact.ts';
import { Car as CarModel, type CarAssets, type Detail } from './scene/car.ts';
import { LiveryPainter } from './scene/livery.ts';
import { DAY, MOOD, pickLights, pourWater, sameMood, setWater, shadowOf, shadowWidth } from './scene/mood.ts';
import type { Flood, Mood, RedLight, SkyView } from './scene/mood.ts';
import { Rain } from './scene/rain.ts';
import { keepSharp, MotionBlur, OVER_BLUR, streak } from './scene/motion-blur.ts';
import { RearLights, RearSignal } from './scene/rear-lights.ts';
import { Patter } from './scene/patter.ts';
import { Smoke } from './scene/smoke.ts';
import { Spray } from './scene/spray.ts';
import { dress } from './scene/surface.ts';
import { Sparks } from './scene/sparks.ts';
import { Debris, noseSwap, WHOLE_CAR, wreckOf, type Wreck } from './scene/wreck.ts';
import { Wear, type WearState } from './scene/wear.ts';
import { scenePath, type ScenePath } from './scene/path.ts';
import { peoplePlaces, type PeoplePlace } from './scene/people-places.ts';
import type { CrowdStand } from './scene/seats.ts';
import { buildVenue, loadVenue, type VenueImages, type World } from './scene/venue.ts';
import { SafetyCar, type SafetyCarAssets, type Signal } from './safety-car/safety-car.ts';
import { SafetyCarWheels } from './safety-car/wheels.ts';
import { Showroom } from './showroom.ts';
import { Studio } from './studio.ts';
import type { Audience } from './life/fans.ts';
import { Air } from './scene/air.ts';
import { lowShot, Mirror } from './scene/mirror.ts';
import { Shafts } from './scene/shafts.ts';
import { Life } from './life/index.ts';
import { Pace } from './life/pace.ts';
import type { SeenCar } from './life/pulse.ts';
import { NO_FACTS, type TracksideFacts } from './trackside/facts.ts';
import { planFor } from './trackside/places.ts';
import { Trackside, type DrsMarks } from './trackside/index.ts';
import { FloorContact } from './floor.ts';
import { Fluency } from './fluency.ts';
import { CROWD_REACH, density, DROPS, rebuilds, SHADOW_SIZE, SPRAY, type Graphics } from './graphics.ts';
import { Skids } from './trackside/skids.ts';
import { TEAM_LOOKS } from './teams.ts';
import { Suspension } from './suspension.ts';
import { WHEELS, WheelMotion } from './wheels.ts';
import type { Damage } from '../sim/damage.ts';
import type { Torn } from '../sim/burst.ts';
import { Broadcast, ON_BOARD, type Angle, type Shot as BroadcastShot } from './broadcast/angles.ts';
import { gridShot, trackShot, type IntroStage } from './broadcast/intro.ts';
import { Podium, type Winner } from './podium.ts';
import { CAMERAS } from './broadcast/cameras.data.ts';
import { RecordedMarks, type RecordedTrail } from './recorded-marks.ts';
import { slidesOf } from './slides.ts';
import { crashShot, SAFETY_FILM } from './accident-film.ts';
import { Rescue } from './rescue/index.ts';
import { serviceShot } from './rescue/shot.ts';
import { isSwitchedOff, type RescueClock } from './rescue/timeline.ts';
import { Ground } from './trackside/ground.ts';
import { clearOfWall } from './clear-wall.ts';
import { LooseWheel, wheelSpot } from './scene/loose-wheel.ts';
import type { CarState } from '../sim/types.ts';
import type { Tyres } from '../sim/tyres.ts';
import { COMPOUNDS, DRY_COMPOUNDS, isSlick, STEPS_PER_SECOND, type Tempo } from '../sim/params.ts';
import { SAFETY_CAR_ID } from '../sim/seen.ts';
import { pitLane, type PitLane } from '../sim/pit/lane.ts';
import { PIT } from '../sim/pit/params.ts';
import type { Compound, PitState } from '../sim/pit/state.ts';
import { CrewModels, type CrewSpot } from './pit/crew.ts';
import { filmShot, FILM_AFTER, type FilmShot } from './pit/film.ts';
import { crewScene, fitted, lifts } from './pit/moves.ts';
import { noseOn } from './pit/nose.ts';
import { boardText } from './pit/board.ts';
import { Garages } from './pit/garages.ts';
import { crewInput, served } from './pit/plan.ts';
import { inLane, type Spot } from './pit/where.ts';
import type { Scene } from '../audio/sound.ts';

/** Przy braku płynności ruchomi kibice zostają tylko w tej części zwykłej odległości. */
const FEWER_FANS = 0.35;

/** Położenie auta do narysowania, już wygładzone między krokami symulacji. */
export interface CarPose {
  readonly id: string;
  readonly distance: number;
  readonly lateral: number;
  readonly speed: number;
  readonly acceleration: number;
  /** Zapas baterii 0..1. Korzysta z niego tylko tylne światło: baterii rywala gra nigdzie nie pokazuje. */
  readonly energy: number;
  /** Zmiana położenia bocznego na metr drogi. */
  readonly slope: number;
  readonly tempo: Tempo;
  /** Obrót nadwozia po utracie panowania (rad), dodatni w prawo. */
  readonly yaw: number;
  /** Otwarte skrzydło DRS. */
  readonly drs: boolean;
  readonly spinning: boolean;
  /** Koło zablokowane przy hamowaniu (0 lewe przednie, 1 prawe przednie, -1 żadne) i stan opon, prosto z symulacji. */
  readonly locked: CarState['locked'];
  /** Tył wyraźnie ucieka przy dodawaniu gazu: w którą stronę, albo 0. */
  readonly slipping: -1 | 0 | 1;
  /** Koło z pękniętą oponą albo null i auto zabrane z toru. */
  readonly flat: number | null;
  readonly cleared: boolean;
  /** Praca służb przy tym aucie: czasy z decyzji dyrekcji i siła uderzenia. Null, gdy nikt się nim nie zajmuje. */
  readonly rescue: (RescueClock & { readonly hit: number }) | null;
  /** Scenariusz z wypadkiem: sekundy od utraty panowania i urwane koło z czasem od uderzenia. */
  readonly crash: number | null;
  readonly torn: (Torn & { readonly since: number }) | null;
  /** Uszkodzenia prosto z symulacji. */
  readonly damage: Damage;
  readonly tyres: Tyres;
  /** Auto w alei serwisowej: położenie i postój z symulacji oraz opony zdejmowane i zakładane. */
  readonly pit:
    | (Pick<PitState, 'u' | 'w' | 'slope' | 'phase' | 'box' | 'stop' | 'holdFor' | 'wing'> & {
        readonly old: Compound;
        readonly fresh: Compound | null;
      })
    | null;
  /** Sekundy od powrotu z alei na tor. */
  readonly sinceLane: number | null;
  /** Krok wyścigu razem z ułamkiem klatki. */
  readonly step: number;
}

/** Safety Car na torze albo na swoim miejscu w alei. */
export interface SafetyCarPose extends CarPose {
  /** Stoi zaparkowany i nie bierze udziału w wyścigu: nie ma podpisu i kamera go nie szuka. */
  readonly parked: boolean;
  readonly signal: Signal;
  /** Czas wyścigu (s): od niego zależy rytm świateł, więc u każdego gracza jest taki sam. */
  readonly time: number;
}

interface CarObject {
  model: CarModel;
  wheels: WheelMotion;
  ride: Suspension;
  readonly floor: FloorContact;
  readonly signal: RearSignal;
  pose: CarPose | null;
}
/** Podpis auta: tabliczka, a z daleka także kropka z linią. */
interface Label {
  tag: HTMLElement;
  link: SVGLineElement;
  dot: SVGCircleElement;
  /** Wygładzone odsunięcie podpisu od auta. */
  shift: { x: number; y: number } | null;
}

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Od tylu pikseli długości bolidu na ekranie wystarcza lekki model. Zapas chroni przed mruganiem na granicy. */
const FAR_BELOW = 70;
const RACE_ABOVE = 80;
/** Od tylu pikseli długości oglądany bolid dostaje wersję na zbliżenia: w garażu, przy postoju i po przybliżeniu. */
const CLOSE_ABOVE = 520;
const CLOSE_BELOW = 450;
const CAR_LENGTH = 5.4;
/** Tyle efektów zostaje, gdy gracz wybierze ich mniej. */
const SPARING = 0.4;
/** Koła stojącego auta. */
const FLAT_ROAD = [0, 0, 0, 0];
const STILL = { y: 0, pitch: 0, roll: 0 };
const PARKED = { angle: [0, 0, 0, 0], steer: [0, 0], blur: [0, 0, 0, 0] };
/** Tylne światło względem środka auta (m). */
const REAR_LAMP = { x: -2.75, y: 0.42 };
/** Lampy na bocznych płytach tylnego skrzydła. */
const WING_LAMPS = { x: -2.75, y: 0.86, z: 0.56 };
/** Średnica poświaty (m). */
const GLOW = { middle: 2.3, side: 1.3 };
/** Tyle metrów od środka obrazu auto jeszcze rozpryskuje wodę: dalej i tak jej nie widać. */
const SPRAY_WITHIN = 150;
/** Dalej od środka obrazu (m) dymu i iskier i tak nie widać, więc zostawiają miejsce bliższym. */
const PARTICLES_WITHIN = 320;
const SVG = 'http://www.w3.org/2000/svg';

export class GraphicsUnavailable extends Error {}

export class RaceView {
  rig!: CameraRig;
  path!: ScenePath;
  /** Wolny od paneli fragment ekranu, w którym ma być widoczny cel kamery. */
  free: Rect = { x: 0, y: 0, w: 1, h: 1 };
  /** Rozdzielczość i rozmycie dopasowane do tego, na ile komputer nadąża. */
  readonly fluency = new Fluency();
  graphics: Graphics;
  /** Czy pokazywać filmowe ujęcia postoju zamiast widoku z góry. */
  film = true;
  /** Kamera transmisyjna wybrana przez gracza albo reżysera. Gdy nie ma dobrego widoku, zostaje śmigłowiec. */
  angle: Angle = 'heli';
  /** Kamera, z której naprawdę pochodzi ostatni obraz. */
  shown: Angle = 'heli';
  private broadcast!: Broadcast;
  /** Trwająca prezentacja przed startem i pole startowe, które właśnie widać (licząc od 0). */
  intro: IntroStage | null = null;
  introCar = 0;
  private podium: Podium | null = null;
  /** Ślady z taśmy powtórki albo null, gdy na ekranie jest trwający wyścig, i jego własne ślady na ten czas. */
  private recorded: { readonly marks: RecordedMarks; readonly live: WearState } | null = null;
  private lane: PitLane | null = null;
  /** Czy ten wyścig ma scenariusz z wypadkiem i jego ujęciami. */
  staged = false;
  private readonly loose: LooseWheel;
  /** Sekundy od ruszenia Safety Cara albo null, gdy stoi na swoim miejscu. */
  private safetyOut: number | null = null;
  /** Skąd słychać scenę podczas ujęcia filmowego: odległość kamery i kierunek patrzenia. */
  private ear: { dist: number; head: number } | null = null;
  /** Czy ujęcie z wypadku pokazuje teraz ruszający Safety Car. */
  private safetyFilmed = false;
  private readonly crews: CrewModels;
  private readonly garages = new Garages();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1.6, 1, 5000);
  private readonly ring: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly smoke = new Smoke();
  private readonly rain = new Rain();
  private readonly patter = new Patter();
  private readonly spray = new Spray();
  private readonly rearLights = new RearLights();
  private readonly blur = new MotionBlur();
  /** Długość smugi (m), wygładzona. */
  private streak = 0;
  /** Wybór gracza w ustawieniach. */
  private blurOn = true;
  /** Nowa scena: rzeczy, które w wyścigu pojawiają się później, trzeba raz narysować zawczasu. */
  private cold = true;
  private mood: Mood = DAY;
  /** Zmienna pogoda w tej klatce. */
  private sky: SkyView | null = null;
  /** Ile ze światła i barw ulewy ma teraz scena (0..1), i wartość, dla której ostatnio je przeliczono. */
  private gloom = 0;
  private dressed = -1;
  /** Światła garaży, stałe dla toru, i czerwone lampy aut z tej klatki. */
  private floods: readonly Flood[] = [];
  private reds: RedLight[] = [];
  /** Zegar mrugania i kropel (s): biegnie także przed startem. */
  private clock = 0;
  private sprayTime = 0;
  private readonly sparks = new Sparks();
  private readonly debris = new Debris();
  private readonly rescue = new Rescue();
  /** Rozbite auta z tej klatki: prawdziwe miejsce i miejsce na obrazie, także już zabrane, bo służby jeszcze wracają. */
  private wrecks: ReadonlyArray<{ readonly pose: CarPose; readonly shown: number }> = [];
  private readonly skids = new Skids();
  private readonly wear = new Wear();
  private trackside: Trackside | null = null;
  /** Kibice, wiatr i ludzie przy torze. Powstaje razem z otoczeniem, bo siada na jego trybunach. */
  private life: Life | null = null;
  private readonly pace = new Pace();
  private readonly air = new Air();
  private readonly shafts = new Shafts();
  private readonly mirror = new Mirror();
  private readonly eye = new Eye();
  /** O ile oko w tunelu rozjaśnia obraz. */
  private open = 1;
  private facts: TracksideFacts = NO_FACTS;
  /** Gracz prosi system o spokojny obraz: panele świecą stale, a flagi nie powiewają. */
  private readonly quiet = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  /** To samo wybrane w ustawieniach gry. */
  calm = false;
  /** Mniej kropel, mgły wodnej, dymu i iskier. */
  private sparing = false;
  private readonly tags: HTMLElement;
  private readonly links: SVGSVGElement;
  private cornerTags: Array<{ el: HTMLElement; s: number }> = [];
  private track!: Track;
  private images!: VenueImages;
  private marks: readonly DrsMarks[] = [];
  private playerId: string;
  private cars = new Map<string, CarObject>();
  private labels = new Map<string, Label>();
  private readonly safetyCar: SafetyCar;
  private readonly safetyWheels = new SafetyCarWheels();
  /** Miejsce Safety Cara w alei z poprzedniej klatki i wygładzona klapa jego skrzydła. */
  private safetyBefore = { u: null as number | null, flap: 0 };
  private world: World | null = null;
  private size = { w: 1, h: 1 };
  private carScale = 1.12;
  private duel = { x: 0, z: 0 };
  private duelOf = '';
  private detail: Exclude<Detail, 'close'> = 'race';
  /** Czy kamera jest tak blisko oglądanego auta, że widać różnicę między wersją wyścigową a dokładną. */
  private closeUp = false;
  /** Jedyne auto, które ma teraz wersję na zbliżenia. */
  private watched: string | null = null;
  /** Oglądanie bolidu z bliska, gdy gracz wybiera jego wygląd. Hala powstaje przy pierwszym wejściu. */
  readonly showroom = new Showroom();
  private hall: Studio | null = null;
  private readonly assets: CarAssets;
  private readonly painter: LiveryPainter;

  constructor(
    canvas: HTMLCanvasElement,
    tags: HTMLElement,
    drivers: readonly Driver[],
    playerId: string,
    graphics: Graphics,
    assets: CarAssets,
    safetyCar: SafetyCarAssets,
  ) {
    this.assets = assets;
    this.playerId = playerId;
    this.graphics = graphics;
    this.tags = tags;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch (e) {
      throw new GraphicsUnavailable(String(e));
    }
    this.renderer.toneMapping = THREE.CustomToneMapping;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.painter = new LiveryPainter(this.renderer);
    this.links = document.createElementNS(SVG, 'svg');
    tags.append(this.links);
    this.ring = this.makeRing();
    this.crews = new CrewModels(assets.wheels);
    this.loose = new LooseWheel(assets.loose);
    this.scene.add(this.loose.g);
    this.scene.add(this.ring, this.smoke.points, this.sparks.mesh, this.debris.mesh, this.crews.group, this.skids.mesh);
    this.scene.add(this.garages.group, this.rescue.group);
    this.scene.add(this.rain.mesh, this.patter.mesh, this.spray.mesh, this.rearLights.points);
    // te rzeczy rysują się po rozmyciu, a bez niego razem z resztą
    for (const o of [this.ring, this.rain.mesh, this.rearLights.points]) o.layers.set(OVER_BLUR);
    this.camera.layers.enable(OVER_BLUR);
    this.renderer.info.autoReset = false;
    for (const d of drivers) this.addCar(d);
    this.safetyCar = new SafetyCar(safetyCar, graphics.models ? 2048 : 1024);
    this.safetyCar.g.rotation.order = 'YZX';
    this.safetyCar.g.visible = false;
    keepSharp(this.safetyCar.g);
    this.scene.add(this.safetyCar.g);
    this.addLabel(SAFETY_CAR_ID, 'SC', '', 'safety');
  }

  /** Kamera toru albo null, zanim stanie pierwszy tor. */
  get cameraRig(): CameraRig | null {
    return this.rig ?? null;
  }
  private get still(): boolean {
    return this.calm || !!this.quiet?.matches;
  }

  get trackId(): string | null {
    return this.track?.id ?? null;
  }

  /** Czy na ekranie stoi już ten tor w takim świetle i pogodzie. */
  shows(track: Track, mood: Mood): boolean {
    // długość wyścigu zmienia tylko zużycie opon, a tablice z geometrią zostają wspólne
    return this.track?.x === track.x && sameMood(this.mood, mood);
  }

  /** Stawia inny tor. Odczyt obrazów trwa chwilę, dlatego poprzedni tor znika dopiero, gdy wszystko jest gotowe. */
  async setTrack(track: Track, mood: Mood, current: () => boolean): Promise<boolean> {
    if (this.shows(track, mood)) return true;
    const path = scenePath(track);
    const images = await loadVenue(path);
    if (!current()) return false;
    this.clearTrack();
    this.track = track;
    this.mood = mood;
    this.path = path;
    this.lane = pitLane(track);
    this.images = images;
    const { shot, zoom } = this.rig ?? { shot: 'own', zoom: null };
    this.rig = new CameraRig(path);
    this.rig.setShot(shot);
    if (zoom) Object.assign(this.rig.zoom, zoom);
    this.broadcast = new Broadcast(path.len, CAMERAS[track.id]);
    this.wear.setTrack(path, (s) => halfAt(track, s));
    this.buildScene();
    this.garages.setLane(path, this.lane, this.world!.G);
    this.crews.setLane(path, this.lane);
    this.light([this.crews.group, this.garages.group]);
    // znaki, panele i ekrany omijają bandy, więc powstają po otoczeniu
    this.trackside = new Trackside(path, track, this.lane);
    this.trackside.setDrs(this.marks);
    this.trackside.setNight(mood.night);
    this.scene.add(this.trackside.group);
    this.light([this.trackside.group]);
    this.rescue.setTrack(track, new Ground(path, track, this.lane), planFor(track), this.trackside.list.objects);
    this.rescue.light(this.world!.envI);
    this.cornerTags = track.corners.map((c) => {
      const el = document.createElement('div');
      el.className = 'corner';
      el.textContent = c.name;
      this.tags.append(el);
      return { el, s: c.s };
    });
    return true;
  }

  /** Zapomina tor, więc następny wyścig zbuduje swój od nowa. Po teście komputera, który zostawia po sobie obcy tor. */
  forget(): void {
    this.clearTrack();
    if (this.world) this.scene.remove(this.world.G);
    this.world?.dispose();
    this.world = null;
    (this as unknown as { track: Track | undefined }).track = undefined;
  }
  /** Czeka, aż karta skończy narysowaną klatkę. Tylko do pomiarów, bo zwykła gra nigdy na kartę nie czeka. */
  finish(): void {
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  private clearTrack(): void {
    if (!this.track) return;
    if (this.trackside) this.scene.remove(this.trackside.group);
    this.trackside?.dispose();
    this.trackside = null;
    this.endLife();
    this.facts = NO_FACTS;
    for (const { el } of this.cornerTags) el.remove();
    this.smoke.clear();
    this.sparks.clear();
    this.debris.clear();
    this.skids.clear();
    this.wear.clear();
    this.spray.clear();
  }

  /** Ludzie przy torze po zbudowaniu otoczenia, razem z rzędami trybun: do narzędzi i żywego otoczenia. */
  people(): { places: PeoplePlace[]; stands: readonly CrowdStand[]; audience: readonly Audience[] } {
    const { track, path, life } = this;
    return { places: peoplePlaces(track, path), stands: path.stands ?? [], audience: life?.crowd.audience ?? [] };
  }

  get stats(): { calls: number; triangles: number; pixelRatio: number } {
    const { calls, triangles } = this.renderer.info.render;
    return { calls, triangles, pixelRatio: this.renderer.getPixelRatio() };
  }

  /** Co naprawdę działa w tej chwili, po decyzjach profilu i automatu płynności: dla panelu deweloperskiego. */
  get working(): string {
    const { shadows, world, surface, weather } = this.graphics;
    const { calls, triangles, pixelRatio } = this.stats;
    const on = (v: boolean): string => (v ? 'tak' : 'nie');
    return [
      `skala obrazu ${Math.round(pixelRatio * 100)}% (automat ${Math.round(this.fluency.scale * 100)}%)`,
      `cienie ${SHADOW_SIZE[shadows]} px, otoczenie ${world}, faktury ${on(surface > 0)}`,
      `rozmycie ${on(this.blurs)}, ozdoby ${on(this.fluency.decor)}, odbicia lamp ${on(MOOD.uShine.value > 0)}`,
      `krople i mgła ${this.mood.rain ? DROPS[weather] + SPRAY[weather] : 0}`,
      `${calls} wywołań, ${Math.round(triangles / 1000)} tys. trójkątów`,
    ].join('\n');
  }

  /** Nowe ustawienia grafiki. Tor buduje się od nowa tylko wtedy, gdy zmieniły się cienie albo otoczenie. */
  setGraphics(g: Graphics): void {
    const before = this.graphics;
    this.graphics = g;
    this.fluency.reset();
    if (this.track) {
      if (rebuilds(before, g)) this.buildScene();
      else if (before.weather !== g.weather) this.setDrops();
    }
    this.resize(this.size.w, this.size.h);
  }

  /** Po utracie karty graficznej (uśpienie, nowy sterownik) three.js wraca sam, ale malowania i odbicia trzeba zrobić od nowa. */
  restore(): void {
    this.hall?.dispose();
    this.hall = null;
    if (this.track) this.buildScene();
    for (const { model } of this.cars.values()) model.restore();
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.renderer.setPixelRatio(density(this.graphics, window.devicePixelRatio, this.fluency.scale));
    this.renderer.setSize(w, h, false);
  }

  /** Dopasowuje rozdzielczość obrazu 3D (nie paneli) do płynności: w dół, gdy jej brakuje, i z powrotem, gdy wraca. */
  adapt(frameMs: number): void {
    const { crowd, shine } = this.graphics;
    if (this.fluency.frame(frameMs, this.streak > 0, crowd > 0 || shine > 0)) this.resize(this.size.w, this.size.h);
  }

  /** dt: czas obrazu, raceDt: czas, który w tej klatce minął w wyścigu (dym płynie z wyścigiem). */
  render(
    racing: readonly CarPose[],
    safetyCar: SafetyCarPose | null,
    followId: string,
    dt: number,
    raceDt: number,
    snap = false,
  ): void {
    const world = this.world;
    const free = racing.map((p) =>
      p.spinning && !p.pit ? { ...p, lateral: clearOfWall(this.track, p, this.carScale) } : p,
    );
    const all = safetyCar && !safetyCar.parked ? [...free, safetyCar] : free;
    const followed = all.find((p) => p.id === followId) ?? all[0];
    // auto zabrane przez służby znika w całości: bolid, koło, podpis, pierścień i miejsce, którego szuka kamera
    const poses = stillThere(all);
    this.wrecks = racing.flatMap((p, i) => (p.rescue && !p.pit ? [{ pose: p, shown: free[i]!.lateral }] : []));
    if (!world || !followed) return;
    this.clock += dt;
    MOOD.uRainT.value = this.clock % 1800;
    MOOD.uShine.value = this.graphics.shine && this.fluency.decor ? 1 : 0;
    dress(this.graphics.surface > 0);
    if (snap) {
      this.smoke.clear();
      this.sparks.clear();
      this.debris.clear();
      this.skids.clear();
      this.spray.clear();
    }
    this.sprayTime = raceDt;
    this.safetyOut = !safetyCar || safetyCar.parked ? null : (this.safetyOut ?? 0) + raceDt;
    const accident = this.accident(poses, safetyCar, followed);
    this.safetyFilmed = accident !== null && accident === safetyCar;
    const { intro } = this;
    const film = !intro && this.rig.shot === 'own' && followed !== safetyCar;
    const filmed = !film || accident ? null : this.filmed(poses, followed);
    const angle = accident || filmed || !film || (followed.pit && this.angle !== 'board') ? 'heli' : this.angle;
    this.placeCars(
      poses,
      dt,
      raceDt,
      accident !== null || intro?.stage === 'grid' || angle === 'side' || angle === 'board',
      snap,
    );
    this.placeSafetyCar(safetyCar, dt, snap);
    if (this.cold) this.prepare(world, followed);
    const target = this.cameraTarget(poses, followed, dt, snap);
    let c = this.rig.update(target, this.free, this.size, dt, snap);
    this.ring.visible = poses.some((p) => p.id === this.playerId);
    world.animate?.(dt);
    this.ear = null;
    this.shown = 'heli';
    const { x, y, z } = this.where(followed);
    if (accident) c = this.applyAccident(accident);
    else if (filmed) c = this.applyFilm(filmed, followed);
    else if (intro) c = this.applyIntro(intro, racing);
    else c = this.applyAngle(angle, c, poses, followed, dt, snap);
    // w mieście budynki rozstępują się tam, gdzie zasłaniałyby walkę; kamera przy ziemi ma je widzieć w całości
    const shown = this.shown as Angle;
    const low = shown === 'side' || shown === 'board';
    world.uncover?.(x, y + 0.6, z, low ? 0 : this.uncovered(c.dist) * (shown === 'air' ? 0.6 : 1));
    const plain = low || intro !== null;
    if (filmed || accident || plain) this.ring.visible = false;
    this.placeCrews(poses, c);
    this.showBoard(followed);
    this.chooseDetail(c, followed);
    // ludzie, flagi i wiatr żyją czasem symulacji, więc pauza zatrzymuje wszystko naraz
    const time = this.pace.now(followed.step / STEPS_PER_SECOND, dt, this.facts.phase === 'finished');
    const cars = this.seenCars(poses);
    this.trackside?.update(this.facts, c, dt, {
      time,
      cars,
      calm: this.still,
      screenEvery: this.graphics.world ? 0.25 : 0.5,
      camera: this.camera,
    });
    this.enliven(time, cars);
    this.air.update(time, this.camera);
    this.shafts.update(this.mood);
    const under = followed.pit ? 0 : underRoof(this.track, followed.distance);
    this.open = this.eye.update(under, this.mood, dt, snap, FX.eye.value);
    this.changeSky(world);
    this.lightAndLine(c, world);
    // w przybliżeniu z pobocza kłęby dymu i iskry są większe tak samo jak auta
    const wide = low ? this.camera.fov : FOV;
    const pixels = (this.size.h * this.renderer.getPixelRatio()) / 2 / Math.tan((wide * Math.PI) / 360);
    this.smoke.update(raceDt, pixels);
    const ratio = this.renderer.getPixelRatio();
    this.sparks.update(raceDt, pixels, this.size.w * ratio, this.size.h * ratio);
    this.debris.update(raceDt);
    this.wear.update(raceDt);
    this.weather(c, world, raceDt, pixels, followed);
    this.renderer.info.reset();
    this.draw(followed, accident !== null || intro !== null || this.shown !== 'heli', dt, snap, time);
    this.tags.classList.toggle('off', !!filmed || !!accident || plain);
    if (!filmed && !accident && !plain) this.drawTags(poses, followId, c, dt);
  }

  /** Auta widziane z trybun i zza band, bez zabranych z toru. */
  private seenCars(poses: readonly CarPose[]): SeenCar[] {
    const over = new Set(this.facts.order.filter((e) => e.finished).map((e) => e.id));
    return poses
      .filter((p) => p.id !== SAFETY_CAR_ID)
      .map((p) => {
        const { x, z } = this.where(p);
        const racing = !p.pit && !p.spinning && p.crash === null && !over.has(p.id);
        return { id: p.id, x, z, distance: p.distance, racing, onTrack: !p.pit };
      });
  }

  /** Publiczność, wiatr i ludzie przy torze: z położeń aut na obrazie, faktów o wyścigu i czasu symulacji. */
  private enliven(time: number, cars: readonly SeenCar[]): void {
    this.life?.update({
      time,
      cars,
      facts: this.facts.crowd,
      calm: this.still,
      eye: this.camera.position,
      pixels: (this.size.h * this.renderer.getPixelRatio()) / 2 / Math.tan((FOV * Math.PI) / 360),
      part: CROWD_REACH[this.graphics.crowd] * (this.fluency.decor ? 1 : FEWER_FANS),
    });
  }

  /**
   * Karta graficzna przygotowuje program i bryłę dopiero przy pierwszym rysowaniu, a obraz na to czeka. Dlatego pierwsza
   * klatka nowego toru, jeszcze pod napisem o budowaniu, rysuje raz to, co zatrzymywało obraz w trakcie wyścigu: cały
   * tor z góry, ekipy w alei, Safety Cara, bolid gracza w wersji na zbliżenia, wodę spod kół, dym i rozmycie. Dalsza
   * część klatki ustawia wszystko od nowa.
   */
  private prepare(world: World, followed: CarPose): void {
    this.cold = false;
    const c = this.rig.whole(this.free, this.size);
    this.applyCamera(c);
    this.lightAndLine(c, world);
    const later: THREE.Object3D[] = [this.smoke.points, this.sparks.mesh, this.debris.mesh, this.rearLights.points];
    if (this.mood.rain) later.push(this.spray.mesh, this.patter.mesh);
    if (this.mood.changing) later.push(this.spray.mesh, this.patter.mesh, this.rain.mesh);
    const { x, y, z } = this.where(followed);
    this.rescue.showAll({ x, y, z });
    const before = later.map((o) => o.visible);
    for (const o of later) o.visible = true;
    for (const { model } of this.cars.values()) model.show('far');
    if (this.closeUps) this.showCloseUp(followed.id);
    if (this.safetyCar.g.visible) this.safetyCar.showAll();
    // w ulewie w alei leżą tylko opony W, na sucho wszystkie slicki, a przy zmiennej pogodzie każde
    const { rain, changing } = this.mood;
    if (this.lane) this.crews.showAll(c, changing ? COMPOUNDS : rain ? ['W'] : DRY_COMPOUNDS);
    // wszystkie programy naraz: karta składa je równolegle, a nie po jednym na każdą nową rzecz
    this.renderer.compile(this.scene, this.camera);
    if (this.blurs) this.blur.render(this.renderer, this.scene, this.camera, { y: c.y, tx: 1, tz: 0, metres: 1 });
    else this.renderer.render(this.scene, this.camera);
    later.forEach((o, i) => (o.visible = before[i]!));
  }

  /** Czy obraz może się teraz rozmywać: jakość, wybór gracza, zapas mocy i prośba systemu o spokojny obraz. */
  private get blurs(): boolean {
    return this.graphics.blur > 0 && this.blurOn && this.fluency.blur && !this.quiet?.matches;
  }

  /** Rysuje klatkę. Otoczenie rozmywa się tylko wtedy, gdy kamera jedzie z autem i nikt nie prosił o spokojny obraz. */
  private draw(followed: CarPose, still: boolean, dt: number, snap: boolean, time: number): void {
    this.trackside?.broadcast(this.renderer, this.scene, this.camera, dt, [this.ring]);
    const able = this.blurs;
    const rides = able && !still && !followed.pit && this.rig.shot === 'own';
    const wanted = rides ? streak(followed.speed) : 0;
    this.streak += (wanted - this.streak) * (snap || this.shown !== 'heli' ? 1 : 1 - Math.exp(-6 * dt));
    const { y, tx, tz } = this.where(followed);
    this.mirror.update(this.renderer, this.scene, this.camera, y);
    const { night, rain } = this.mood;
    const clear = night || rain ? 0 : 1 - this.gloom;
    const heat = able && this.fluency.decor && clear > 0 ? clear * FX.heat.value * lowShot(this.camera) : 0;
    if (!able || (this.streak < 0.03 && heat < 0.01)) this.renderer.render(this.scene, this.camera);
    else {
      const motion = { y, tx, tz, metres: this.streak, heat: [heat, time % 600] as const };
      this.blur.render(this.renderer, this.scene, this.camera, motion, this.life?.crowd.veil);
    }
  }

  /** Pogoda tej klatki prosto z wyścigu albo null, gdy jest stała. */
  setSky(sky: SkyView | null): void {
    this.sky = this.mood.changing ? sky : null;
  }
  /** Zmienna pogoda: chmury gaszą słońce, a deszcz dokłada mgłę. Barwy zmieniają się o niewidoczny krok, a nie co klatkę. */
  private changeSky(world: World): void {
    const { sky } = this;
    if (!sky) {
      this.gloom = 0;
      return;
    }
    pourWater(sky);
    this.life?.setRain(sky.rain);
    this.gloom = 0.6 * smooth(0.45, 1, sky.cloud) + 0.4 * smooth(0, 0.6, sky.rain);
    if (Math.abs(this.gloom - this.dressed) < 0.004) return;
    this.dressed = this.gloom;
    world.adapt(this.gloom);
    const { sky: colors, sunDir, fog, sunColor: sun } = world.th;
    this.air.adapt(this.gloom, { sky: colors, sunDir, fog, sun }, { ...world.wet, sun: world.wet.sunColor });
    const tint = new THREE.Color(fog).lerp(new THREE.Color(world.wet.fog), this.gloom);
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(tint);
    const misty = sky.rain > 0.1;
    setContactLight({ night: this.mood.night, rain: misty });
    this.smoke.points.layers.set(misty ? 0 : OVER_BLUR);
  }

  /** Deszcz, woda spod kół i światła najbliższe temu, na co patrzy kamera. */
  private weather(c: CameraState, world: World, raceDt: number, pixels: number, followed: CarPose): void {
    const { night, rain } = this.mood;
    this.rearLights.end(pixels, this.size.h * this.renderer.getPixelRatio(), this.carScale);
    const { sky } = this;
    if (!night && !rain && !sky) return;
    pickLights(this.floods, this.reds, c.x, c.z, smooth(420, 900, c.dist));
    if (!rain && !sky) return;
    if (sky) {
      // opad nad oglądanym miejscem: front przechodzi przez tor, więc nie wszędzie pada tak samo
      const here = sky.water.rainAt(followed.distance);
      this.rain.fall(here);
      this.patter.part = here;
    }
    const eye = this.camera.position;
    const away = eye.distanceTo(new THREE.Vector3(c.x, c.y, c.z));
    // przy ujęciu z ziemi deszcz otacza kamerę, a z góry wypełnia drogę między nią a torem
    const low = eye.y - c.y < 12;
    this.spray.update(raceDt, c.dist, low);
    // na telefonie trzymanym pionowo widać wąski pas, więc węższa bryła daje tam tyle samo kropel na obraz
    const slim = Math.min(1, 0.35 + (0.65 * this.size.w) / this.size.h);
    const wide = low ? 50 : Math.max(46, away * 1.35 * slim);
    const high = low ? 16 : (eye.y - c.y) * 1.05 + 4;
    const centre = low
      ? new THREE.Vector3((eye.x + c.x) / 2, c.y + 6, (eye.z + c.z) / 2)
      : new THREE.Vector3(c.x * 0.7 + eye.x * 0.3, c.y + high / 2 - 1, c.z * 0.7 + eye.z * 0.3);
    const roofs = this.roofs(world, c);
    this.rain.update(
      {
        ...{ centre, size: new THREE.Vector3(wide, high, wide), dist: low ? 20 : away },
        pixels: [
          pixels * Math.tan((this.camera.fov * Math.PI) / 360),
          this.size.w * this.renderer.getPixelRatio(),
          this.renderer.getPixelRatio(),
        ],
      },
      this.clock,
      roofs,
    );
    const a = this.path.at(followed.distance - 7);
    const b = this.path.at(followed.distance + 7);
    const run = (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1;
    const rise = (b.y - a.y) / run;
    const at = this.where(followed);
    this.patter.update(
      {
        road: [
          at.tx,
          at.tz,
          followed.pit ? 0 : followed.lateral,
          sample(this.track, this.track.curvature, followed.distance),
        ],
        half: halfAt(this.track, followed.distance) + (followed.pit ? 30 : -0.2),
        ...{ at, slope: [(b.x - a.x) * rise, (b.z - a.z) * rise], dist: away },
        screen: [this.size.w * this.renderer.getPixelRatio(), this.size.h * this.renderer.getPixelRatio()],
      },
      this.clock,
      roofs,
    );
  }

  /** Odcinki tunelu najbliższe kamerze: tam deszcz nie pada. */
  private roofs({ tunnel }: World, c: CameraState): Array<readonly [number, number, number]> {
    if (!tunnel) return [];
    const all: Array<readonly [number, number, number]> = [];
    for (let s = tunnel[0] + 7; s < tunnel[1] - 5; s += 9) {
      const p = this.path.at(s, 0);
      all.push([p.x, p.z, 9.5]);
    }
    const far = ([x, z]: readonly [number, number, number]): number => Math.hypot(x - c.x, z - c.z);
    return all.sort((a, b) => far(a) - far(b)).slice(0, 12);
  }

  /** Ile wody jest pod kołami: w tunelu tylko tyle, ile auta wniosły na pierwsze metry. */
  private waterAt({ distance, lateral, pit }: CarPose): number {
    const { sky } = this;
    if (sky) return pit ? sky.water.side[0]! : sky.water.at(distance, lateral);
    if (!this.mood.rain) return 0;
    return pit ? 1 : soaked(this.track, distance);
  }

  /** Miejsce auta w świecie: na torze albo w alei serwisowej. */
  private where({ pit, distance, lateral }: CarPose): Spot {
    return pit && this.lane ? inLane(this.path, this.lane, pit.u, pit.w) : this.path.at(distance, lateral);
  }

  /** Pochylenie drogi pod autem, z punktów o half metrów przed nim i za nim. */
  private climb({ pit, distance }: Pick<CarPose, 'pit' | 'distance'>, half: number): number {
    const y = (m: number): number =>
      pit && this.lane ? inLane(this.path, this.lane, pit.u + m, pit.w).y : this.path.at(distance + m).y;
    return Math.atan((y(half) - y(-half)) / (2 * half));
  }

  /** Ujęcie postoju dla obserwowanego auta albo null, gdy zostaje widok z góry. */
  private filmed(poses: readonly CarPose[], car: CarPose): FilmShot | null {
    const { lane } = this;
    if (!this.film || !lane || !this.path.cfg.film) return null;
    const along = car.pit?.u ?? null;
    if (along === null && (car.sinceLane === null || car.sinceLane > FILM_AFTER)) return null;
    let rival: number | null = null;
    const { length } = this.track;
    for (const p of poses) {
      if (p === car || (p.pit && p.pit.u < lane.limitTo)) continue;
      const gap = mod(p.distance - car.distance + length / 2, length) - length / 2;
      if (rival === null || Math.abs(gap) < Math.abs(rival)) rival = gap;
    }
    const release = car.pit?.stop?.release ?? null;
    return filmShot(
      lane,
      {
        u: along ?? lane.leave,
        phase: car.pit?.phase ?? 'out',
        sinceRelease: car.pit && release !== null ? (car.step - release) / STEPS_PER_SECOND : null,
        rival,
        ...{ stop: car.pit?.stop ?? null, step: car.step, waiting: !!car.pit?.holdFor },
      },
      lane.stalls[car.pit?.box ?? 0]!,
    );
  }

  /** Ustawia kamerę filmową. Zwraca jej odpowiednik z góry, od którego zależą cienie i wybór modelu. */
  private applyFilm({ eye, look, on, fov }: FilmShot, car: CarPose): CameraState {
    const lane = this.lane!;
    const base = on === 'stall' ? inLane(this.path, lane, lane.stalls[car.pit!.box]!, PIT.stall) : this.where(car);
    const point = ([ahead, up, side]: FilmShot['eye']): THREE.Vector3 => {
      const { pit } = car;
      if (on === 'car' && pit && pit.u + ahead > 0 && pit.u + ahead < lane.n - 1) {
        // kamera jedzie po alei, a nie po prostej za autem: w łuku nie wchodzi w mur ani w garaże
        const p = inLane(this.path, lane, pit.u + ahead, clamp(pit.w + side, -2, PIT.stall + 1.5));
        return new THREE.Vector3(p.x, p.y + up, p.z);
      }
      return new THREE.Vector3(
        base.x + base.tx * ahead - base.tz * side * lane.garages,
        base.y + up,
        base.z + base.tz * ahead + base.tx * side * lane.garages,
      );
    };
    const cam = this.camera;
    cam.up.set(0, 1, 0);
    const [from, to] = [point(eye), point(look)];
    cam.position.copy(from);
    cam.lookAt(to);
    this.ear = { dist: from.distanceTo(to), head: Math.atan2(to.z - from.z, to.x - from.x) };
    // w wąskim kadrze telefonu auto mieści się w szerokości obrazu dopiero przy większym kącie
    const narrow = clamp((1.5 * this.size.h) / this.size.w, 1, 1.7);
    cam.fov = Math.min(78, fov * narrow);
    cam.near = 0.3;
    cam.far = 1400;
    this.project();
    return { ...this.rig.state, x: base.x, y: base.y, z: base.z, dist: 40 };
  }

  /** Ustawia kamerę transmisyjną. Bez dobrego widoku zostaje śmigłowiec, więc obraz nigdy nie znika za ścianą. */
  private applyAngle(
    angle: Angle,
    heli: CameraState,
    poses: readonly CarPose[],
    followed: CarPose,
    dt: number,
    snap: boolean,
  ): CameraState {
    const at = (p: CarPose) => ({ ...this.where(p), s: p.distance });
    if (angle === 'air') {
      const c = this.broadcast.air(heli, followed.distance, dt, snap);
      if (c) {
        this.shown = 'air';
        this.applyCamera(c);
        return c;
      }
    }
    let shot: BroadcastShot | null = null;
    if (angle === 'side' && followed.rescue) {
      const indoors = underRoof(this.track, followed.distance) > 0;
      shot = serviceShot(this.path, followed, { indoors, zoom: this.broadcast.zoom });
    } else if (angle === 'side') {
      const others = poses.filter((p) => p !== followed && !p.pit).map(at);
      shot = this.broadcast.side(at(followed), others, this.free.w / this.size.h, dt, snap);
    } else if (angle === 'board') shot = this.onBoard(followed.id);
    if (!shot) {
      this.applyCamera(heli);
      return heli;
    }
    this.shown = angle;
    // w wąskim kadrze telefonu z kokpitu widać tor dopiero przy większym kącie
    const narrow = angle === 'board' ? clamp((1.5 * this.size.h) / this.size.w, 1, 1.4) : 1;
    const [eye, look] = [new THREE.Vector3(...shot.eye), new THREE.Vector3(...shot.look)];
    const c = this.aimAt(eye, look, Math.min(78, shot.fov * narrow), shot.near, followed);
    if (angle === 'board') this.ear!.dist = 3;
    return c;
  }
  /** Kamera nad głową kierowcy jedzie razem z bolidem, także w obrocie i na stromym podjeździe. */
  private onBoard(id: string): BroadcastShot | null {
    const car = this.cars.get(id);
    if (!car?.model.g.visible) return null;
    const point = ([ahead, up]: readonly [number, number]): readonly [number, number, number] => {
      const p = car.model.g.localToWorld(new THREE.Vector3(ahead, up, 0));
      return [p.x, p.y, p.z];
    };
    return { eye: point(ON_BOARD.eye), look: point(ON_BOARD.look), fov: ON_BOARD.fov, near: ON_BOARD.near };
  }

  /** Prezentacja: cały tor ze śmigłowca, a potem przejazd wzdłuż aut na polach. */
  private applyIntro({ stage, k }: IntroStage, cars: readonly CarPose[]): CameraState {
    if (stage === 'track') {
      const c = trackShot(this.rig.whole({ x: 0, y: 0, ...this.size }, this.size), k);
      this.applyCamera(c);
      return c;
    }
    const order = [...cars].sort((a, b) => b.distance - a.distance);
    const { length } = this.track;
    const shot = gridShot(
      order.map((p) => p.distance),
      halfAt(this.track, 0),
      length,
      k,
    );
    this.introCar = shot.car;
    const at = ([s, lateral, up]: readonly [number, number, number]): THREE.Vector3 => {
      const p = this.path.at(s, lateral);
      return new THREE.Vector3(p.x, p.y + up, p.z);
    };
    this.shown = 'side';
    // na wąskim ekranie kadr jest wyższy, żeby auta nadal mieściły się na szerokość
    const wide = Math.max(1, 1.3 / (this.size.w / this.size.h));
    const fov = Math.min(78, (Math.atan(Math.tan((shot.fov * Math.PI) / 360) * wide) * 360) / Math.PI);
    return this.aimAt(at(shot.eye), at(shot.look), fov, 0.3, order[shot.car] ?? cars[0]!);
  }
  /** Kamera przy ziemi. Zwraca jej odpowiednik z góry: od niego zależą cienie, wybór modeli i szczegóły przy torze. */
  private aimAt(from: THREE.Vector3, to: THREE.Vector3, fov: number, near: number, car: CarPose): CameraState {
    const cam = this.camera;
    cam.up.set(0, 1, 0);
    cam.position.copy(from);
    cam.lookAt(to);
    cam.fov = fov;
    cam.near = near;
    cam.far = 5000;
    this.project();
    const away = from.distanceTo(to);
    this.ear = { dist: away, head: Math.atan2(to.z - from.z, to.x - from.x) };
    const same = (away * Math.tan((fov * Math.PI) / 360)) / Math.tan((FOV * Math.PI) / 360);
    return { ...this.rig.state, x: to.x, y: this.where(car).y, z: to.z, dist: Math.max(70, same) };
  }

  /** Podium w osobnej scenie; winners null zamyka je i zwalnia pamięć. */
  setPodium(winners: readonly Winner[] | null, title = ''): void {
    this.podium?.dispose();
    this.podium = winners && new Podium(this.renderer, winners, title);
    this.tags.classList.toggle('off', winners !== null);
  }
  renderPodium(dt: number): void {
    this.podium?.render(this.size, dt, this.still);
  }

  /** Czy ta kamera pokazałaby teraz to auto. Pyta o to reżyser, zanim zmieni ujęcie. */
  sees(angle: Angle, car: { readonly distance: number; readonly pit: unknown; readonly out?: unknown }): boolean {
    const { distance, pit, out } = car;
    // przy rozbitym aucie stoi kamera, która pokazuje służby
    if (angle === 'heli' || angle === 'board' || (angle === 'side' && out)) return true;
    return !pit && !!this.broadcast?.sees(angle, distance);
  }

  /** Przybliżenie tej kamery, z której gracz teraz patrzy. */
  zoomBy(factor: number): void {
    if (this.shown === 'side' || this.shown === 'air') this.broadcast.zoomBy(factor);
    else this.rig?.zoomBy(factor);
  }

  /**
   * Powtórka: ślady na jezdni pochodzą z taśmy, a te z trwającego wyścigu czekają i wracają po jej zamknięciu. null
   * kończy powtórkę.
   */
  playTrail(trail: RecordedTrail | null, lastStep = 0): void {
    if (this.recorded) this.wear.load(this.recorded.live);
    this.recorded = trail && { marks: new RecordedMarks(trail, lastStep), live: this.wear.save() };
    this.skids.clear();
  }

  /** Kogo pokazać w scenariuszu z wypadkiem: rozbijający się bolid albo ruszający Safety Car. Null: zwykły widok. */
  private accident(poses: readonly CarPose[], safetyCar: CarPose | null, followed: CarPose): CarPose | null {
    if (!this.staged || !this.film || this.rig.shot !== 'own' || followed.pit) return null;
    const victim = poses.find((p) => p.crash !== null && crashShot(p.crash, p.lateral, halfAt(this.track, p.distance)));
    if (victim) return victim;
    return safetyCar?.pit && this.safetyOut !== null && this.safetyOut < SAFETY_FILM ? safetyCar : null;
  }

  private applyAccident(car: CarPose): CameraState {
    const base = this.where(car);
    const { lane } = this;
    let from: THREE.Vector3;
    let to: THREE.Vector3;
    let fov: number;
    if (car.pit && lane) {
      // Safety Car: z przodu i z boku, od strony toru
      const eye = inLane(this.path, lane, Math.min(car.pit.u + 13, lane.n - 1), -2.2);
      from = new THREE.Vector3(eye.x, eye.y + 2.4, eye.z);
      to = new THREE.Vector3(base.x, base.y + 0.7, base.z);
      fov = 40;
    } else {
      const shot = crashShot(car.crash ?? 0, car.lateral, halfAt(this.track, car.distance))!;
      const eye = this.path.at(car.distance - shot.back, shot.lateral);
      const aim = this.path.at(car.distance + shot.ahead, car.lateral);
      from = new THREE.Vector3(eye.x, eye.y + shot.up, eye.z);
      to = new THREE.Vector3(aim.x, aim.y + shot.at, aim.z);
      fov = shot.fov;
    }
    const cam = this.camera;
    cam.up.set(0, 1, 0);
    cam.position.copy(from);
    cam.lookAt(to);
    cam.fov = Math.min(74, fov * clamp((1.5 * this.size.h) / this.size.w, 1, 1.7));
    cam.near = 0.3;
    cam.far = 1400;
    this.project();
    return { ...this.rig.state, x: base.x, y: base.y, z: base.z, dist: 40 };
  }

  /** Ekipa każdego auta, które jest w alei. Przy jednym stanowisku liczy się auto, które właśnie stoi albo dojeżdża. */
  private placeCrews(poses: readonly CarPose[], c: CameraState): void {
    const { lane } = this;
    const spots: CrewSpot[] = [];
    const holding = new Set<string>();
    // z bardzo daleka człowiek to mniej niż piksel
    if (lane && c.dist < 420) {
      for (const [box, pose] of served(poses)) {
        const u = lane.stalls[box]!;
        const at = inLane(this.path, lane, u, PIT.stall);
        const matrix = new THREE.Matrix4()
          .makeRotationY(Math.atan2(-at.tz, at.tx))
          .setPosition(at.x, at.y + 0.02, at.z);
        const scene = crewScene(crewInput(pose, lane, this.garages.gates[box]!));
        const { model, wheels } = this.cars.get(pose.id)!;
        // auto stoi równo w poprzek, a przy ludziach z boku liczy się już sama nawierzchnia
        const ground = (ahead: number, right: number): number => {
          const straight = inLane(this.path, lane, u + ahead, PIT.stall).y;
          const here = inLane(this.path, lane, u + ahead, PIT.stall + right * lane.garages).y;
          return straight + (here - straight) * smooth(0.85, 1.5, Math.abs(right)) - at.y;
        };
        model.holdNoses(scene.noses, matrix, ground);
        holding.add(pose.id);
        const go = pose.pit!.stop?.release != null;
        spots.push({ ...{ driverId: pose.id, matrix, scene, go, ground }, spin: wheels.angle });
      }
    }
    for (const [id, { model }] of this.cars) if (!holding.has(id)) model.holdNoses([], null);
    this.crews.draw(spots);
  }

  /** Tablica nad stanowiskiem oglądanego auta. Pozostałe pokazują tylko nazwy zespołów. */
  private showBoard({ id, pit, step }: CarPose): void {
    const { order, lap, laps } = this.facts;
    const place = order.findIndex((e) => e.id === id);
    if (!pit || place < 0) return this.garages.show(null, null);
    const { code } = order[place]!;
    const facts = { code, place: place + 1, lap, laps, holdFor: pit.holdFor };
    this.garages.show(pit.box, boardText({ pit, step }, facts));
  }

  /** Promień (m), w którym budynki nie zasłaniają jezdni. Z daleka wracają na swoje miejsce. */
  private uncovered(dist: number): number {
    return dist * (1 - smooth(500, 900, dist));
  }

  /** Kamera krąży wokół stojącego bolidu. Zwraca jej odpowiednik z helikoptera, od którego zależą cienie. */
  /** Garaż: bolid w osobnej hali. Tor i wyścig zostają nietknięte. */
  renderStudio(id: string, dt: number): void {
    const model = this.inHall(id);
    if (this.closeUps) this.showCloseUp(id);
    this.tags.classList.add('off');
    this.studio.render(model.g, this.showroom, this.size, this.free, dt);
  }
  /** Zdjęcie bolidu z góry na zwykłym płótnie, do ekranów menu. */
  picture(id: string, into: HTMLCanvasElement): void {
    const model = this.inHall(id);
    this.studio.picture(model.g, into);
    this.scene.add(model.g);
    model.show(this.detail);
  }
  private get studio(): Studio {
    return (this.hall ??= new Studio(this.renderer));
  }
  /** Bolid w stanie fabrycznym: bez uszkodzeń, z kołami na wprost. W wyścigu wszystko to wraca w następnej klatce. */
  private inHall(id: string): CarModel {
    const { model } = this.cars.get(id)!;
    for (const [other, { model: m }] of this.cars) if (other !== id && m.g.parent !== this.scene) this.scene.add(m.g);
    model.g.visible = true;
    model.show('race');
    model.setWreck(WHOLE_CAR);
    model.setFlat(null);
    model.setTyres(WHEELS.map(() => 'M'));
    model.setWheels(PARKED);
    model.set({ rear: 0, open: 0 });
    return model;
  }

  private sparksFor(level: number): number {
    return Math.round(([0, 14, 40, 80][level] ?? 14) * (this.sparing ? SPARING : 1));
  }

  private get closeUps(): boolean {
    return this.graphics.models > 0 && FX.close.value >= 0.5;
  }

  private showCloseUp(id: string): void {
    if (id !== this.watched && this.watched) this.cars.get(this.watched)?.model.leaveCloseUp();
    this.watched = id;
    this.cars.get(id)?.model.show('close');
  }

  private chooseDetail(c: CameraState, followed: CarPose): void {
    const pixels = (this.size.h * this.renderer.getPixelRatio()) / 2 / Math.tan((FOV * Math.PI) / 360);
    const length = (CAR_LENGTH * this.carScale * pixels) / c.dist;
    if (length > RACE_ABOVE) this.detail = 'race';
    else if (length < FAR_BELOW) this.detail = 'far';
    for (const { model } of this.cars.values()) model.show(this.detail);
    const own = this.cars.get(followed.id);
    if (own) {
      const { position, scale } = own.model.g;
      const { fov } = this.camera;
      const tall = (this.size.h * this.renderer.getPixelRatio()) / 2 / Math.tan((fov * Math.PI) / 360);
      const seen = (CAR_LENGTH * scale.x * tall) / this.camera.position.distanceTo(position);
      if (seen > CLOSE_ABOVE) this.closeUp = true;
      else if (seen < CLOSE_BELOW) this.closeUp = false;
      const near = this.closeUp && this.closeUps;
      if (near) this.showCloseUp(followed.id);
      this.crews.holdWheels((near && this.assets.closeWheels) || this.assets.wheels);
    }
    // zaparkowany i daleko od środka obrazu wystarcza lekki
    const { x, z } = this.safetyCar.g.position;
    this.safetyCar.show(Math.hypot(x - c.x, z - c.z) > 250 ? 'far' : this.detail);
  }

  /** Punkt, na który patrzy kamera. Przesunięcie w stronę rywala narasta i znika płynnie, także gdy rywal się zmienia. */
  private cameraTarget(poses: readonly CarPose[], followed: CarPose, dt: number, snap: boolean): CameraTarget {
    const { x, y, z } = this.where(followed);
    // auto w alei nie walczy, więc kamera nie szuka mu pary
    const others = followed.pit ? [] : poses.filter((p) => p !== followed && !p.pit).map((p) => this.where(p));
    const duel = duelTarget({ x, y, z, s: followed.distance }, others);
    const move = snap || followed.id !== this.duelOf ? 1 : 1 - Math.exp(-2.5 * dt);
    this.duelOf = followed.id;
    this.duel.x += (duel.x - x - this.duel.x) * move;
    this.duel.z += (duel.z - z - this.duel.z) * move;
    const target = { ...duel, x: x + this.duel.x, z: z + this.duel.z };
    const { sights } = this.path.cfg;
    return sights && !followed.pit && !this.still ? sightTarget(target, sights, this.track.length) : target;
  }

  /** Czy na ekranie jest bryła i podpis tego auta: do zgłoszeń błędów. */
  onScreen(id: string): { readonly bryla: boolean; readonly podpis: boolean } {
    return { bryla: !!this.cars.get(id)?.model.g.visible, podpis: this.labels.get(id)?.tag.hidden === false };
  }

  /** Co z pracy służb jest teraz na obrazie: do testów i zgłoszeń. */
  get services(): Rescue['shown'] {
    return this.rescue.shown;
  }

  /** Stan wyścigu dla paneli, flag, świateł startowych i telebimów. */
  setFacts(facts: TracksideFacts): void {
    this.facts = facts;
  }

  /** Oznaczenia stref DRS tego wyścigu; pusta lista, gdy DRS nie działa. */
  setDrs(zones: readonly DrsMarks[]): void {
    this.marks = zones;
    this.trackside?.setDrs(zones);
  }

  /** Iskry i dym w miejscu, w którym zetknęły się dwa auta. */
  contact(a: string, b: string, level: number): void {
    const [p, q] = [this.cars.get(a)?.pose, this.cars.get(b)?.pose];
    if (!p || !q) return;
    const [u, v] = [this.where(p), this.where(q)];
    const at = { x: (u.x + v.x) / 2, y: (u.y + v.y) / 2, z: (u.z + v.z) / 2 };
    this.sparks.burst(at, u.tx * p.speed, u.tz * p.speed, this.sparksFor(level));
    if (level > 1) this.smoke.emit(at, u.tx * p.speed, u.tz * p.speed, this.carScale, 0.12);
  }

  /** Uderzenie w barierę: iskry i dym po tej stronie auta, po której jest bariera. */
  scrape(id: string, level: number): void {
    const p = this.cars.get(id)?.pose;
    if (!p || p.pit) return;
    const { x, y, z, tx, tz } = this.where(p);
    const side = p.lateral < 0 ? -1 : 1;
    const at = { x: x - tz * side + tx, y, z: z + tx * side + tz };
    this.sparks.burst(at, tx * p.speed, tz * p.speed, this.sparksFor(level));
  }

  /** Kilka odłamków z uszkodzonej części i z jej strony (-1 lewa, 1 prawa, 0 obie). */
  shed(id: string, part: string, side: number, color: string, serious: boolean): void {
    const p = this.cars.get(id)?.pose;
    if (!p || p.pit) return;
    const { x, y, z, tx, tz } = this.where(p);
    const along = part === 'rear' ? -2.2 : part === 'wing' ? 2.4 : 0;
    const aside = side * (part === 'floor' ? 0.75 : 0.5);
    const at = { x: x + tx * along - tz * aside, y, z: z + tz * along + tx * aside };
    const climb = Math.tan(this.climb(p, 12));
    const road = (px: number, pz: number): number => y + climb * ((px - x) * tx + (pz - z) * tz);
    const count = Math.max(2, Math.round((serious ? 11 : 5) * (this.sparing ? SPARING : 1)));
    this.debris.burst(at, tx * p.speed, tz * p.speed, count, color, this.carScale, road);
    if (serious) this.sparks.burst(at, tx * p.speed, tz * p.speed, this.sparksFor(1));
  }

  /** Stan auta na obrazie. Zdejmowane i zakładane skrzydło zmienia się dokładnie z pracą mechaników. */
  private wreck({ damage, pit, step }: CarPose): Wreck {
    const wreck = wreckOf(damage);
    const nose = pit?.stop?.nose;
    const front = noseOn(nose ?? null, step);
    if (!nose || front === 'old' || step >= nose.on[1]) return wreck;
    return noseSwap(wreck, front === 'new');
  }

  /** Co słychać z miejsca kamery. Kierunek „w prawo” jest taki jak na ekranie. */
  heard(
    poses: readonly CarPose[],
    safetyCar: SafetyCarPose | null,
    followId: string,
    start: Pick<Scene, 'revs' | 'garage'>,
  ): Scene | null {
    const followed = followId === SAFETY_CAR_ID ? safetyCar : poses.find((p) => p.id === followId);
    if (!followed) return null;
    const { dist, head } = this.ear ?? this.rig.state;
    const at = (p: CarPose): Spot => this.where(p);
    const { lane } = this;
    const here = at(followed);
    const across = (dx: number, dz: number): number => dz * Math.cos(head) - dx * Math.sin(head);
    const place = (p: CarPose, { x, z }: Spot) => {
      const { id, speed, acceleration } = p;
      const [dx, dz] = [x - here.x, z - here.z];
      return { id, speed, acceleration, away: Math.hypot(dx, dz), right: across(dx, dz) };
    };
    const cars = poses.map((p) => {
      const spot = at(p);
      const { tx, tz } = spot;
      const { pit } = p;
      return {
        ...place(p, spot),
        pit: pit &&
          lane && {
            stop: pit.stop,
            limiter: pit.u >= lane.limitFrom && pit.u < lane.limitTo,
            toStall: pit.phase === 'in' && pit.fresh ? lane.stalls[pit.box]! - pit.u : null,
            // o ile w prawo na ekranie przesuwa metr do przodu i metr w prawo od auta
            ahead: across(tx, tz),
            side: across(-tz, tx),
          },
      };
    });
    const { length, curvature } = this.track;
    const s = mod(followed.distance, length);
    const gaps = this.path.cfg.stands.map(([from, to]) => {
      const middle = (from + to) / 2;
      const off = Math.abs(mod(s - middle + length / 2, length) - length / 2);
      return Math.max(0, off - (to - from) / 2);
    });
    const wheel = followed.locked;
    return {
      cars,
      safety: safetyCar && {
        ...place(safetyCar, at(safetyCar)),
        ...{ parked: safetyCar.parked, filmed: this.safetyFilmed },
      },
      followed: followId,
      height: dist,
      step: followed.step,
      cornering: Math.abs(sample(this.track, curvature, followed.distance)) * followed.speed ** 2,
      lockedSide: wheel < 0 ? 0 : WHEELS[wheel === 1 ? 1 : 0].side,
      locked: wheel >= 0 || (followed.spinning && followed.speed > 6),
      stands: Math.max(0, 1 - Math.min(...gaps) / 260),
      ...this.wetScene(poses, followed),
      ...start,
    };
  }

  /** Tunel i ulewa dla dźwięku: te same kałuże i ten sam dach, które widać. */
  private wetScene(poses: readonly CarPose[], car: CarPose): Pick<Scene, 'rain' | 'tunnel'> {
    const { lane } = this;
    const { length } = this.track;
    const tunnel = car.pit ? 0 : underRoof(this.track, car.distance);
    const { sky } = this;
    if (!this.mood.rain && !sky) return { tunnel, rain: null };
    const water = this.waterAt(car);
    const deep =
      car.pit || water === 0
        ? 0
        : Math.max(...[-0.8, 0.8].map((d) => puddleAt(this.track, car.distance, car.lateral + d)));
    const toStall =
      car.pit && lane && car.id !== SAFETY_CAR_ID ? Math.abs(lane.stalls[car.pit.box]! - car.pit.u) : Infinity;
    const gaps = poses
      .filter((p) => p !== car && !p.pit && !car.pit)
      .map((p) => mod(p.distance - car.distance, length));
    const pitRoof = 1 - smooth(4, 30, toStall);
    return {
      tunnel,
      rain: {
        ...{ pitRoof, tunnel, water, puddle: deep * water, ahead: Math.min(...gaps, 999) },
        falling: sky ? sky.water.rainAt(car.distance) : 1,
      },
    };
  }

  dispose(): void {
    this.clearTrack();
    this.world?.dispose();
    this.hall?.dispose();
    this.podium?.dispose();
    this.smoke.dispose();
    this.sparks.dispose();
    this.debris.dispose();
    this.rescue.dispose();
    this.skids.dispose();
    this.rain.dispose();
    this.patter.dispose();
    this.spray.dispose();
    this.rearLights.dispose();
    this.blur.dispose();
    this.crews.dispose();
    this.garages.dispose();
    this.loose.dispose();
    this.painter.dispose();
    this.air.dispose();
    this.shafts.dispose();
    this.mirror.dispose();
    for (const car of this.cars.values()) car.model.dispose();
    this.safetyCar.dispose();
    this.tags.replaceChildren();
    this.renderer.dispose();
  }

  private buildScene(): void {
    if (this.world) {
      this.scene.remove(this.world.G);
      this.world.dispose();
    }
    const shadow = SHADOW_SIZE[this.graphics.shadows];
    this.renderer.shadowMap.enabled = shadow > 0;
    const world = buildVenue(
      this.path,
      this.track,
      { shadow, world: this.graphics.world },
      this.renderer,
      this.images,
      this.mood,
    );
    this.world = world;
    this.scene.add(world.G);
    this.endLife();
    this.life = new Life(this.path, this.mood, world.G, planFor(this.track).crowd, world.around);
    this.scene.add(this.life.group);
    // światła jednakowe w każdym przebiegu, inaczej karta składałaby materiały od nowa co klatkę
    world.G.traverse((o) => {
      if (o instanceof THREE.Light) o.layers.enableAll();
    });
    this.scene.environment = world.env;
    this.scene.background = new THREE.Color(world.th.fog);
    const { sky, sunDir, fog, sunColor: sun } = world.th;
    this.air.dress(this.mood, { sky, sunDir, fog, sun });
    this.scene.add(this.air.sky, this.shafts.mesh);
    const { night, rain } = this.mood;
    setContactLight(this.mood);
    setWater(this.track, this.mood, night ? '#4c566b' : '#c4d2dc');
    this.dressed = -1;
    this.setDrops();
    this.garages.setLight(night, rain);
    this.floods = night ? [...world.floods, ...this.garageLights()] : [];
    this.light(this.scene.children);
    this.cold = true;
  }

  private endLife(): void {
    if (this.life) this.scene.remove(this.life.group);
    this.life?.dispose();
    this.life = null;
  }

  private setDrops(): void {
    const { night, rain } = this.mood;
    const { weather } = this.graphics;
    const part = rain || this.mood.changing ? (this.sparing ? SPARING : 1) : 0;
    this.rain.setup(Math.round(DROPS[weather] * part), night);
    this.patter.setup(Math.round(DROPS[weather] * part * 0.31), night);
    this.smoke.setTone(night ? 'rgb(62%, 63%, 69%)' : rain ? 'rgb(80%, 82%, 84%)' : 'rgb(94%, 94%, 93%)');
    this.spray.setup(Math.round(SPRAY[weather] * part), night);
    // dym ma zasłaniać cień pod autem, więc na sucho rysuje się po rozmyciu, za cieniem (w ulewie cień leży pod mgłą)
    this.smoke.points.layers.set(rain ? 0 : OVER_BLUR);
  }
  /** Spokojna kamera, rozmycie i oszczędne efekty z ustawień gracza. Działają od razu, także w trakcie wyścigu. */
  setEffects({ calm, light, blur }: Record<'calm' | 'light' | 'blur', boolean>): void {
    this.calm = calm;
    // ponowne włączenie to nowa próba, nawet gdy wcześniej komputer nie nadążał
    if (blur && !this.blurOn) this.fluency.allowBlur();
    this.blurOn = blur;
    if (light === this.sparing) return;
    this.sparing = light;
    this.smoke.density = light ? SPARING : 1;
    if (this.track) this.setDrops();
  }

  /** Ciepłe światło garaży przy każdym stanowisku. */
  private garageLights(): Flood[] {
    const { lane } = this;
    if (!lane) return [];
    return lane.stalls.map((u) => {
      const { x, y, z } = inLane(this.path, lane, u, PIT.garages);
      return { ...{ x, z, y: y + 4 }, color: [1, 0.86, 0.66], power: 0.8, reach: 7 };
    });
  }

  /** Siła odbić nieba zależy od toru; bolidy mają własną. */
  private light(parts: readonly THREE.Object3D[]): void {
    for (const part of parts)
      part.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m instanceof THREE.MeshStandardMaterial && !m.userData['bolid']) {
          m.envMapIntensity = this.world!.envI;
          m.needsUpdate = true;
        }
      });
  }

  /** Kto prowadzi moje auto, jak podpisać wszystkie i jak je pomalować. */
  setPeople(
    me: string,
    people: Readonly<Record<string, { name: string; code: string; look: Look; number: number }>>,
  ): void {
    this.playerId = me;
    for (const [id, { model }] of this.cars) {
      const { tag, dot } = this.labels.get(id)!;
      const { name, code, look, number } = people[id]!;
      model.setLook(look, name, number);
      tag.classList.toggle('me', id === me);
      tag.querySelector('b')!.textContent = String(number);
      tag.querySelector('span')!.textContent = code;
      tag.style.setProperty('--c', look.c1);
      dot.style.fill = look.c1;
    }
  }

  private addCar(d: Driver): void {
    const model = new CarModel(this.assets, this.painter, TEAM_LOOKS[d.id]!, d.number, d.name);
    model.g.rotation.order = 'YZX';
    keepSharp(model.g);
    this.scene.add(model.g);
    this.addLabel(d.id, String(d.number), d.code, d.id === this.playerId ? 'me' : '');
    this.cars.set(d.id, {
      model,
      wheels: new WheelMotion(),
      ride: new Suspension(),
      floor: new FloorContact(),
      signal: new RearSignal(),
      pose: null,
    });
  }

  private addLabel(id: string, sign: string, text: string, style: string): void {
    const tag = document.createElement('div');
    tag.className = `tag ${style}`.trim();
    tag.dataset.driver = id;
    const number = document.createElement('b');
    number.textContent = sign;
    const name = document.createElement('span');
    name.textContent = text;
    tag.append(number, name);
    const link = document.createElementNS(SVG, 'line');
    const dot = document.createElementNS(SVG, 'circle');
    this.links.append(link, dot);
    this.tags.append(tag);
    this.labels.set(id, { tag, link, dot, shift: null });
  }

  private makeRing(): RaceView['ring'] {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const x = canvas.getContext('2d')!;
    x.strokeStyle = x.fillStyle = '#fff';
    x.lineWidth = 9;
    x.beginPath();
    x.arc(128, 128, 106, -2.2, 2.2);
    x.stroke();
    x.beginPath();
    x.moveTo(254, 128);
    x.lineTo(222, 104);
    x.lineTo(222, 152);
    x.fill();
    const material = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -9,
      polygonOffsetUnits: -40,
    });
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
    ring.renderOrder = 10;
    ring.rotation.order = 'YZX';
    return ring;
  }

  /** Czy w tym miejscu toru obowiązuje neutralizacja albo żółta flaga, tak jak w wyścigu: razem z dojazdem do odcinka. */
  private warned(distance: number): boolean {
    const { red, sc, vsc, yellow, time } = this.facts.flags;
    if (red || sc || vsc) return true;
    const { length } = this.track;
    const each = length / yellow.length;
    return yellow.some(
      (until, k) => until > time && mod(distance - k * each + GAME.flagWarning, length) < each + GAME.flagWarning,
    );
  }

  /** Poświaty trzech tylnych lamp i ich odbicie w mokrej albo nocnej jezdni. */
  private shineBack(pose: CarPose, g: THREE.Group, shine: number): void {
    const { rain, night } = this.mood;
    const [bx, bz] = [-Math.cos(g.rotation.y), Math.sin(g.rotation.y)];
    const wet = rain || MOOD.uSoak.value > 0;
    const level = shine * (night && !wet ? 0.6 : 1);
    const add = (x: number, y: number, z: number, wide: number): THREE.Vector3 => {
      const at = g.localToWorld(new THREE.Vector3(x, y, z));
      this.rearLights.add(at.x, at.y, at.z, bx, bz, level, wide);
      return at;
    };
    const { x, y, z } = add(REAR_LAMP.x, REAR_LAMP.y, 0, GLOW.middle);
    // zniszczona strona skrzydła nie ma już swojej lampy
    const { rear } = this.wreck(pose);
    if (!rear[0]) add(WING_LAMPS.x, WING_LAMPS.y, -WING_LAMPS.z, GLOW.side);
    if (!rear[1]) add(WING_LAMPS.x, WING_LAMPS.y, WING_LAMPS.z, GLOW.side);
    if (wet || night) this.reds.push({ x: x + bx * 0.5, y: y + 0.1, z: z + bz * 0.5, power: shine, back: [bx, bz] });
  }

  private placeCars(poses: readonly CarPose[], dt: number, raceDt: number, close: boolean, snap: boolean): void {
    // z daleka bolidy są powiększone, ale nigdy tak, żeby wjechały na siebie
    const nearest = nearestAlong(
      poses.map((p) => p.distance),
      this.track.length,
    );
    const wanted = Math.max(1, Math.min(clamp(this.rig.state.dist / 120, 1.12, 3.2), nearest / 6.4));
    // w ujęciu z bliska wszystko ma prawdziwą wielkość
    if (close) this.carScale = 1;
    else
      this.carScale =
        wanted < this.carScale ? wanted : this.carScale + (wanted - this.carScale) * (1 - Math.exp(-1.5 * dt));
    this.callServices(poses[0]?.step ?? 0);
    this.rearLights.begin();
    this.reds = [];
    // w mniejszej stawce reszta bolidów stoi ukryta, żeby zmiana liczby aut nie wymagała budowania ich od nowa
    const racing = new Set(poses.map((p) => p.id));
    for (const [id, car] of this.cars) {
      if (racing.has(id)) continue;
      car.model.g.visible = false;
      car.pose = null;
    }
    const wet = this.mood.rain || MOOD.uSoak.value > 0;
    const spots = wet ? poses.map((p) => this.where(p)) : [];
    let index = -1;
    this.loose.hide();
    if (this.recorded && poses[0]) {
      const { skids, wear, path } = this;
      const { sky } = this;
      const dry = (s: number): boolean => (sky ? sky.water.at(s, 0) : wet ? soaked(this.track, s) : 0) <= 0.2;
      this.recorded.marks.show(Math.floor(poses[0].step) + 1, snap, {
        ...{ skids, wear, path, dry },
        halfWidth: (s) => halfAt(this.track, s),
      });
    }
    for (const pose of poses) {
      const car = this.cars.get(pose.id);
      index++;
      if (!car) continue;
      car.pose = pose;
      if (car.model.g.parent !== this.scene) this.scene.add(car.model.g);
      if (car.model.noses.parent !== this.scene) this.scene.add(car.model.noses);
      const p = this.where(pose);
      const { pit, torn } = pose;
      const slope = pit ? pit.slope * this.lane!.garages : pose.slope;
      const yaw = Math.atan(clamp(slope, -0.6, 0.6));
      const g = car.model.g;
      g.visible = true;
      g.rotation.x = 0;
      car.model.setFlat(pose.flat);
      car.model.setWreck(this.wreck(pose));
      g.position.set(p.x, p.y + 0.02, p.z);
      g.rotation.y = Math.atan2(-p.tz, p.tx) - yaw - pose.yaw;
      g.rotation.z = this.climb(pose, 1.7);
      // na stanowisku auto musi mieć prawdziwą wielkość, bo stoją przy nim ludzie
      const scale = pit ? 1 + (this.carScale - 1) * smooth(110, 240, this.rig.state.dist) : this.carScale;
      if (pit) {
        const up = lifts(pit.stop, pose.step);
        const dive = pit.stop ? 0 : clamp(-pose.acceleration / 60, 0, 0.35) * 0.03 * (1 - FX.ride.value);
        g.position.y += 0.05 * (up.front + up.rear);
        g.rotation.z += Math.atan((0.1 * (up.front - up.rear)) / 3.4) - dive;
        const { stop, old, fresh } = pit;
        car.model.setTyres(
          WHEELS.map((_, i) => {
            const state = stop && fresh ? fitted(stop.wheels[i]!, pose.step) : 'old';
            return state === 'none' ? null : state === 'new' ? fresh : old;
          }),
        );
      } else {
        const { tyres } = pose;
        car.model.setTyres(WHEELS.map((_, i) => (i === torn?.wheel ? null : tyres.compound)));
        if (torn) this.lost(torn, tyres.compound, g);
      }
      const held = pit ? null : this.rescue.carry(pose.id);
      car.model.aloft = held?.aloft ?? false;
      if (held) {
        g.position.copy(held.position);
        g.rotation.set(g.rotation.x * (1 - held.level), held.heading, g.rotation.z * (1 - held.level));
        g.visible = held.seen;
      }
      if (torn) {
        const spot = this.rescue.heldWheel(pose.id);
        if (spot) this.loose.g.position.copy(spot);
      }
      g.scale.setScalar(scale);
      g.updateMatrixWorld();
      const facts = {
        speed: pose.speed,
        acceleration: pose.acceleration,
        full: pose.energy >= 1,
        warned: !isSlick(pose.tyres.compound) || pit !== null || this.warned(pose.distance),
        waiting: this.facts.phase === 'countdown',
      };
      const signal = car.signal.update(facts, raceDt, this.clock, index * 0.37, this.still, snap);
      const shine = pose.rescue && isSwitchedOff(pose.rescue) ? 0 : signal;
      car.model.set({ rear: shine, open: pose.drs ? 1 : 0 });
      if (g.visible && shine > 0.01) this.shineBack(pose, g, shine);
      const water = this.waterAt(pose);
      car.wheels.update(this.track, pose);
      car.model.setWheels(car.wheels);
      this.ride(car, pose, scale, raceDt, snap);
      this.floor(car, pose, p, raceDt, snap, water);
      if (wet && water > 0.02 && raceDt > 0 && g.visible) this.splash(pose, p, g, water, spots);
      if (!this.recorded) {
        if (!pit) this.wear.drive(pose.id, pose.distance, pose.lateral, water <= 0.2);
        this.slide(pose, p, g, water);
      }
      if (pose.rescue && !held && raceDt > 0) {
        // rozbite auto dymi tym mocniej, im mocniejsze było uderzenie, a dym słabnie z czasem
        const much = clamp(pose.rescue.hit / 14, 0.25, 1) * Math.exp(-pose.rescue.since / 30);
        this.smoke.emit(g.localToWorld(new THREE.Vector3(-1.2, 0.5, 0)), 0, 0, this.carScale, raceDt * 0.09 * much);
      }
      // na mokrym opona paruje, a nie dymi
      if (water > 0.2) {
        this.follow(pose, p, g);
        continue;
      }
      const w = pose.locked < 0 ? null : WHEELS[pose.locked === 1 ? 1 : 0];
      if (w && raceDt > 0) {
        const at = g.localToWorld(new THREE.Vector3(w.x - 0.3, 0, w.side * w.z));
        this.puff(at, p, pose.speed, this.carScale, raceDt);
      }
      if (pose.slipping && !pit && raceDt > 0) {
        // dymi mocniej obciążone, zewnętrzne koło napędowe
        const rear = WHEELS[2]!.side === pose.slipping ? WHEELS[2]! : WHEELS[3]!;
        const at = g.localToWorld(new THREE.Vector3(rear.x - 0.3, 0, rear.side * rear.z));
        this.puff(at, p, pose.speed, this.carScale * 0.8, raceDt);
      }
      const off = !pit && Math.abs(pose.lateral) > halfAt(this.track, pose.distance);
      if (raceDt > 0 && pose.speed > 6 && (off || pose.spinning)) {
        const at = g.localToWorld(new THREE.Vector3(-1.9, 0, 0));
        this.puff(at, p, pose.speed, this.carScale * 1.25, raceDt, off ? 1 : 0);
      }
      this.follow(pose, p, g);
    }
  }

  /** Służby przy rozbitych autach. Liczą się z tego samego kroku wyścigu co auta, więc pauza i powtórka też ich dotyczą. */
  private callServices(step: number): void {
    const jobs = this.wrecks.map(({ pose, shown }) => {
      const { id, distance, lateral, yaw, torn, rescue } = pose;
      return {
        ...{ id, distance, lateral, shown, yaw },
        clock: rescue!,
        color: this.facts.order.find((e) => e.id === id)?.color ?? '#d9dadb',
        wheel: torn && wheelSpot(this.track, torn, torn.since),
      };
    });
    const simple = this.graphics.world === 0 || this.sparing;
    this.rescue.update(jobs, { scale: this.carScale, simple, calm: this.still, time: step / STEPS_PER_SECOND });
    this.world!.makeRoom?.(this.rescue.work.at, this.rescue.work.radius);
  }

  /** Ślad gumy zostawia tylko koło, które się ślizga. Na mokrym guma się nie ściera, a poza jezdnią nie ma czego znaczyć. */
  private slide(pose: CarPose, p: Spot, g: THREE.Group, water: number): void {
    const paved = water <= 0.2 && !pose.pit;
    const how = paved ? slidesOf(pose, pose.torn?.wheel ?? null, halfAt(this.track, pose.distance), g.scale.x) : [];
    WHEELS.forEach((w, i) => {
      const at = how[i] ? g.localToWorld(new THREE.Vector3(w.x - 0.3, 0, w.side * w.z)) : null;
      this.skids.mark(`${pose.id}${i}`, at && [at.x, p.y + 0.045, at.z], how[i] ?? 'lock');
    });
  }

  /** Zawieszenie: podłoże pod każdym kołem i przeciążenia z tego, co policzył wyścig. Nic nie wraca do symulacji. */
  private ride({ model, ride }: CarObject, pose: CarPose, scale: number, dt: number, snap: boolean): void {
    const level = FX.ride.value;
    if (level <= 0) return void model.setRide(FLAT_ROAD, STILL, 0);
    const { pit, distance, lateral, speed, acceleration, slope, yaw, torn } = pose;
    const { curvature } = this.track;
    const half = halfAt(this.track, distance);
    const turn = Math.atan(slope) + yaw;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const ground = WHEELS.map((w, i) => {
      if (pit || i === torn?.wheel) return 0;
      const [x, z] = [w.x * scale, w.side * w.z * scale];
      const out = lateral + x * s + z * c;
      return this.world!.kerbs.height(distance + x * c - z * s, Math.sign(out), Math.abs(out) - half) / scale;
    });
    const bend = pit ? 0 : sample(this.track, curvature, distance) * speed * speed;
    ride.update({ ground, forward: acceleration, sideways: bend }, dt, snap);
    model.setRide(ride.wheels, ride.body, level);
  }

  /** Dym albo kurz spod koła, o ile auto jest blisko środka obrazu. */
  private puff(at: THREE.Vector3, { tx, tz }: Spot, speed: number, scale: number, dt: number, dust = 0): void {
    if (FX.bits.value > 0 && this.beyond(at)) return;
    this.smoke.emit(at, tx * speed, tz * speed, scale, dt, dust);
  }
  private beyond({ x, z }: Readonly<Record<'x' | 'z', number>>): boolean {
    const { x: a, z: b, dist } = this.rig.state;
    return Math.hypot(x - a, z - b) > PARTICLES_WITHIN + dist * 0.3;
  }

  /** Iskry spod podłogi: tylko w chwili, gdy auto naprawdę trąca asfalt, i nie w ulewie, bo woda je gasi. */
  private floor({ floor }: CarObject, pose: CarPose, p: Spot, dt: number, snap: boolean, water: number): void {
    const { pit, speed, distance, lateral, flat, torn } = pose;
    if (pit || water > 0.2 || FX.bits.value <= 0) return floor.rest();
    const out = Math.abs(lateral) + 0.9 - halfAt(this.track, distance);
    const hit = floor.update(
      {
        speed,
        dip: this.dip(distance) * speed * speed,
        kerb: out > 0 ? this.world!.kerbs.height(distance, Math.sign(lateral), out) : 0,
        bare: flat !== null || torn !== null,
      },
      dt,
      snap,
    );
    if (!hit || this.beyond(p)) return;
    const at = { x: p.x - p.tx * 1.2, y: p.y - 0.25, z: p.z - p.tz * 1.2 };
    const count = Math.round((12 + 26 * hit) * (this.sparing ? SPARING : 1) * FX.bits.value);
    this.sparks.burst(at, p.tx * speed, p.tz * speed, count, true);
  }

  /** Jak ostro droga zakręca tu w górę (1/m): dodatnie to zagłębienie. */
  private dip(distance: number): number {
    const [a, b, c] = [-12, 0, 12].map((d) => this.path.at(distance + d, 0).y) as [number, number, number];
    return (a - 2 * b + c) / 144;
  }

  /** Auto bez koła siada na tym narożniku, a samo koło toczy się osobno, dopóki służby go nie zabiorą. */
  private lost(torn: Torn & { readonly since: number }, compound: Compound, g: THREE.Group): void {
    const { front, side } = WHEELS[torn.wheel]!;
    const down = smooth(0, 0.25, torn.since);
    g.rotation.x += side * 0.075 * down;
    g.rotation.z += (front ? -0.035 : 0.035) * down;
    const spot = wheelSpot(this.track, torn, torn.since);
    const p = this.path.at(spot.distance, spot.lateral);
    this.loose.place(spot, p, Math.atan2(-p.tz, p.tx), this.carScale, { wheel: torn.wheel, compound });
  }

  /** Pierścień pod autem gracza. */
  private follow(pose: CarPose, p: Spot, g: THREE.Group): void {
    if (pose.id !== this.playerId) return;
    this.ring.position.set(p.x, p.y + 0.07, p.z);
    this.ring.rotation.set(0, g.rotation.y, g.rotation.z);
    this.ring.scale.setScalar(8.4 * this.carScale);
    // z bliska bolid widać i bez pierścienia, więc pierścień blednie
    this.ring.material.opacity = 0.35 + 0.65 * smooth(45, 110, this.rig.state.dist);
  }

  /** Woda spod kół jednego auta. */
  private splash(pose: CarPose, p: Spot, g: THREE.Group, water: number, spots: readonly Spot[]): void {
    const { x, z } = this.rig.state;
    if (Math.hypot(p.x - x, p.z - z) > SPRAY_WITHIN + this.rig.state.dist * 0.5) return;
    const { pit, distance, lateral, speed } = pose;
    const deep = (side: number): number =>
      pit || water === 0 ? 0 : puddleAt(this.track, distance, lateral + side * 0.8) * water;
    this.spray.emit(
      {
        ...{ at: g.position, tx: Math.cos(g.rotation.y), tz: -Math.sin(g.rotation.y), speed, water },
        scale: g.scale.x,
        off: !pit && Math.abs(lateral) > halfAt(this.track, distance),
        puddle: [deep(-1), deep(1)],
        crowd: spots.filter((o) => o !== p && Math.hypot(o.x - p.x, o.z - p.z) < 22).length,
        emitters: spots.length,
      },
      this.sprayTime,
      this.rig.state.dist < 130,
    );
  }

  /** Safety Car: na torze, w alei albo zaparkowany. Bez alei na torze nie ma go wcale. */
  private placeSafetyCar(pose: SafetyCarPose | null, dt: number, snap: boolean): void {
    const { g } = this.safetyCar;
    g.visible = pose !== null;
    if (!pose) return;
    const { pit, speed, acceleration, parked, signal, time } = pose;
    const p = this.where(pose);
    const yaw = Math.atan(clamp(pit ? pit.slope * this.lane!.garages : pose.slope, -0.6, 0.6));
    g.position.set(p.x, p.y + 0.02, p.z);
    g.rotation.y = Math.atan2(-p.tz, p.tx) - yaw;
    g.rotation.z = this.climb(pose, 1.4);
    // przy ludziach i autach w alei ma prawdziwą wielkość
    g.scale.setScalar(pit ? 1 + (this.carScale - 1) * smooth(110, 240, this.rig.state.dist) : this.carScale);
    const before = this.safetyBefore;
    if (pit) this.safetyWheels.roll(snap || before.u === null ? 0 : pit.u - before.u, speed, 0, 0, pit.slope);
    else this.safetyWheels.update(this.track, pose);
    this.safetyCar.setWheels(this.safetyWheels);
    const braking = acceleration < -5;
    before.u = pit?.u ?? null;
    before.flap += ((braking ? 1 : 0) - before.flap) * (snap ? 1 : 1 - Math.exp(-7 * dt));
    this.safetyCar.set({
      ...{
        signal,
        time,
        brake: acceleration < -2.5 ? 1 : 0,
        lights: !parked,
        night: this.mood.night ? 1 : this.mood.rain ? 0.35 : 0.35 * this.gloom,
      },
      ...{ flap: before.flap, forward: acceleration },
      sideways: pit ? 0 : sample(this.track, this.track.curvature, pose.distance) * speed * speed * FX.ride.value,
    });
  }

  private applyCamera(c: CameraState): void {
    const cam = this.camera;
    const ux = Math.cos(c.head);
    const uz = Math.sin(c.head);
    cam.position.set(
      c.x - ux * Math.sin(c.tilt) * c.dist,
      c.y + Math.cos(c.tilt) * c.dist,
      c.z - uz * Math.sin(c.tilt) * c.dist,
    );
    cam.up.set(ux, 0, uz);
    cam.lookAt(c.x, c.y, c.z);
    cam.fov = FOV;
    cam.near = Math.max(0.5, c.dist * 0.22);
    cam.far = c.dist * 4 + 400;
    this.project();
  }

  /** Środek obrazu wypada w środku miejsca wolnego od paneli. */
  private project(): void {
    const { w, h } = this.size;
    const cam = this.camera;
    cam.aspect = w / h;
    const ox = -(this.free.x + this.free.w / 2 - w / 2);
    const oy = -(this.free.y + this.free.h / 2 - h / 2);
    cam.setViewOffset(w, h, ox, oy, w, h);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  private lightAndLine(c: CameraState, world: World): void {
    const size = clamp(c.dist * 0.42, 26, 1500);
    const [dx, dy, dz] = world.th.sunDir;
    const { sun } = world;
    world.light(FX.light.value);
    this.renderer.toneMappingExposure = toneOf(world.th.exposure * this.open, this.mood, FX.tone.value);
    sun.target.position.set(c.x, c.y, c.z);
    sun.position.set(c.x + dx * size * 2, c.y + dy * size * 2, c.z + dz * size * 2);
    const box = sun.shadow.camera;
    box.left = box.bottom = -size;
    box.right = box.top = size;
    box.near = 1;
    box.far = size * 4.5;
    box.updateProjectionMatrix();
    const wide = shadowWidth(this.mood, (2 * size) / Math.max(1, sun.shadow.mapSize.x), FX.soft.value);
    sun.shadow.radius = shadowOf(sun.userData['shade'] as number, wide);
    // szersza krawędź sięga dalej, więc potrzebuje większego odsunięcia, żeby bryła nie cieniowała samej siebie
    sun.shadow.normalBias = size * 0.0011 * (0.6 + 0.4 * wide);
    // rozmyty asfalt rozmywa też cień auta, więc im mocniejsze rozmycie, tym wyraźniejszy ostry cień na wierzchu
    setSun(sun, 0.6 * (sun.userData['shade'] as number) * smooth(0.05, 0.33, this.streak), this.carScale);
    const u = world.line.material.uniforms;
    u['uW']!.value = Math.max(7, c.dist * 0.0042);
    u['uA']!.value = smooth(620, 1300, c.dist);
    world.line.visible = u['uA']!.value > 0.01;
    // z daleka żółty odcinek widać na samej nitce toru
    const { yellow, time } = this.facts.flags;
    const lit = yellow.flatMap((until, k) => (until > time ? [k] : []));
    const each = this.track.length / Math.max(1, yellow.length);
    (u['uFlag']!.value as THREE.Vector3[]).forEach((flag, i) => {
      const k = lit[i];
      if (k === undefined) flag.set(0, 0, 0);
      else flag.set((k + 0.5) * each, each / 2 + 40, 1);
    });
  }

  private toScreen({ x, y, z }: { x: number; y: number; z: number }): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  private drawTags(poses: readonly CarPose[], followId: string, c: CameraState, dt: number): void {
    const far = c.dist > 420;
    const small = this.size.h < 520;
    this.tags.classList.toggle('far', far);
    const boxes: LabelBox[] = [];
    const anchors = new Map<string, { x: number; y: number }>();
    const visible: Rect = { x: 4, y: 4, w: this.size.w - 8, h: this.size.h - 8 };
    for (const pose of poses) {
      const p = this.where(pose);
      const a = this.toScreen(p);
      anchors.set(pose.id, a);
      const me = pose.id === this.playerId;
      const off = a.x < -40 || a.y < -40 || a.x > this.size.w + 40 || a.y > this.size.h + 40;
      const car = this.labels.get(pose.id)!;
      car.tag.hidden = off;
      if (off) {
        car.shift = null;
        continue;
      }
      const lift = far ? 0 : ((this.size.h * 3.1 * this.carScale) / (c.dist * 0.4617)) * 0.8 + (me ? 24 : 18);
      const w = far ? (me ? 46 : 34) : me ? 92 : pose.id === SAFETY_CAR_ID ? 44 : 80;
      const h = far ? (me ? 46 : 34) : me ? 33 : 30;
      boxes.push({ id: pose.id, x: a.x, y: a.y - lift, w, h, fixed: me });
      // sylwetka mojego auta jest przeszkodą dla cudzych podpisów
      if (me && !far) {
        const body = (this.size.h * 5 * this.carScale) / (c.dist * 0.4617);
        boxes.push({ id: 'body', x: a.x, y: a.y, w: body, h: body * 0.75, fixed: true });
      }
    }
    // 1. docelowe miejsca bez nakładania, 2. płynne dojście do nich, 3. jeszcze raz rozsunięcie,
    // bo podczas płynnego przejścia na drugą stronę podpisy mogłyby na siebie wjechać
    const targets = placeLabels(boxes, visible);
    const ease = 1 - Math.exp(-14 * dt);
    boxes.forEach((b, i) => {
      const car = this.labels.get(b.id);
      const a = anchors.get(b.id);
      if (!car || !a || b.fixed) return;
      const p = targets.get(b.id)!;
      const from = car.shift ?? { x: p.x - a.x, y: p.y - a.y };
      const x = a.x + from.x + (p.x - a.x - from.x) * ease;
      const y = a.y + from.y + (p.y - a.y - from.y) * ease;
      boxes[i] = { ...b, x, y };
    });
    if (far) {
      // nazwy pod kółkami i nazwy zakrętów są dodatkiem: znikają, gdy brakuje miejsca
      for (const b of [...boxes])
        boxes.push({ id: `name:${b.id}`, x: b.x, y: b.y + b.h / 2 + 11, w: 40, h: 17, optional: true });
      this.cornerTags.forEach(({ s }, i) => {
        const p = this.path.at(s, 0);
        const inner = this.path.at(s, Math.sign(sample(this.track, this.track.curvature, s)) * -(c.dist * 0.022));
        const q = this.toScreen(inner);
        const o = this.toScreen(p);
        boxes.push({
          id: `corner:${i}`,
          x: q.x + Math.sign(q.x - o.x) * 52,
          y: q.y,
          w: small ? 96 : 150,
          h: 20,
          optional: true,
        });
      });
    }
    const placed = placeLabels(boxes, visible);
    for (const [id, car] of this.labels) {
      const box = boxes.find((b) => b.id === id);
      if (!box) car.tag.hidden = true;
      const p = placed.get(id);
      const a = anchors.get(id);
      car.tag.classList.toggle('watched', id === followId);
      const showLink = !!box && !!p && !!a && far;
      car.link.style.display = car.dot.style.display = showLink ? '' : 'none';
      if (!box || !p || !a) continue;
      car.shift = { x: p.x - a.x, y: p.y - a.y };
      const { x, y } = p;
      car.tag.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
      car.tag.classList.toggle('noname', far && !placed.get(`name:${id}`)?.visible);
      if (showLink) {
        for (const [k, v] of Object.entries({ x1: a.x, y1: a.y, x2: x, y2: y })) car.link.setAttribute(k, v.toFixed(1));
        car.dot.setAttribute('cx', a.x.toFixed(1));
        car.dot.setAttribute('cy', a.y.toFixed(1));
        car.dot.setAttribute('r', id === this.playerId ? '6' : '5');
      }
    }
    this.cornerTags.forEach(({ el }, i) => {
      const p = placed.get(`corner:${i}`);
      el.hidden = !p?.visible;
      if (p?.visible) el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%)`;
    });
  }
}
