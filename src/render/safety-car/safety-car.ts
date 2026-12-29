/**
 * Safety Car: gotowy model w dwóch wersjach, światła, koła i ruchoma klapa skrzydła. Moduł tylko rysuje. O tym, kiedy auto
 * wyjeżdża, jak jedzie i jakie światła ma włączyć, decyduje gra.
 *
 * Model: przód to +X, góra +Y, metry, zero na asfalcie w połowie rozstawu osi. Bryła jest własna, zbudowana skryptem
 * z paczki modelu; w grze nie ma w niej żadnych cudzych plików ani znaków firmowych.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import contactMap from './cien.png?url';
import farModel from './far.glb?url';
import { ContactShadow, loadContact, mixShadows } from '../scene/contact.ts';
import { Glow, type Levels } from './glow.ts';
import { paintSafetyCar, type SafetyCarColours } from './paint.ts';
import raceModel from './race.glb?url';
import { RADIUS, SAFETY_CAR_WHEELS, type SafetyCarWheels } from './wheels.ts';

export type SafetyCarDetail = 'race' | 'far';
const DETAILS: readonly SafetyCarDetail[] = ['race', 'far'];

/** Długość i szerokość bez lusterek (m), do kamery, odstępów i minimapy. */
export const SAFETY_CAR_SIZE = { length: 4.78, width: 1.98, height: 1.43 } as const;

/** orange: zakaz wyprzedzania, green: wskazane auta mogą wyprzedzić, off: ostatnie okrążenie neutralizacji. */
export type Signal = 'orange' | 'green' | 'off';

export interface SafetyCarState {
  readonly signal: Signal;
  /** Siła hamowania 0..1. */
  readonly brake: number;
  /** Reflektory i światła pozycyjne. */
  readonly lights: boolean;
  /** 0 dzień, 1 noc: wielkość rozbłysków i światło na asfalcie. */
  readonly night: number;
  /** Czas wyścigu (s). Od niego zależy rytm błysków, więc u każdego gracza jest taki sam i staje razem z pauzą. */
  readonly time: number;
  /** Klapa skrzydła: 0 płaska, 1 postawiona, na przykład przy hamowaniu. */
  readonly flap?: number;
  /** Przyspieszenia (m/s²) wzdłuż i w poprzek, dodatnie do przodu i w prawo. Lekko przechylają nadwozie. */
  readonly forward?: number;
  readonly sideways?: number;
}

export type SafetyCarAssets = Readonly<Record<SafetyCarDetail, THREE.Object3D>> & {
  /** Mapa cienia kontaktowego. */
  readonly contact: THREE.Texture;
};

const WHEEL = ['FL', 'FR', 'RL', 'RR'] as const;
const FLAP_UP = 0.5;
const ROOF_PARTS = ['Roof', 'RoofA', 'RoofB', 'RoofG'];
/** Krycie rozmytej tarczy koła: około połowy przy 60 km/h, pełne powyżej 250 km/h. */
const blurMix = (blur: number): number => clamp((blur - 0.55) / 1.2, 0, 1);
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** Wczytuje model. Działa też w pliku otwartym z dysku, bo wszystko jest zapisane w stronie. */
export async function loadSafetyCar(): Promise<SafetyCarAssets> {
  // obraz malowania powstaje od razu, więc krój napisów musi być już wczytany
  await document.fonts?.load('900 100px "Archivo Variable"').catch(() => []);
  const one = async (url: string): Promise<THREE.Object3D> => {
    const root = (await new GLTFLoader().loadAsync(url)).scene.getObjectByName('SafetyCar')!;
    root.removeFromParent();
    return root;
  };
  const [race, far, contact] = await Promise.all([one(raceModel), one(farModel), loadContact(contactMap)]);
  return { race, far, contact };
}

/**
 * Rytm świateł, 0..1. Pomarańczowe błyskają na zmianę dwiema grupami, każda podwójnie; zielone świecą spokojniej.
 * Krótkie narastanie i dłuższe gaśnięcie wygląda jak prawdziwa lampa, a nie jak mruganie piksela.
 */
export function signalLevels(signal: Signal, time: number): Pick<Levels, 'a' | 'b' | 'green'> {
  const flash = (t: number, at: number, length: number): number => {
    const d = t - at;
    return d < 0 ? 0 : d < length ? 1 : Math.exp(-(d - length) * 22);
  };
  const t = ((time % 0.96) + 0.96) % 0.96;
  if (signal === 'orange') {
    const twice = (from: number): number => Math.max(flash(t, from, 0.13), flash(t, from + 0.22, 0.13));
    return { a: twice(0), b: twice(0.48), green: 0 };
  }
  if (signal === 'green') return { a: 0, b: 0, green: Math.max(flash(t, 0, 0.5), 0.12) };
  return { a: 0, b: 0, green: 0 };
}

