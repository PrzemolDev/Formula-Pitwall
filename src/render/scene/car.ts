/**
 * Bolid: gotowy model w dwóch wersjach (dokładna i lekka dla dalekiej kamery), ruchome koła, klapa DRS, światła
 * i malowanie gracza. Model wczytuje się raz, a wszystkie auta dzielą jego bryły.
 *
 * Model: przód to +X, góra +Y, metry. Pochodzenie i licencja są w docs/LICENCJE.md. Pliki przygotowuje
 * tools/bolid-tekstury.py.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Look } from '../../look/look.ts';
import type { Suspension } from '../suspension.ts';
import { WHEELS, type WheelMotion } from '../wheels.ts';
import contactMap from './bolid/cien.png?url';
import farModel from './bolid/far.glb?url';
import farZones from './bolid/far-strefy.jpg?url';
import raceModel from './bolid/race.glb?url';
import raceZones from './bolid/race-strefy.jpg?url';
import { ContactShadow, loadContact, mixShadows } from './contact.ts';
import { canvasTex } from './geo.ts';
import { helmetTexture, numberTexture, readPictures, type LiveryPainter, type Paintable } from './livery.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { scratched, shape, shellOf, WHOLE_CAR, type Scratches, type Shell, type Wreck } from './wreck.ts';
import { litByLamps } from './mood.ts';
import { TYRES, tyreMaterial, tyreTexture, type TyreMaterial } from './tyre.ts';

export type Detail = 'race' | 'far';
const DETAILS: readonly Detail[] = ['race', 'far'];
const FILES: Readonly<Record<Detail, { model: string; zones: string; size: number }>> = {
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
}
export type CarAssets = Readonly<Record<Detail, Level>> & {
  /** Bryły samych kół z lekkiej wersji, z lewej strony auta: na koła w rękach mechaników. */
  readonly wheels: { readonly front: THREE.BufferGeometry; readonly rear: THREE.BufferGeometry };
  /** Wszystkie cztery koła z dokładnej wersji: na koło urwane w wypadku. */
  readonly loose: readonly THREE.BufferGeometry[];
  /** Mapa cienia kontaktowego. */
  readonly contact: THREE.Texture;
};

const materialOf = (o: THREE.Object3D): Material => (o as THREE.Mesh<THREE.BufferGeometry, Material>).material;
const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh;

/** Wczytuje model. Działa też w pliku otwartym z dysku, bo wszystko jest zapisane w stronie. */
export async function loadCar(): Promise<CarAssets> {
  const one = async (detail: Detail): Promise<Level> => {
    const { model, zones: url, size } = FILES[detail];
    const [gltf, zones] = await Promise.all([
      new GLTFLoader().loadAsync(model),
      new THREE.TextureLoader().loadAsync(url),
    ]);
    zones.flipY = false;
    const root = gltf.scene.getObjectByName('RB22')!;
    root.removeFromParent();
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!isMesh(o)) return;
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
    return { root, solid, lights: shellOf(placed(LIGHTS)), parts, ground, zones, size };
  };
  const [race, far, contact] = await Promise.all([one('race'), one('far'), loadContact(contactMap)]);
  const wheel = (name: string): THREE.BufferGeometry => (far.root.getObjectByName(name) as THREE.Mesh).geometry;
  const loose = WHEEL.map((n) => (race.root.getObjectByName(n) as THREE.Mesh).geometry);
  return { race, far, wheels: { front: wheel('Wheel_FL'), rear: wheel('Wheel_RL') }, loose, contact };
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
  readonly group: THREE.Group;
  readonly chassis: THREE.Group;
  readonly paint: Material;
  readonly solid: THREE.Mesh;
  readonly lamps: THREE.Mesh;
  readonly scratches: Scratches;
  readonly flap: THREE.Object3D;
  readonly hubs: readonly THREE.Object3D[];
  readonly wheels: readonly THREE.Object3D[];
}

export class Car {
  readonly g = new THREE.Group();
  /** Czy malowanie czeka na narysowanie. */
  private dirty = true;
  /** Czy na karcie graficznej nie ma jeszcze żadnego malowania. */
  private blank = true;
  private look: Look;
  private name: string;
  private number: number;
  private readonly assets: CarAssets;
  private readonly painter: LiveryPainter;
  private readonly bodies: Readonly<Record<Detail, Body>>;
  private flat: number | null = null;
  private wreck: Wreck = WHOLE_CAR;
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
    this.helmet = own('Helmet');
    this.digits = own('Number');
    this.camera = own('TCam');
    this.camera.color.set('#15161a');
    this.bodies = { race: this.build(assets.race), far: this.build(assets.far) };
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

