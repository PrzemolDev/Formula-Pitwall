/**
 * Bolid: gotowy model w trzech wersjach (na zbliżenia, do wyścigu i lekka dla dalekiej kamery), ruchome koła, klapa DRS,
 * światła i malowanie gracza. Model wczytuje się raz, a wszystkie auta dzielą jego bryły.
 *
 * Model: przód to +X, góra +Y, metry. Pochodzenie i licencja są w docs/LICENCJE.md. Pliki przygotowuje
 * tools/bolid-tekstury.py.
 */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { deinterleaveGeometry, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Look } from '../../look/look.ts';
import type { HeldWheels } from '../pit/crew.ts';
import { NOSE, type LooseNose } from '../pit/moves.ts';
import type { Suspension } from '../suspension.ts';
import { WHEELS, type WheelMotion } from '../wheels.ts';
import contactMap from './bolid/cien.png?url';
import closeModel from './bolid/close.glb?url';
import closeZones from './bolid/close-strefy.jpg?url';
import farModel from './bolid/far.glb?url';
import farZones from './bolid/far-strefy.jpg?url';
import raceModel from './bolid/race.glb?url';
import raceZones from './bolid/race-strefy.jpg?url';
import { ContactShadow, loadContact, mixShadows } from './contact.ts';
import { canvasTex } from './geo.ts';
import { helmetTexture, numberTexture, readPictures, type LiveryPainter, type Paintable } from './livery.ts';
import type { Compound } from '../../sim/pit/state.ts';
import {
  bentLights,
  flapSag,
  flapShape,
  noHurt,
  noseShape,
  scratched,
  setHurt,
  shape,
  shellOf,
  WHOLE_CAR,
  type Shell,
  type Wreck,
} from './wreck.ts';
import { litByLamps } from './mood.ts';
import { closeWheel } from './rim.ts';
import { TYRES, tyreMaterial, tyreTexture, type TyreMaterial } from './tyre.ts';

export type Detail = 'close' | 'race' | 'far';
/** Wersje, które ma każde auto. Trzecia, na zbliżenia, powstaje dopiero dla auta, któremu kamera się przygląda. */
const ALWAYS = ['race', 'far'] as const;
const FILES: Readonly<Record<Detail, { model: string; zones: string; size: number }>> = {
  close: { model: closeModel, zones: closeZones, size: 2048 },
  race: { model: raceModel, zones: raceZones, size: 1024 },
  far: { model: farModel, zones: farZones, size: 512 },
};

/** Zero modelu leży w połowie rozstawu osi, a środek auta w grze w połowie długości. */
const CENTRE = 0.24;
/** Wysokość osi koła na modelu (m). */
const HUB_HEIGHT = 0.354;
/** Kąt otwartej klapy: podnosi się jej przednia krawędź. */
const FLAP_OPEN = 0.5;
/** Pęknięta opona: koło mniejsze o ścianę opony. */
const FLAT = new THREE.Vector3(0.8, 0.8, 1);
const WHOLE = new THREE.Vector3(1, 1, 1);
const ENV = 0.7;

/** Kolejność taka jak w WHEELS: przód lewy, przód prawy, tył lewy, tył prawy. */
const WHEEL = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
const HUB = ['Steer_FL', 'Steer_FR', 'Hub_RL', 'Hub_RR'];
const UPRIGHT = ['Upright_FL', 'Upright_FR'];
/** Części nadwozia mają wspólny materiał, więc cały bolid rysuje się jednym wywołaniem. */
const SOLID = [
  'Body',
  'Nose',
  'Mirror_L',
  'Mirror_R',
  'FrontWing',
  'FrontWing_TipL',
  'FrontWing_TipR',
  'RearWing',
  'RearWing_EndL',
  'RearWing_EndR',
  'Floor_EdgeL',
  'Floor_EdgeR',
];
const LIGHTS = ['RainLight', 'RainLight_L', 'RainLight_R'];

