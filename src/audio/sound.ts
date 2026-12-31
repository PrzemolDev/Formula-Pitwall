/**
 * Dźwięk gry: ustawienia gracza, odblokowanie przez przeglądarkę i przeliczenie sceny na to, co słychać.
 * Tylko słucha wyścigu, więc nie ma wpływu na wynik ani na zgodność gry przez sieć.
 */
import { Drive, type Shift } from './drive.ts';
import type { ProfileId } from './engines.ts';
import { DRY, Mixer, type Cue } from './mixer.ts';
import { PitSounds, pitRevs, type HeardPit } from './pit.ts';
import { SafetySound, type HeardSafety } from './safety-car.ts';
import { RADIO_MODES, type LineId, type RadioMode, type Speaker } from './radio.ts';
import { loadRecordings, Surroundings } from './surroundings.ts';
import { voiceClip } from './voices.ts';

export interface SoundSettings {
  readonly on: boolean;
  readonly volume: number;
  /** Własny silnik, rywale, opony i efekty, otoczenie, radio. */
  readonly engines: number;
  readonly rivals: number;
  readonly effects: number;
  /** Mechanicy przy postoju. */
  readonly crew: number;
  readonly ambient: number;
  readonly radio: number;
  /** Brzmienie silnika: wybór tylko dla ucha tego gracza. */
  readonly profile: ProfileId;
  /** Ile mówi radio: tylko ważne, standard, pełne rozmowy albo same napisy. */
  readonly talk: RadioMode;
}
/** Ustawienia z suwakiem. */
export type Slider = Exclude<keyof SoundSettings, 'on' | 'profile' | 'talk'>;
export const DEFAULTS: SoundSettings = {
  ...{ on: true, volume: 0.7, engines: 0.8, rivals: 0.8, effects: 0.8, crew: 0.8, ambient: 0.8, radio: 0.9 },
  profile: 'v10',
  talk: 'standard',
};
const KEY = 'pitwall-dzwiek';

export interface HeardCar {
  readonly id: string;
  readonly speed: number;
  readonly acceleration: number;
  /** Metry od auta, na które patrzy kamera. */
  readonly away: number;
  /** Położenie na ekranie w metrach: ujemne po lewej. */
  readonly right: number;
  /** Tylko przy stałej kamerze: 1 auto jedzie prosto na słuchacza, -1 prosto od niego. */
  readonly facing?: number;
  /** Auto w alei serwisowej. */
  readonly pit?: HeardPit | null;
}
/** Wszystko, co trzeba wiedzieć o obrazie, żeby go udźwiękowić. */
export interface Scene {
  readonly cars: readonly HeardCar[];
  /** Śledzone auto z listy albo Safety Car. */
  readonly followed: string;
  readonly safety?: HeardSafety | null;
  /** Wysokość kamery (m). */
  readonly height: number;
  /** Przyspieszenie boczne śledzonego auta (m/s²) i czy ma zablokowane koło. */
  readonly cornering: number;
  readonly locked: boolean;
  /** Które przednie koło jest zablokowane: -1 lewe, 1 prawe, 0 oba albo nie wiadomo. */
  readonly lockedSide?: -1 | 0 | 1;
  /** Kamera stoi przy torze, zamiast jechać za autem. */
  readonly trackside?: boolean;
  /** Bliskość trybun, 0..1. */
  readonly stands: number;
  /** Ulewa: czy śledzone auto jest pod dachem boksu albo w tunelu (0..1), woda pod kołami i głębokość kałuży. */
  readonly rain?: {
    /** Jak mocno pada w tym miejscu, 0..1. */
    readonly falling: number;
    readonly pitRoof: number;
    readonly tunnel: number;
    readonly water: number;
    readonly puddle: number;
    /** Metry do auta z przodu, którego wodę zbiera śledzony bolid. */
    readonly ahead: number;
  } | null;
  /** Wnętrze tunelu 0..1, także na sucho: silniki odbijają się od ścian. */
  readonly tunnel?: number;
  /** Ile gazu dodają kierowcy na polach startowych, 0..1. */
  readonly revs: number;
  /** Przed startem: ekran startowy, pokój i chwila przed zapaleniem świateł. */
  readonly garage: boolean;
  /** Krok wyścigu razem z ułamkiem klatki: od niego zależy praca mechaników. */
  readonly step?: number;
}