interface Body {
  readonly root: THREE.Object3D;
  readonly chassis: THREE.Object3D;
  readonly flap: THREE.Object3D;
  readonly hubs: readonly THREE.Object3D[];
  readonly wheels: readonly THREE.Object3D[];
  readonly sharp: readonly THREE.Object3D[];
  readonly smear: ReadonlyArray<THREE.Mesh>;
  readonly roof: readonly THREE.Object3D[];
}

type Lamp = THREE.MeshStandardMaterial;
const lamp = (colour: string, glow: string): Lamp =>
  new THREE.MeshStandardMaterial({ color: colour, emissive: glow, emissiveIntensity: 0, roughness: 0.25 });

/** Dawny cień, do porównań w trybie deweloperskim. */
const OLD_SHADOW = 0.7;
let shadowTexture: THREE.Texture | undefined;
function shadowImage(): THREE.Texture {
  if (shadowTexture) return shadowTexture;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const x = c.getContext('2d')!;
  x.filter = 'blur(5px)';
  x.fillStyle = '#000';
  x.fillRect(12, 12, 104, 40);
  return (shadowTexture = new THREE.CanvasTexture(c));
}

export class SafetyCar {
  /** Obiekt do sceny. Położenie, obrót i skalę ustawia gra, tak jak w bolidzie. */
  readonly g = new THREE.Group();
  private readonly bodies: Readonly<Record<SafetyCarDetail, Body>>;
  private readonly glow = new Glow();
  private readonly paint: THREE.MeshPhysicalMaterial;
  private readonly simple: THREE.MeshStandardMaterial;
  private readonly smear: readonly THREE.MeshStandardMaterial[];
  private readonly glass: THREE.MeshStandardMaterial;
  /** Lekka wersja nie ma wnętrza, więc jej szyby są nieprzezroczyste. */
  private readonly darkGlass = new THREE.MeshStandardMaterial({ color: '#0a0c0f', roughness: 0.08 });
  private readonly lamps = {
    head: lamp('#c9d2dc', '#e9f0ff'),
    tail: lamp('#4a0709', '#ff0500'),
    a: lamp('#4a2203', '#ff7600'),
    b: lamp('#4a2203', '#ff7600'),
    green: lamp('#0a2f19', '#10ff50'),
  };
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly contact: ContactShadow;
  private roofBar = true;