type Material = THREE.MeshStandardMaterial;
interface Level extends Paintable {
  readonly root: THREE.Object3D;
  readonly solid: Shell;
  readonly lights: Shell;
  /** Cztery koła złożone w jedną bryłę, tylko w dalekiej wersji. */
  readonly joined: THREE.BufferGeometry | null;
}
export type CarAssets = Readonly<Record<(typeof ALWAYS)[number], Level>> & {
  /** Wersja na zbliżenia: doczytuje się w tle, więc przez pierwszą chwilę jej nie ma. */
  close: Level | null;
  /** Bryły samych kół z lekkiej wersji, z lewej strony auta: na koła w rękach mechaników. */
  readonly wheels: HeldWheels;
  /** To samo z wersji na zbliżenia. */
  closeWheels: HeldWheels | null;
  /** Wszystkie cztery koła z dokładnej wersji: na koło urwane w wypadku. */
  readonly loose: readonly THREE.BufferGeometry[];
  /** Mapa cienia kontaktowego. */
  readonly contact: THREE.Texture;
};

const materialOf = (o: THREE.Object3D): Material => (o as THREE.Mesh<THREE.BufferGeometry, Material>).material;
const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh;

/** Wczytuje jedną wersję modelu. Działa też w pliku otwartym z dysku, bo wszystko jest zapisane w stronie. */
async function loadLevel(detail: Detail): Promise<Level> {
  const { model, zones: url, size } = FILES[detail];
  const loader = new GLTFLoader();
  if (detail === 'close') loader.setMeshoptDecoder(MeshoptDecoder);
  const [gltf, zones] = await Promise.all([loader.loadAsync(model), new THREE.TextureLoader().loadAsync(url)]);
  zones.flipY = false;
  const root = gltf.scene.getObjectByName('RB22')!;
  root.removeFromParent();
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!isMesh(o)) return;
    // spakowana wersja trzyma kilka danych w jednym buforze, a tak nie da się złożyć części w jedną bryłę
    deinterleaveGeometry(o.geometry);
    const m = materialOf(o);
    m.envMapIntensity = ENV;
    m.userData['bolid'] = true;
  });
  // w lekkiej wersji część węzłów jest pusta
  const placed = (names: readonly string[]) =>
    names
      .map((n) => root.getObjectByName(n)!)
      .filter(isMesh)
      .map((m) => [m.name, m.geometry.clone().applyMatrix4(m.matrixWorld)] as const);
  const solid = shellOf(placed(SOLID));
  const others = ['RearWingFlap', ...UPRIGHT].map((n) => root.getObjectByName(n)!).filter(isMesh);
  const parts = [new THREE.Mesh(solid.whole), ...others.map((m) => new THREE.Mesh(m.geometry))];
  others.forEach((m, i) => parts[i + 1]!.matrix.copy(m.matrixWorld));
  const ground = materialOf(root.getObjectByName('Body')!).map!;
  const joined = detail === 'far' ? mergeGeometries(placed(WHEEL).map(([, g]) => g)) : null;
  return { root, solid, lights: shellOf(placed(LIGHTS)), parts, ground, zones, size, joined };
}

export async function loadCar(): Promise<CarAssets> {
  const [race, far, contact] = await Promise.all([loadLevel('race'), loadLevel('far'), loadContact(contactMap)]);
  const wheel = (name: string): THREE.BufferGeometry => (far.root.getObjectByName(name) as THREE.Mesh).geometry;
  const loose = WHEEL.map((n) => (race.root.getObjectByName(n) as THREE.Mesh).geometry);
  return {
    close: null,
    closeWheels: null,
    race,
    far,
    wheels: { front: wheel('Wheel_FL'), rear: wheel('Wheel_RL') },
    loose,
    contact,
  };
}