/** Auto, na które patrzy kamera. */
const watched = (s: Scene): HeardCar | undefined =>
  s.safety && s.safety.id === s.followed ? s.safety : s.cars.find((c) => c.id === s.followed);

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
/** Prędkość dźwięku (m/s). */
const SPEED = 343;
/** Rywal trzy metry obok ma być słyszalnie z boku, a daleki nie może uciec całkiem do jednego ucha. */
export const stereo = (right: number, wide: number): number => (0.85 * right) / (Math.abs(right) + wide);
/** Auto, na które patrzy kamera, słychać zawsze, także z widoku całego toru. */
const LEAST_FOLLOWED = 0.17;

function readSettings(): SoundSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const number = (k: Slider): number => (typeof saved[k] === 'number' ? clamp(saved[k], 0, 1) : DEFAULTS[k]);
    return {
      on: saved['on'] !== false,
      volume: number('volume'),
      engines: number('engines'),
      rivals: number('rivals'),
      effects: number('effects'),
      crew: number('crew'),
      ambient: number('ambient'),
      radio: number('radio'),
      profile: saved['profile'] === 'v6' ? 'v6' : 'v10',
      talk: RADIO_MODES.find((m) => m === saved['talk']) ?? DEFAULTS.talk,
    };
  } catch {
    return DEFAULTS;
  }
}

/** Jak głośno i jak wyraźnie słychać auto z danej odległości. */
export function distanceMix(away: number, height: number): { level: number; clarity: number } {
  const d = Math.sqrt(away * away + (height * 0.35) ** 2);
  return { level: 1 / (1 + (d / 60) ** 1.5), clarity: clamp(15000 / (1 + d / 130), 700, 15000) };
}

/** Skrzynia biegów liczy stałymi krokami, więc przy 30 i 144 klatkach na sekundę zmienia biegi tak samo. */
const STEP = 1 / 60;

interface Heard {
  readonly drive: Drive;
  /** Ile czasu czeka na kolejny krok i ruch z poprzedniej klatki. */
  waiting: number;
  speed: number;
  acceleration: number;
  away: number;
  doppler: number;
  quiet: number;
  /** Doładowanie z poprzedniej klatki i czy gaz był wtedy wciśnięty. */
  pressed: boolean;
  /** Czy auto ma teraz własny głos w mikserze. */
  voiced: boolean;
}

/** Tyle aut naraz ma pełny silnik: śledzone i najbliższe. Przy większej stawce reszta to wspólny szum w tle. */
export const FULL_VOICES = 6;
/** Auto z głosem oddaje go dopiero, gdy inne jest wyraźnie bliżej (m), więc głosy nie przeskakują tam i z powrotem. */
const KEEP = 12;
/** Które auta dostają własny głos. */
export function fullVoices(
  cars: readonly HeardCar[],
  followed: string,
  had: (id: string) => boolean,
  limit = FULL_VOICES,
): Set<string> {
  if (cars.length <= limit) return new Set(cars.map((c) => c.id));
  const far = (c: HeardCar): number => (c.id === followed ? -1000 : c.away - (had(c.id) ? KEEP : 0));
  return new Set(
    [...cars]
      .sort((a, b) => far(a) - far(b))
      .slice(0, limit)
      .map((c) => c.id),
  );
}

/** Przesuwa skrzynię o czas klatki. Zwraca ostatnią zmianę biegu z tej klatki. */
export function advance(
  d: { readonly drive: Pick<Drive, 'update'> } & Pick<Heard, 'waiting' | 'speed' | 'acceleration'>,
  car: Pick<HeardCar, 'speed' | 'acceleration'>,
  dt: number,
  revs: number,
): Shift {
  const before = d.waiting;
  const steps = Math.floor((before + dt) / STEP + 1e-6);
  let shift: Shift = null;
  for (let k = 1; k <= steps; k++) {
    // ruch między klatkami jest prawie prosty, więc wystarcza interpolacja
    const part = clamp((k * STEP - before) / dt, 0, 1);
    const speed = d.speed + (car.speed - d.speed) * part;
    shift = d.drive.update(speed, d.acceleration + (car.acceleration - d.acceleration) * part, STEP, revs) ?? shift;
  }
  d.waiting = Math.max(0, before + dt - steps * STEP);
  d.speed = car.speed;
  d.acceleration = car.acceleration;
  return shift;
}