  /** texture: bok obrazu malowania, 2048 albo 1024 na słabszy komputer. */
  constructor(assets: SafetyCarAssets, texture = 2048, colours?: SafetyCarColours) {
    const { map, surface } = paintSafetyCar(texture, colours);
    const look = { map, roughnessMap: surface, metalnessMap: surface, roughness: 1, metalness: 1, vertexColors: true };
    this.paint = new THREE.MeshPhysicalMaterial({
      ...look,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      clearcoatMap: surface,
    });
    this.simple = new THREE.MeshStandardMaterial(look);
    this.smear = WHEEL.map(() => new THREE.MeshStandardMaterial({ ...look, transparent: true, opacity: 0 }));
    this.glass = new THREE.MeshStandardMaterial({
      color: '#06080a',
      roughness: 0.06,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    for (const m of this.materials) {
      m.envMapIntensity = 0.85;
      m.userData['bolid'] = true; // widok gry nie nadpisuje wtedy siły odbić
    }
    this.bodies = {
      race: this.build(assets.race, this.paint, this.glass),
      far: this.build(assets.far, this.simple, this.darkGlass),
    };
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(5.5, 2.75).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: shadowImage(),
        transparent: true,
        depthWrite: false,
        opacity: OLD_SHADOW,
        polygonOffset: true,
        polygonOffsetFactor: -8,
        polygonOffsetUnits: -30,
      }),
    );
    this.shadow.position.set(-0.07, 0.04, 0);
    this.shadow.renderOrder = 8;
    this.contact = new ContactShadow(
      assets.contact,
      RADIUS,
      SAFETY_CAR_WHEELS.map(({ side, x, z }) => ({ x, z: z * side, half: 0.153 })),
    );
    this.g.add(this.shadow, this.contact.mesh, this.glow.group);
    this.show('race');
    this.setRoofBar(true);
  }

  private get materials(): THREE.MeshStandardMaterial[] {
    return [this.paint, this.simple, ...this.smear, this.glass, this.darkGlass, ...Object.values(this.lamps)];
  }

  private build(source: THREE.Object3D, paint: THREE.Material, glass: THREE.Material): Body {
    const root = source.clone();
    const at = (name: string): THREE.Mesh => root.getObjectByName(name) as THREE.Mesh;
    const { head, tail, a, b, green } = this.lamps;
    const wear: Record<string, THREE.Material> = {
      Body: paint,
      Flap: paint,
      Roof: paint,
      Glass: glass,
      Head: head,
      Tail: tail,
      BeaconA: a,
      BeaconB: b,
      WingA: a,
      WingB: b,
      WingG: green,
      RoofA: a,
      RoofB: b,
      RoofG: green,
    };
    for (const [name, material] of Object.entries(wear)) at(name).material = material;
    const sharp = WHEEL.map((w) => at(`Sharp_${w}`));
    const smear = WHEEL.map((w) => at(`Blur_${w}`));
    sharp.forEach((m) => (m.material = paint));
    smear.forEach((m, i) => (m.material = this.smear[i]!));
    for (const m of [at('Body'), at('Flap'), at('Glass'), at('Roof'), ...sharp]) m.castShadow = true;
    at('Glass').renderOrder = 1;
    this.g.add(root);
    return {
      root,
      chassis: at('Chassis'),
      flap: at('FlapHinge'),
      hubs: WHEEL.map((w) => at(`Hub_${w}`)),
      wheels: WHEEL.map((w) => at(`Wheel_${w}`)),
      sharp,
      smear,
      roof: ROOF_PARTS.map(at),
    };
  }

  /** Dokładna albo lekka wersja. Wszystkie części leżą w obu tak samo. */
  show(detail: SafetyCarDetail): void {
    for (const d of DETAILS) this.bodies[d].root.visible = d === detail;
  }

  /** Obie wersje naraz, z ostrymi i rozmytymi kołami: do przygotowania karty graficznej przed wyścigiem. */
  showAll(): void {
    this.setWheels({ angle: [0, 0, 0, 0], steer: [0, 0], blur: [0.5, 0.5, 0.5, 0.5] });
    for (const d of DETAILS) {
      const { root, sharp, smear } = this.bodies[d];
      for (const o of [root, ...sharp, ...smear]) o.visible = true;
    }
  }

  /** Belka świetlna na dachu, domyślnie założona. Dzisiejszy Safety Car w F1 jej nie ma, światła są tam tylko w skrzydle. */
  setRoofBar(on: boolean): void {
    this.roofBar = on;
    for (const d of DETAILS) for (const o of this.bodies[d].roof) o.visible = on;
    this.glow.setRoof(on);
  }

  get hasRoofBar(): boolean {
    return this.roofBar;
  }

  setWheels({ angle, steer, blur }: Pick<SafetyCarWheels, 'angle' | 'steer' | 'blur'>): void {
    for (const d of DETAILS) {
      const { hubs, wheels, sharp, smear } = this.bodies[d];
      wheels.forEach((w, i) => {
        w.rotation.z = -angle[i]!;
        // rozmyta tarcza najpierw prześwituje, a przy pełnej prędkości całkiem zastępuje ramiona
        const mix = blurMix(blur[i]!);
        smear[i]!.visible = mix > 0;
        sharp[i]!.visible = mix < 1;
      });
      hubs[0]!.rotation.y = -steer[0]!;
      hubs[1]!.rotation.y = -steer[1]!;
    }
    this.contact.setSteer(steer);
    this.smear.forEach((m, i) => {
      const mix = blurMix(blur[i]!);
      m.opacity = mix;
      if (m.transparent === mix < 1) return;
      m.transparent = mix < 1;
      m.needsUpdate = true;
    });
  }

  set({ signal, brake, lights, night, time, flap = 0, forward = 0, sideways = 0 }: SafetyCarState): void {
    mixShadows(this.shadow, OLD_SHADOW, this.contact);
    const { a, b, green } = signalLevels(signal, time);
    const stop = brake > 0.3 ? 1 : 0;
    const { lamps } = this;
    // nocą obraz jest ciemniejszy, więc te same lampy świecą słabiej i nie robią się białe
    const power = 1 - 0.45 * night;
    lamps.a.emissiveIntensity = 3.2 * a * power;
    lamps.b.emissiveIntensity = 3.2 * b * power;
    lamps.green.emissiveIntensity = 2.4 * green * power;
    lamps.head.emissiveIntensity = lights ? 2.6 : 0.25;
    lamps.tail.emissiveIntensity = stop ? 1.7 * power : lights ? 0.6 : 0;
    this.glow.set({ a, b, green, head: lights ? 0.2 + 0.8 * night : 0, tail: stop ? 1 : lights ? 0.22 : 0 }, night);
    for (const d of DETAILS) {
      const { chassis, flap: hinge } = this.bodies[d];
      hinge.rotation.z = -FLAP_UP * clamp(flap, 0, 1);
      // hamowanie pochyla nos, a zakręt przechyla nadwozie na zewnątrz; koła zostają na asfalcie
      chassis.rotation.z = clamp(forward * 0.0011, -0.014, 0.008);
      chassis.rotation.x = clamp(-sideways * 0.0016, -0.022, 0.022);
    }
  }

  dispose(): void {
    this.paint.map?.dispose();
    this.paint.roughnessMap?.dispose();
    for (const m of this.materials) m.dispose();
    this.contact.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.glow.dispose();
  }
}