/** Doczytuje wersję na zbliżenia. Nic na nią nie czeka, a gdy się nie uda, gra pokazuje dalej wersję wyścigową. */
export async function loadCloseUp(assets: CarAssets): Promise<void> {
  const level = await loadLevel('close');
  for (const n of WHEEL) {
    const wheel = level.root.getObjectByName(n) as THREE.Mesh;
    const { geometry, plain } = closeWheel((assets.race.root.getObjectByName(n) as THREE.Mesh).geometry);
    wheel.geometry = geometry;
    wheel.userData['plain'] = plain;
  }
  // te same bufory, ale osobna bryła: szprychy znikają tylko na kręcącym się kole auta, a nie na trzymanym w rękach
  const held = (name: string): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    for (const [key, a] of Object.entries((level.root.getObjectByName(name) as THREE.Mesh).geometry.attributes))
      g.setAttribute(key, a);
    return g;
  };
  assets.closeWheels = { front: held('Wheel_FL'), rear: held('Wheel_RL') };
  assets.close = level;
}

/** Dawny cień: jeden rozmyty prostokąt. Zostaje do porównań w trybie deweloperskim. */
const OLD_SHADOW = 0.6;
let shadowTexture: THREE.Texture | undefined;
const shadowMaterial = (): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    map: (shadowTexture ??= canvasTex(128, 64, (x: CanvasRenderingContext2D) => {
      x.filter = 'blur(6px)';
      x.fillStyle = 'rgba(0,0,0,.95)';
      x.fillRect(14, 16, 100, 32);
    }) as THREE.Texture),
    transparent: true,
    depthWrite: false,
    opacity: OLD_SHADOW,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -30,
  });

interface Body {
  readonly level: Level;
  readonly group: THREE.Group;
  readonly chassis: THREE.Group;
  readonly paint: Material;
  readonly solid: THREE.Mesh;
  readonly lamps: THREE.Mesh;
  readonly flap: THREE.Object3D;
  readonly hubs: readonly THREE.Object3D[];
  readonly wheels: readonly THREE.Object3D[];
  /** Lakier nowego nosa w rękach mechaników: to samo malowanie, ale bez rys. Powstaje przy pierwszej wymianie. */
  clean: Material | null;
  /** Cztery koła jako jedna bryła, tylko w dalekiej wersji. */
  readonly joined: THREE.Mesh | null;
  /** Malowanie gracza na karcie graficznej; null, zanim powstanie. */
  livery: THREE.WebGLRenderTarget | null;
}

const step = new THREE.Matrix4();

export class Car {
  readonly g = new THREE.Group();
  /** Przody bolidu w rękach mechaników, w układzie stanowiska: stary i nowy. */
  readonly noses = new THREE.Group();
  private readonly held = [false, true].map((fresh) => {
    const mesh = new THREE.Mesh<THREE.BufferGeometry, Material>();
    mesh.castShadow = true;
    mesh.visible = false;
    mesh.userData['fresh'] = fresh;
    this.noses.add(mesh);
    return mesh;
  });
  /** Czy malowanie czeka na narysowanie. */
  private dirty = true;
  /** Czy na karcie graficznej nie ma jeszcze żadnego malowania. */
  private blank = true;
  private look: Look;
  private name: string;
  private number: number;
  private readonly assets: CarAssets;
  private readonly painter: LiveryPainter;
  private readonly bodies = new Map<Detail, Body>();
  private flat: number | null = null;
  private wreck: Wreck = WHOLE_CAR;
  /** Uszkodzenia tego auta dla karty graficznej, wspólne dla wszystkich jego wersji. */
  private readonly hurt = noHurt();
  /** Skręt kół z jazdy, do którego dochodzi skręcenie od uszkodzonego zawieszenia. */
  private steer: readonly number[] = [0, 0];
  private readonly tyres: TyreMaterial[];
  /** Co jest teraz na kołach; null to zdjęte koło. */
  private fitted: ReadonlyArray<Compound | null> = ['M', 'M', 'M', 'M'];
  private readonly lights: Material;
  private readonly helmet: Material;
  private readonly digits: Material;
  private readonly camera: Material;
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly contact: ContactShadow;
  private painted: Array<{ dispose(): void }> = [];
  private painting = 0;
  private open = 0;