/** Przelicza scenę na głosy miksera. Nie wie, czy dźwięk leci do głośników, czy do pliku z próbką. */
export class Listener {
  private readonly mixer: Mixer;
  private readonly limit: number;
  private readonly drives = new Map<string, Heard>();
  private readonly pits: PitSounds;
  private readonly safety: SafetySound;
  /** Kałuża pod kołami z poprzedniej klatki. */
  private deep = 0;
  /** limit: ile aut naraz ma pełny silnik. */
  constructor(mixer: Mixer, limit = FULL_VOICES) {
    this.mixer = mixer;
    this.limit = limit;
    this.pits = new PitSounds(mixer);
    this.safety = new SafetySound(mixer);
  }

  frame(scene: Scene, dt: number): void {
    const { mixer } = this;
    const full = fullVoices(scene.cars, scene.followed, (id) => this.drives.get(id)?.voiced ?? false, this.limit);
    const rest = { power: 0, pan: 0, rpm: 0, clarity: 0 };
    for (const car of scene.cars) {
      const loud = this.engine(scene, car, dt, full.has(car.id));
      if (full.has(car.id)) continue;
      const { drive } = this.drives.get(car.id)!;
      const power = (loud * (0.25 + 0.75 * drive.throttle)) ** 2;
      rest.power += power;
      rest.pan += power * stereo(car.right, 14);
      rest.rpm += power * drive.rpm;
      rest.clarity += power * distanceMix(car.away, scene.height).clarity;
    }
    const { power } = rest;
    // moce się dodają, a wysokość, kierunek i barwa to średnia ważona tym, co słychać najgłośniej
    if (power > 0)
      mixer.crowd({
        ...{ level: Math.sqrt(power), pan: rest.pan / power, rpm: rest.rpm / power, clarity: rest.clarity / power },
      });
    else mixer.crowd({ level: 0, pan: 0, rpm: 9000, clarity: 2000 });
    this.safety.frame(scene, dt);
    const me = watched(scene);
    const near = me && scene.trackside ? passing(me.away) : distanceMix(0, scene.height).level;
    const speed = me?.speed ?? 0;
    const moving = clamp(speed / 20, 0, 1);
    const drive = me && (me === scene.safety ? this.safety.drive : this.drives.get(me.id)?.drive);
    const squeal = near * (scene.locked ? 1 : 0);
    const side = scene.lockedSide ?? 0;
    mixer.road({
      wind: near * clamp(speed / 92, 0, 1) ** 2,
      scrub: near * clamp((scene.cornering - 13) / 30, 0, 1) * moving,
      squealLeft: squeal * (side > 0 ? 0 : side < 0 ? 1 : 0.7),
      squealRight: squeal * (side < 0 ? 0 : side > 0 ? 1 : 0.7),
      roll: near * clamp(speed / 60, 0, 1) * (1 - 0.6 * (drive?.throttle ?? 0)),
      brakes: near * (drive?.braking ? clamp(-(me?.acceleration ?? 0) / 40, 0, 1) * moving : 0),
      speed,
    });
    // między garażami a murem dźwięk odbija się mocniej niż pod trybuną
    mixer.walls(me?.pit ? 1 : Math.max(scene.stands, 1.3 * (scene.tunnel ?? 0)));
    this.water(scene, near, speed);
    this.pits.frame(scene);
  }

  /** Oddaje wszystkie głosy silników. Następna klatka wyścigu założy je od nowa. */
  rest(): void {
    for (const [id, { voiced }] of this.drives) if (voiced) this.mixer.drop(id);
    this.drives.clear();
    this.safety.rest();
    this.mixer.crowd({ level: 0, pan: 0, rpm: 9000, clarity: 2000 });
    this.mixer.road({ wind: 0, scrub: 0, squealLeft: 0, squealRight: 0, roll: 0, brakes: 0, speed: 0 });
    this.mixer.water(DRY);
  }