  private build({ root, solid, lights }: Level): Body {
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
    const scratches = scratched(paint);
    litByLamps(paint);
    const shell = new THREE.Mesh(solid.whole, paint);
    put(shell).castShadow = true;
    const lamps = new THREE.Mesh(lights.whole, this.lights);
    put(lamps);
    put(copy('Number'), this.digits);
    put(copy('Helmet'), this.helmet);
    put(copy('TCam'), this.camera);
    const flap = put(copy('RearWingFlap'), paint);
    const hubs = HUB.map((n) => put(copy(n), undefined, group));
    const wheels = WHEEL.map((n, i) => hubs[i]!.getObjectByName(n)!);
    wheels.forEach((w, i) => ((w as THREE.Mesh).material = this.tyres[i]!));
    for (const [i, n] of UPRIGHT.entries()) {
      const upright = hubs[i]!.getObjectByName(n);
      if (upright && isMesh(upright)) upright.material = paint;
    }
    for (const w of [flap, ...wheels]) w.castShadow = true;
    this.g.add(group);
    return { group, chassis, paint, solid: shell, lamps, scratches, flap, hubs, wheels };
  }

  /** Dokładna albo lekka wersja. Wszystkie części leżą w obu tak samo. */
  show(detail: Detail): void {
    for (const d of DETAILS) this.bodies[d].group.visible = d === detail;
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
      const levels = DETAILS.map((d) => this.assets[d]);
      const targets = this.painter.paint(levels, look, pictures);
      DETAILS.forEach((d, i) => (this.bodies[d].paint.map = targets[i]!.texture));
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
    for (const d of DETAILS) {
      const { hubs, wheels } = this.bodies[d];
      wheels.forEach((w, i) => (w.rotation.z = -angle[i]!));
      hubs[0]!.rotation.y = -steer[0]!;
      hubs[1]!.rotation.y = -steer[1]!;
    }
    this.tyres.forEach((m, i) => (m.blur.value = blur[i]!));
    this.contact.setSteer(steer);
  }

  /** Praca zawieszenia: uniesienie kół i ruch nadwozia względem asfaltu, siła 0..1. */
  setRide(wheels: readonly number[], { y, pitch, roll }: Suspension['body'], level: number): void {
    this.contact.setLift(wheels, level);
    for (const d of DETAILS) {
      const { chassis, hubs } = this.bodies[d];
      chassis.position.y = y * level;
      chassis.rotation.set(-roll * level, 0, pitch * level);
      hubs.forEach((h, i) => (h.position.y = HUB_HEIGHT + wheels[i]! * level));
    }
  }

  /** Zakłada koła z podanymi oponami; null zdejmuje koło podczas zmiany. */
  setTyres(fitted: ReadonlyArray<Compound | null>): void {
    fitted.forEach((c, i) => {
      if (c === this.fitted[i]) return;
      for (const d of DETAILS) this.bodies[d].wheels[i]!.visible = c !== null;
      if (c) this.tyres[i]!.map = tyreTexture(TYRES[c]);
    });
    this.contact.setWheels(fitted.map((c) => c !== null));
    this.fitted = [...fitted];
  }

  /** Koło z pękniętą oponą siada na obręczy; null: wszystkie całe. */
  setFlat(wheel: number | null): void {
    if (wheel === this.flat) return;
    this.flat = wheel;
    for (const d of DETAILS) this.bodies[d].wheels.forEach((w, i) => w.scale.copy(i === wheel ? FLAT : WHOLE));
  }

  /** Widoczne uszkodzenia. Obie wersje modelu wyglądają tak samo, więc zmiana kamery niczego nie naprawia. */
  setWreck(wreck: Wreck): void {
    if (wreck === this.wreck) return;
    this.wreck = wreck;
    for (const d of DETAILS) {
      const { solid, lamps, scratches, hubs, flap } = this.bodies[d];
      solid.geometry = shape(this.assets[d].solid, wreck);
      lamps.geometry = shape(this.assets[d].lights, wreck);
      scratches.value.set(...wreck.scratches);
      // koło odchyla się górą na zewnątrz, a lewa strona auta ma ujemne z
      hubs[0]!.rotation.x = -wreck.tilt[0];
      hubs[1]!.rotation.x = wreck.tilt[1];
      flap.visible = wreck.rear[0] < 2 || wreck.rear[1] < 2;
    }
  }

  /** rear: jasność czerwonych tylnych lamp, 0..1. */
  set({ open, rear }: { open: number; rear: number }): void {
    if (this.dirty) this.refresh();
    mixShadows(this.shadow, OLD_SHADOW, this.contact);
    this.open += (open - this.open) * 0.12;
    for (const d of DETAILS) this.bodies[d].flap.rotation.z = FLAP_OPEN * this.open;
    this.lights.emissive.set('#ff2a1c').multiplyScalar(rear);
  }

  dispose(): void {
    this.painting++;
    this.contact.dispose();
    const own = [this.lights, this.helmet, this.digits, this.camera, this.shadow.material, this.shadow.geometry];
    for (const x of [...own, ...this.tyres, ...this.painted, ...DETAILS.map((d) => this.bodies[d].paint)]) x.dispose();
  }
}