  constructor(assets: CarAssets, painter: LiveryPainter, look: Look, number: number, name: string) {
    this.assets = assets;
    this.painter = painter;
    this.look = look;
    this.number = number;
    this.name = name;
    const own = (part: string): Material => materialOf(assets.race.root.getObjectByName(part)!).clone();
    this.tyres = WHEEL.map(() => tyreMaterial(TYRES.M));
    for (const t of this.tyres) {
      litByLamps(t);
      t.envMapIntensity = ENV;
      t.userData['bolid'] = true;
    }
    this.lights = own('RainLight');
    this.lights.emissiveMap = this.lights.map; // świecą same diody z tekstury
    this.lights.emissiveIntensity = 2.5;
    bentLights(this.lights, this.hurt);
    this.helmet = own('Helmet');
    this.digits = own('Number');
    this.camera = own('TCam');
    this.camera.color.set('#15161a');
    for (const d of ALWAYS) this.build(d, assets[d]);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 2.9).rotateX(-Math.PI / 2), shadowMaterial());
    this.shadow.position.y = 0.05;
    this.shadow.renderOrder = 8;
    this.contact = new ContactShadow(
      assets.contact,
      WHEELS[0].radius,
      WHEELS.map(({ front, side, x, z }) => ({ x: x + CENTRE, z: z * side, half: front ? 0.163 : 0.205 })),
    );
    this.contact.mesh.position.x = -CENTRE;
    this.g.add(this.shadow, this.contact.mesh);
    this.show('race');
  }

  private build(detail: Detail, level: Level): Body {
    const { root, solid, lights } = level;
    const group = new THREE.Group();
    group.position.x = -CENTRE;
    // nadwozie rusza się osobno, a koła zostają na asfalcie
    const chassis = new THREE.Group();
    group.add(chassis);
    const paint = materialOf(root.getObjectByName('Body')!).clone();
    const put = (o: THREE.Object3D, material?: Material, into = chassis): THREE.Object3D => {
      if (material && isMesh(o)) o.material = material;
      into.add(o);
      return o;
    };
    /** Kopia węzła z dziećmi; bryły i tekstury zostają wspólne. */
    const copy = (name: string): THREE.Object3D => root.getObjectByName(name)!.clone();
    scratched(paint, this.hurt);
    litByLamps(paint);
    const shell = new THREE.Mesh(solid.whole, paint);
    put(shell).castShadow = true;
    const lamps = new THREE.Mesh(lights.whole, this.lights);
    put(lamps);
    put(copy('Helmet'), this.helmet);
    // w dziesięciu autach drobiazgi kosztują: numer i kamera nad głową mają z daleka po parę pikseli, a cień kół i klapy
    // ginie w cieniu auta
    if (detail !== 'far') {
      put(copy('Number'), this.digits);
      put(copy('TCam'), this.camera);
    }
    const flap = put(copy('RearWingFlap'), paint);
    const hubs = HUB.map((n) => put(copy(n), undefined, group));
    const wheels = WHEEL.map((n, i) => hubs[i]!.getObjectByName(n)!);
    wheels.forEach((w, i) => ((w as THREE.Mesh).material = this.tyres[i]!));
    for (const [i, n] of UPRIGHT.entries()) {
      const upright = hubs[i]!.getObjectByName(n);
      if (upright && isMesh(upright)) upright.material = paint;
    }
    for (const w of detail === 'close' ? [flap, ...wheels] : detail === 'race' ? wheels : []) w.castShadow = true;
    const joined = level.joined && new THREE.Mesh(level.joined, this.tyres[0]);
    if (joined) group.add(joined);
    this.g.add(group);
    const body: Body = {
      level,
      group,
      chassis,
      paint,
      solid: shell,
      lamps,
      flap,
      hubs,
      wheels,
      joined,
      clean: null,
      livery: null,
    };
    this.bodies.set(detail, body);
    this.join();
    return body;
  }

  /**
   * Wersja na ekranie. Wszystkie części leżą w każdej tak samo, więc zmiana nie przesuwa kół ani numerów. Wersja na
   * zbliżenia powstaje przy pierwszym wezwaniu, a do chwili, gdy ma malowanie, zastępuje ją wyścigowa.
   */
  show(detail: Detail): void {
    if (detail === 'close' && !this.bodies.has('close') && this.assets.close) this.addCloseUp(this.assets.close);
    const shown = detail === 'close' && !this.bodies.get('close')?.livery ? 'race' : detail;
    for (const [d, { group }] of this.bodies) group.visible = d === shown;
  }

  /**
   * Daleko nie widać skrętu ani obrotu kół, więc cztery rysują się naraz: przy dziesięciu autach to kilkanaście poleceń
   * mniej. Auto z różnymi oponami, bez koła, z pękniętą oponą albo krzywym zawieszeniem ma każde koło osobno.
   */
  private join(): void {
    const { tilt, toe } = this.wreck;
    const plain = this.flat === null && ![...tilt, ...toe].some(Boolean);
    const same = this.fitted[0] !== null && this.fitted.every((c) => c === this.fitted[0]);
    for (const { joined, hubs } of this.bodies.values()) {
      if (!joined) continue;
      joined.visible = plain && same;
      for (const hub of hubs) hub.visible = !joined.visible;
    }
  }

  private addCloseUp(level: Level): void {
    const from = this.bodies.get('race')!;
    const to = this.build('close', level);
    // te same warstwy rysowania, żeby rozmycie ruchu omijało auto także z bliska
    to.group.traverse((o) => (o.layers.mask = from.solid.layers.mask));
    const same = (a: THREE.Object3D, b: THREE.Object3D): void => {
      b.position.copy(a.position);
      b.quaternion.copy(a.quaternion);
      b.scale.copy(a.scale);
      b.visible = a.visible;
    };
    same(from.chassis, to.chassis);
    same(from.flap, to.flap);
    from.hubs.forEach((h, i) => same(h, to.hubs[i]!));
    from.wheels.forEach((w, i) => same(w, to.wheels[i]!));
    this.damage(to);
    if (!this.blank) this.refresh();
  }

  /** Zwalnia wersję na zbliżenia, gdy kamera zajęła się innym autem: jej malowanie zajmuje na karcie ponad 20 MB. */
  leaveCloseUp(): void {
    const body = this.bodies.get('close');
    if (!body) return;
    this.g.remove(body.group);
    body.livery?.dispose();
    body.paint.dispose();
    body.clean?.dispose();
    for (const mesh of this.held) mesh.visible = false;
    this.bodies.delete('close');
    this.show('race');
  }

  setLook(look: Look, name: string, number: number): void {
    // ten sam wygląd przychodzi co chwilę razem ze stanem pokoju
    if (look === this.look && name === this.name && number === this.number) return;
    this.look = look;
    this.name = name;
    this.number = number;
    this.dirty = true;
  }

  /** Karta graficzna straciła tekstury (na przykład po uśpieniu komputera): trzeba je narysować jeszcze raz. */
  restore(): void {
    this.dirty = true;
    this.blank = true;
  }

  /** Maluje najwyżej raz na klatkę, nawet gdy gracz przesuwa suwak koloru. */
  private refresh(): void {
    this.dirty = false;
    const { look, name } = this;
    const turn = ++this.painting;
    const paint = (pictures: Awaited<ReturnType<typeof readPictures>>): void => {
      this.blank = false;
      const old = this.painted;
      const bodies = [...this.bodies.values()];
      const targets = this.painter.paint(
        bodies.map(({ level }) => level),
        look,
        pictures,
      );
      bodies.forEach((body, i) => {
        body.livery = targets[i]!;
        body.paint.map = body.livery.texture;
      });
      this.digits.map = numberTexture(look, this.number, name);
      this.helmet.map = helmetTexture(look.helmet);
      this.painted = [...targets, this.digits.map, this.helmet.map];
      for (const x of old) x.dispose();
      for (const image of pictures.values()) image.close();
    };
    if (!Object.values(look.sponsors).some((s) => 'image' in s)) return paint(new Map());
    // malowanie od zera nie czeka na obrazki, żeby auto nigdy nie było szare
    if (this.blank) paint(new Map());
    void readPictures(look).then((pictures) => {
      if (turn === this.painting) paint(pictures);
      else for (const image of pictures.values()) image.close();
    });
  }

  setWheels({ angle, steer, blur }: Pick<WheelMotion, 'angle' | 'steer' | 'blur'>): void {
    this.steer = steer;
    for (const { hubs, wheels } of this.bodies.values()) {
      wheels.forEach((w, i) => (w.rotation.z = -angle[i]!));
      this.aim(hubs);
    }
    this.tyres.forEach((m, i) => (m.blur.value = blur[i]!));
    // obraz kręcącej się felgi jest już rozmyty, a wypukłe szprychy migałyby na nim jak w lampie stroboskopowej
    this.bodies.get('close')?.wheels.forEach((w, i) => {
      const { geometry } = w as THREE.Mesh;
      geometry.setDrawRange(0, blur[i]! < 1 ? Infinity : (w.userData['plain'] as number));
    });
    this.contact.setSteer(this.aimed());
  }

  /** Uszkodzone koło ucieka przodem na zewnątrz. */
  private aimed(): readonly [left: number, right: number] {
    const { toe } = this.wreck;
    return [this.steer[0]! - toe[0], this.steer[1]! + toe[1]];
  }
  private aim(hubs: readonly THREE.Object3D[]): void {
    this.aimed().forEach((angle, i) => (hubs[i]!.rotation.y = -angle));
  }

  /** Praca zawieszenia: uniesienie kół i ruch nadwozia względem asfaltu, siła 0..1. */
  setRide(wheels: readonly number[], { y, pitch, roll }: Suspension['body'], level: number): void {
    this.contact.setLift(wheels, level);
    for (const { chassis, hubs } of this.bodies.values()) {
      chassis.position.y = y * level;
      chassis.rotation.set(-roll * level, 0, pitch * level);
      hubs.forEach((h, i) => (h.position.y = HUB_HEIGHT + wheels[i]! * level));
    }
  }

  /** Zakłada koła z podanymi oponami; null zdejmuje koło podczas zmiany. */
  setTyres(fitted: ReadonlyArray<Compound | null>): void {
    fitted.forEach((c, i) => {
      if (c === this.fitted[i]) return;
      for (const { wheels } of this.bodies.values()) wheels[i]!.visible = c !== null;
      if (c) this.tyres[i]!.map = tyreTexture(TYRES[c]);
    });
    this.contact.setWheels(fitted.map((c) => c !== null));
    this.fitted = [...fitted];
    this.join();
  }

  /** Pokazuje nosy trzymane przez mechaników, w malowaniu tego auta i z tą samą dokładnością co samo auto. */
  holdNoses(
    noses: readonly LooseNose[],
    frame: THREE.Matrix4 | null,
    ground: (ahead: number, right: number) => number = () => 0,
  ): void {
    this.noses.visible = noses.length > 0 && !!frame;
    if (!frame || !noses.length) return;
    const body = [...this.bodies.values()].find((b) => b.group.visible)!;
    const climb = Math.atan((ground(1.7, 0) - ground(-1.7, 0)) / 3.4);
    for (const mesh of this.held) {
      const fresh = mesh.userData['fresh'] as boolean;
      const nose = noses.find((n) => n.fresh === fresh);
      mesh.visible = !!nose;
      if (!nose) continue;
      mesh.geometry = noseShape(body.level.solid, fresh ? [0, 0] : this.wreck.front);
      mesh.material = fresh ? this.cleanPaint(body) : body.paint;
      mesh.layers.mask = body.solid.layers.mask;
      // bryła ma zero w środku modelu, a obraca się wokół środka nosa i razem z autem pochyla się na wzniesieniu
      const [x, y, z] = [NOSE[0] + nose.at[0], NOSE[1] + nose.at[1], NOSE[2] + nose.at[2]];
      mesh.matrixAutoUpdate = false;
      mesh.matrix
        .copy(frame)
        .multiply(step.makeTranslation(x, y + ground(x, z), z))
        .multiply(step.makeRotationZ(climb))
        .multiply(step.makeRotationY(-nose.turn))
        .multiply(step.makeTranslation(-CENTRE - NOSE[0], -NOSE[1], -NOSE[2]));
      mesh.matrixWorldNeedsUpdate = true;
    }
  }
  private cleanPaint(body: Body): Material {
    if (!body.clean) {
      body.clean = body.paint.clone();
      scratched(body.clean, noHurt());
      litByLamps(body.clean);
    }
    body.clean.map = body.paint.map;
    body.clean.envMapIntensity = body.paint.envMapIntensity;
    return body.clean;
  }

  /** Koło z pękniętą oponą siada na obręczy; null: wszystkie całe. */
  setFlat(wheel: number | null): void {
    if (wheel === this.flat) return;
    this.flat = wheel;
    for (const { wheels } of this.bodies.values()) wheels.forEach((w, i) => w.scale.copy(i === wheel ? FLAT : WHOLE));
    this.join();
  }

  /** Widoczne uszkodzenia. Każda wersja modelu wygląda tak samo, więc zmiana kamery niczego nie naprawia. */
  setWreck(wreck: Wreck): void {
    if (wreck === this.wreck) return;
    this.wreck = wreck;
    setHurt(this.hurt, wreck);
    this.contact.setSteer(this.aimed());
    this.contact.setTilt(-wreck.tilt[0], wreck.tilt[1]);
    for (const body of this.bodies.values()) this.damage(body);
    this.join();
  }
  private damage({ level, solid, lamps, hubs, flap }: Body): void {
    const { wreck } = this;
    solid.geometry = shape(level.solid, wreck);
    lamps.geometry = shape(level.lights, wreck);
    // koło odchyla się górą na zewnątrz, a lewa strona auta ma ujemne z
    hubs[0]!.rotation.x = -wreck.tilt[0];
    hubs[1]!.rotation.x = wreck.tilt[1];
    this.aim(hubs);
    flap.visible = wreck.rear[0] < 2 || wreck.rear[1] < 2;
    const own = level.root.getObjectByName('RearWingFlap')!;
    if (isMesh(flap) && isMesh(own)) flap.geometry = flapShape(own.geometry, wreck.rear);
    const { roll, down } = flapSag(wreck);
    flap.rotation.x = roll;
    flap.position.y = own.position.y - down;
  }

  /** Auto wisi na dźwigu, więc nie ma pod sobą cienia styku z ziemią. */
  aloft = false;

  /** rear: jasność czerwonych tylnych lamp, 0..1. */
  set({ open, rear }: { open: number; rear: number }): void {
    if (this.dirty) this.refresh();
    mixShadows(this.shadow, OLD_SHADOW, this.contact);
    if (this.aloft) this.shadow.visible = this.contact.mesh.visible = false;
    this.open += (open - this.open) * 0.12;
    for (const { flap } of this.bodies.values()) flap.rotation.z = FLAP_OPEN * this.open;
    this.lights.emissive.set('#ff2a1c').multiplyScalar(rear);
  }

  dispose(): void {
    this.painting++;
    this.contact.dispose();
    const own = [this.lights, this.helmet, this.digits, this.camera, this.shadow.material, this.shadow.geometry];
    const paints = [...this.bodies.values()].flatMap(({ paint, clean }) => (clean ? [paint, clean] : [paint]));
    for (const x of [...own, ...this.tyres, ...this.painted, ...paints]) x.dispose();
  }
}