  private water({ rain }: Scene, near: number, speed: number): void {
    const { mixer } = this;
    if (!rain) {
      this.deep = 0;
      return mixer.water(DRY);
    }
    const { falling, pitRoof, tunnel, water, puddle, ahead } = rain;
    const fast = clamp(speed / 75, 0, 1);
    mixer.water({
      // z góry słychać ulewę nad całym torem, a w tunelu zostaje tylko jej echo
      rain: falling * (0.62 + 0.38 * near) * (1 - 0.88 * tunnel) * (1 - 0.55 * pitRoof),
      roof: falling * pitRoof * (0.4 + 0.6 * near),
      tyres: near * water * fast ** 0.8,
      through: near * water * fast * clamp(1 - ahead / 45, 0, 1),
    });
    // jedno uderzenie na kałużę, a nie na klatkę
    if (puddle > 0.45 && this.deep <= 0.45 && speed > 8) mixer.splash(near * clamp(puddle * fast * 1.3, 0, 1));
    this.deep = puddle;
  }

  /** full: auto ma własny głos. Zwraca, jak głośno je słychać. */
  private engine(scene: Scene, car: HeardCar, dt: number, full: boolean): number {
    const { mixer } = this;
    let d = this.drives.get(car.id);
    if (!d) {
      const { away, speed, acceleration } = car;
      d = {
        drive: new Drive(),
        away,
        doppler: 1,
        quiet: 0,
        pressed: false,
        waiting: 0,
        speed,
        acceleration,
        voiced: false,
      };
      this.drives.set(car.id, d);
    }
    const shift = advance(d, car, dt, car.pit ? pitRevs(car.pit, scene.step ?? 0) : scene.revs);
    // przy zmianie kamery odległość skacze, a to nie jest ruch auta
    const closing = Math.abs(car.away - d.away) < 12 ? (d.away - car.away) / dt : 0;
    d.away = car.away;
    const most = scene.trackside ? 100 : 60;
    d.doppler += (SPEED / (SPEED - clamp(closing, -most, most)) - d.doppler) * (1 - Math.exp(-dt / 0.05));
    const followed = car.id === scene.followed;
    const { level, clarity } = distanceMix(car.away, scene.height);
    const { rpm, throttle, spool, electric, braking } = d.drive;
    const loud = scene.trackside ? passing(car.away) : followed ? Math.max(LEAST_FOLLOWED, level) : level * RIVAL;
    if (!full) {
      if (d.voiced) mixer.drop(car.id);
      d.voiced = false;
      return loud;
    }
    d.voiced = true;
    mixer.car(car.id, {
      ...{ rpm, throttle, spool, electric, braking, doppler: d.doppler },
      clarity: scene.trackside ? clamp(15000 / (1 + car.away / 160), 700, 15000) : clarity,
      level: loud,
      pan: scene.trackside ? stereo(car.right, 14) : followed ? 0 : stereo(car.right, 3.5),
      mine: followed,
      speed: car.speed,
      facing: scene.trackside ? (car.facing ?? 0) : 0,
    });
    mixer.limit(car.id, car.pit?.limiter === true && car.speed > 5 && Math.abs(car.acceleration) < 2.5);
    if (shift) mixer.shift(car.id, shift);
    const pressed = throttle > 0.6;
    if (d.pressed && !pressed) mixer.release(car.id, 0.05 + 0.09 * spool);
    d.pressed = pressed;
    // lekkie trzaski z wydechu po odjęciu gazu przy wysokich obrotach
    d.quiet -= dt;
    if (braking && rpm > 8500 && d.quiet <= 0) {
      d.quiet = 0.12 + Math.random() * 0.45;
      mixer.crackle(car.id, 0.04 + Math.random() * 0.1);
    }
    return loud;
  }
}
/** Szyny, które milkną poza wyścigiem. */
const SILENT = { engines: 0, rivals: 0, crew: 0, ambient: 0, radio: 0 } as const;
/** Rywal obok jest trochę cichszy od obserwowanego auta. */
const RIVAL = 0.95;
/** Głośność auta mijającego stałą kamerę: 100 m dalej jest około 14 dB cichsze. */
export const passing = (away: number): number => 1.7 / (1 + (away / 28) ** 1.15);

export class GameSound implements Speaker {
  settings = readSettings();
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private listener: Listener | null = null;
  private surroundings: Surroundings | null = null;
  private stands = 0;
  private spoken = 0;
  private resting = false;
  /** Wołane, gdy zmieni się coś, co widać w panelu. */
  onChange: () => void = () => undefined;

  /** Przeglądarka pozwala włączyć dźwięk dopiero po kliknięciu, dotknięciu albo naciśnięciu klawisza. */
  listen(signal: AbortSignal): void {
    const wake = (): void => this.wake();
    for (const type of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(type, wake, { signal });
    document.addEventListener('visibilitychange', () => this.apply(), { signal });
  }

  /** Czy dźwięk jest włączony, ale przeglądarka czeka jeszcze na pierwsze kliknięcie. */
  get waiting(): boolean {
    return this.settings.on && this.ctx?.state !== 'running';
  }

  set(change: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...change };
    this.mixer?.use(this.settings.profile);
    this.apply();
    try {
      localStorage.setItem(KEY, JSON.stringify(this.settings));
    } catch {
      // brak zapisu nie przeszkadza w grze
    }
  }

  cue(name: Cue): void {
    if (!this.settings.on || this.ctx?.state !== 'running' || document.hidden) return;
    this.mixer?.cue(name);
    if (name === 'go' || name === 'finish') this.surroundings?.cheer(0.55);
    else if (name === 'good' && this.stands > 0.3) this.surroundings?.cheer(0.4);
  }

  /** Kontakt aut. Z daleka słychać go ciszej. */
  hit(strength: number, near: boolean): void {
    if (!this.settings.on || this.ctx?.state !== 'running' || document.hidden) return;
    this.mixer?.hit(near ? strength : strength * 0.25);
  }

  /** Kwestia przez radio. Nagranie dekoduje się raz, przy pierwszym użyciu. */
  say(id: LineId): void {
    const { ctx } = this;
    const order = ++this.spoken;
    if (!ctx || !this.settings.on || ctx.state !== 'running' || document.hidden) return;
    void voiceClip(ctx, id).then(
      (clip) => {
        // zanim nagranie się wczytało, rozmowa mogła już zostać przerwana
        if (clip && order === this.spoken) this.mixer?.say(clip);
      },
      () => undefined,
    );
  }
  /** Głośność głosu w radiu (0..1) albo null, gdy go nie słychać: dźwięk wyłączony, wyciszony albo czeka na kliknięcie. */
  get voiceLevel(): number | null {
    const { on, volume, radio } = this.settings;
    if (!this.mixer || !on || !volume || !radio || this.ctx?.state !== 'running' || document.hidden) return null;
    // fala pokazuje rytm mowy, a nie ustawienie suwaka
    return Math.min(1, this.mixer.voiceLevel / Math.max(0.2, radio));
  }
  hush(): void {
    this.spoken++;
    this.mixer?.hush();
  }

  /** Menu, garaż i pauza: cichnie tor, a zostają tylko krótkie sygnały. Silniki przestają też obciążać komputer. */
  rest(on: boolean): void {
    if (on === this.resting) return;
    this.resting = on;
    if (on) this.listener?.rest();
    this.apply();
  }

  frame(scene: Scene, dt: number): void {
    if (this.resting || !this.listener || this.ctx?.state !== 'running' || dt <= 0) return;
    this.listener.frame(scene, dt);
    const near = distanceMix(0, scene.height).level;
    const speed = watched(scene)?.speed ?? 0;
    const { stands, garage } = scene;
    this.stands = stands;
    this.surroundings?.frame({ stands, near, speed, garage }, dt);
  }

  private wake(): void {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return;
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const mixer = (this.mixer = new Mixer(this.ctx, this.settings.profile));
      this.listener = new Listener(mixer);
      // bez nagrań gra dalej ma silniki i sygnały, więc błąd dekodowania nie zatrzymuje dźwięku
      void loadRecordings(this.ctx).then(
        (recordings) => (this.surroundings = new Surroundings(mixer, recordings)),
        () => undefined,
      );
      this.ctx.onstatechange = () => {
        this.apply();
        this.onChange();
      };
      this.apply();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }

  private apply(): void {
    const { on, volume } = this.settings;
    // w ukrytej karcie obraz stoi, więc silniki też milkną
    const master = on && !document.hidden ? volume * volume * 1.4 : 0;
    this.mixer?.volume(master, this.resting ? { ...this.settings, ...SILENT } : this.settings);
  }
}
