/** Połączenia Web Audio: silniki aut, opony, wiatr, otoczenie i sygnały. Dostaje gotowe liczby i tylko je odtwarza. */
import {
  anchorMix,
  engineBankLoop,
  heardRpm,
  PROFILES,
  type EngineProfile,
  type EngineSound,
  type ProfileId,
} from './engines.ts';
import { SAFETY_ENGINE } from './safety-car.ts';
import {
  clank,
  click,
  gunLoop,
  kerbLoop,
  noiseLoop,
  pop,
  rainLoop,
  RATE,
  squealLoop,
  TEETH_PER_SECOND,
  thud,
} from './synth.ts';

/** engines: auto, na które patrzy kamera; rivals: pozostałe. */
export type Bus = 'engines' | 'rivals' | 'effects' | 'crew' | 'ambient' | 'radio';
export const BUSES: readonly Bus[] = ['engines', 'rivals', 'effects', 'crew', 'ambient', 'radio'];

/** Co słychać z jednego auta w tej klatce. */
export interface CarSound {
  readonly rpm: number;
  readonly throttle: number;
  /** 0..1, już po uwzględnieniu odległości. */
  readonly level: number;
  /** -1 lewo, 1 prawo. */
  readonly pan: number;
  /** Przytłumienie wysokich tonów przez odległość: najwyższa słyszalna częstotliwość (Hz). */
  readonly clarity: number;
  /** Zmiana wysokości przy mijaniu (efekt Dopplera), 1 bez zmiany. */
  readonly doppler: number;
  readonly mine: boolean;
  /** Turbina 0..1 i napęd elektryczny od -1 (odzysk) do 1 (wspomaganie), patrz Drive. */
  readonly spool: number;
  readonly electric: number;
  readonly braking: boolean;
  /** Prędkość (m/s): od niej zależy ton odzysku energii. */
  readonly speed: number;
  /** 1: auto nadjeżdża i słychać je od przodu, -1: oddala się i słychać wydech, 0: kamera jedzie razem z nim. */
  readonly facing: number;
  /** Safety Car: własny silnik, a rpm to jego prawdziwe obroty. */
  readonly road?: boolean;
}
/** Opony i wiatr przy aucie, na które patrzy kamera, każde 0..1. */
export interface RoadSound {
  readonly wind: number;
  readonly scrub: number;
  /** Pisk zablokowanego koła, osobno lewe i prawe. */
  readonly squealLeft: number;
  readonly squealRight: number;
  /** Toczenie opon i szorstki ton hamulców. */
  readonly roll: number;
  readonly brakes: number;
  /** Prędkość (m/s). */
  readonly speed: number;
}
/** Ulewa przy aucie, na które patrzy kamera, każde 0..1. */
export interface WaterSound {
  /** Deszcz na otwartej przestrzeni i na dachu. */
  readonly rain: number;
  readonly roof: number;
  /** Mokre toczenie opon. */
  readonly tyres: number;
  /** Jazda przez wodę wyrzuconą przez auto z przodu. */
  readonly through: number;
}
export const DRY: WaterSound = { rain: 0, roof: 0, tyres: 0, through: 0 };
export type Cue =
  'light' | 'go' | 'good' | 'bad' | 'plain' | 'tap' | 'refused' | 'lost' | 'back' | 'join' | 'lastLap' | 'finish';

interface Tone {
  readonly source: OscillatorNode;
  readonly gain: GainNode;
}
interface Voice {
  /** Brzmienie, z którego powstały pętle. */
  readonly engine: EngineSound;
  /** Pętle dla kolejnych obrotów, pod gazem i bez gazu. */
  readonly loops: ReadonlyArray<Record<'power' | 'coast', { source: AudioBufferSourceNode; gain: GainNode }>>;
  readonly gears: Tone;
  readonly boost: Tone;
  readonly harvest: Tone;
  /** Świst turbiny to wąski szum, a nie czysty ton: stały gwizd szybko męczy. */
  readonly turbo: { readonly filter: BiquadFilterNode; readonly gain: GainNode };
  readonly shift: GainNode;
  readonly tone: BiquadFilterNode;
  readonly shelf: BiquadFilterNode;
  readonly pan: StereoPannerNode;
  readonly out: GainNode;
  /** To samo auto raz jest śledzone, a raz nie, zależnie od kamery: każda grupa ma swój suwak. */
  readonly own: GainNode;
  readonly rival: GainNode;
  /** Wszystko, co gra bez końca i trzeba zatrzymać, gdy auto odjedzie. */
  readonly sources: readonly AudioScheduledSourceNode[];
  /** Ogranicznik w alei: przerywany zapłon. Powstaje dopiero przy pierwszym zjeździe. */
  limiter: Tone | null;
}
/** Jedno uderzenie albo krótka praca narzędzia przy aucie. */
export interface Knock {
  readonly sound: 'gun' | 'thud' | 'clank' | 'click' | 'air' | 'rub';
  readonly level: number;
  readonly pan: number;
  readonly rate: number;
  /** Ile trwa (s). Uderzenia wybrzmiewają same. */
  readonly length?: number;
  /** Opóźnienie względem teraz (s). */
  readonly after: number;
}
/** Zbiorowy szum dalekich aut, które nie mają własnego głosu. */
export interface FieldSound {
  readonly level: number;
  readonly pan: number;
  readonly clarity: number;
  readonly rpm: number;
}

type Filters = ReadonlyArray<readonly [BiquadFilterType, number, number, number?]>;
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
/** Rozstawienie kół auta w stereo i ściszenie świata, gdy mówi radio (około 7 dB). */
const SIDE = 0.45;
const DUCK = 0.45;

/** Czas dochodzenia do nowej wartości (s): krócej słychać trzaski, dłużej silnik się spóźnia. */
const EASE = 0.025;

/** Nuty sygnałów: częstotliwość (Hz), początek (s), długość (s), głośność. */
const TUNES: Readonly<Record<Exclude<Cue, 'tap'>, ReadonlyArray<readonly [number, number, number, number]>>> = {
  light: [[494, 0, 0.16, 0.5]],
  go: [
    [988, 0, 0.55, 0.5],
    [1482, 0, 0.4, 0.18],
  ],
  good: [
    [660, 0.05, 0.1, 0.34],
    [990, 0.15, 0.2, 0.34],
  ],
  bad: [
    [520, 0.05, 0.1, 0.36],
    [370, 0.15, 0.22, 0.36],
  ],
  plain: [[620, 0.05, 0.12, 0.26]],
  refused: [
    [250, 0, 0.09, 0.32],
    [250, 0.13, 0.12, 0.32],
  ],
  lost: [
    [560, 0, 0.18, 0.4],
    [420, 0.2, 0.18, 0.4],
    [280, 0.4, 0.4, 0.4],
  ],
  back: [
    [420, 0, 0.12, 0.34],
    [560, 0.13, 0.12, 0.34],
    [840, 0.26, 0.26, 0.34],
  ],
  join: [
    [740, 0, 0.1, 0.26],
    [932, 0.1, 0.2, 0.26],
  ],
  lastLap: [
    [784, 0, 0.12, 0.36],
    [784, 0.18, 0.12, 0.36],
    [1175, 0.36, 0.34, 0.36],
  ],
  finish: [
    [523, 0, 0.16, 0.34],
    [659, 0.14, 0.16, 0.34],
    [784, 0.28, 0.16, 0.34],
    [1047, 0.42, 0.7, 0.36],
    [784, 0.42, 0.7, 0.2],
  ],
};
/** Te sygnały przychodzą „przez radio”, więc poprzedza je krótki trzask. */
const RADIO: ReadonlySet<Cue> = new Set(['good', 'bad', 'plain', 'lastLap']);

interface Side {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

export class Mixer {
  private readonly ctx: BaseAudioContext;
  private readonly master: GainNode;
  private readonly buses: Readonly<Record<Bus, GainNode>>;
  private readonly voices = new Map<string, Voice>();
  private readonly buffers: Readonly<
    Record<'noise' | 'pop' | 'click' | 'squeal' | 'kerb' | 'gun' | 'thud' | 'clank', AudioBuffer>
  >;
  private profile: EngineProfile;
  private banks: ReadonlyArray<Record<'power' | 'coast', AudioBuffer>>;
  /** Pętle obu silników: drugi liczy się dopiero, gdy gracz go wybierze. */
  private readonly made = new Map<ProfileId, Mixer['banks']>();
  /** Pętle Safety Cara, patrz prepareSafety. */
  private readonly safety: Array<Mixer['banks'][number]> = [];
  /** Policzona pętla pod gazem, która czeka na swoją parę. */
  private safetyPower: AudioBuffer | null = null;
  private field: {
    readonly sources: readonly AudioBufferSourceNode[];
    readonly tone: BiquadFilterNode;
    readonly pan: StereoPannerNode;
    readonly gain: GainNode;
  } | null = null;
  private started = 0;
  private speech: { readonly gain: GainNode; readonly source: AudioBufferSourceNode; readonly end: number } | null =
    null;
  private readonly wind: GainNode;
  private readonly scrub: GainNode;
  private readonly roll: GainNode;
  private readonly brakes: GainNode;
  /** Koło lewe i prawe. */
  private readonly squeals: readonly Side[];
  private readonly kerbs: readonly Side[];
  private readonly echo: GainNode;
  /** Wszystko poza radiem: przycicha, gdy ktoś mówi. */
  private readonly world: GainNode;
  /** Mechanicy cichną pod głosem mniej niż reszta świata. */
  private readonly stall: GainNode;
  private readonly loops = new Map<string, GainNode>();
  /** Podsłuch samego radia, do fali głosu na ekranie. */
  private readonly meter: AnalyserNode;
  private readonly samples: Float32Array<ArrayBuffer>;
  /** Dźwięki ulewy powstają dopiero w pierwszym deszczowym wyścigu. */
  private wet: Readonly<Record<keyof WaterSound, GainNode>> | null = null;

  constructor(ctx: BaseAudioContext, profile: ProfileId = 'v10') {
    this.ctx = ctx;
    this.profile = PROFILES[profile];
    // ogranicznik: kilka silników naraz nie może przesterować głośników
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(limiter).connect(ctx.destination);
    this.world = this.gain(1, this.master);
    this.stall = this.gain(1, this.master);
    const { world } = this;
    this.buses = {
      engines: this.gain(1, world),
      rivals: this.gain(1, world),
      effects: this.gain(1, world),
      crew: this.gain(1, this.stall),
      ambient: this.gain(1, world),
      radio: this.gain(1, this.master),
    };
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 1024;
    this.samples = new Float32Array(this.meter.fftSize);
    this.buses.radio.connect(this.meter);
    const { engines, rivals, effects } = this.buses;
    this.buffers = {
      noise: this.buffer(noiseLoop(3, 5)),
      pop: this.buffer(pop()),
      click: this.buffer(click()),
      squeal: this.buffer(squealLoop()),
      kerb: this.buffer(kerbLoop()),
      gun: this.buffer(gunLoop()),
      thud: this.buffer(thud()),
      clank: this.buffer(clank()),
    };
    this.banks = this.bank(profile);
    this.wind = this.noise([['lowpass', 900, 0.5]], engines);
    this.scrub = this.noise(
      [
        ['bandpass', 760, 0.8],
        ['highpass', 300, 0.7],
      ],
      effects,
    );
    this.roll = this.noise([['bandpass', 210, 0.6]], effects);
    this.brakes = this.noise([['bandpass', 3400, 1.6]], effects);
    const side = (buffer: AudioBuffer, pan: number, filters: Filters): Side => {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(effects);
      const gain = this.gain(0, p);
      return { gain, source: this.source(buffer, this.filters(filters, gain)) };
    };
    const { squeal, kerb } = this.buffers;
    this.squeals = [-SIDE, SIDE].map((pan) => side(squeal, pan, [['highpass', 500, 0.7]]));
    // stałe rezonanse podłogi i zawieszenia: tarka przyspiesza razem z autem, a nadwozie brzmi tak samo
    this.kerbs = [-SIDE, SIDE].map((pan) =>
      side(kerb, pan, [
        ['peaking', 130, 1.4, 9],
        ['peaking', 900, 1.2, 5],
        ['lowpass', 3800, 0.6],
      ]),
    );
    // odbicia od muru alei i trybun: dwa krótkie echa po bokach
    this.echo = this.gain(0, world);
    for (const [time, pan] of [
      [0.043, -0.8],
      [0.071, 0.8],
    ] as const) {
      const delay = ctx.createDelay(0.2);
      delay.delayTime.value = time;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      engines.connect(delay);
      rivals.connect(delay);
      this.buses.crew.connect(delay);
      delay.connect(this.filters([['lowpass', 2400, 0.5]], p));
      p.connect(this.echo);
    }
  }

  /** Głośność całości i grup, 0..1. */
  volume(master: number, buses: Readonly<Record<Bus, number>>): void {
    this.ease(this.master.gain, master, 0.05);
    for (const name of BUSES) this.ease(this.buses[name].gain, buses[name], 0.05);
  }

  /** Zmiana silnika w trakcie gry: stare głosy cichną, a nowe powstają w następnej klatce. */
  use(profile: ProfileId): void {
    if (PROFILES[profile] === this.profile) return;
    this.profile = PROFILES[profile];
    this.banks = this.bank(profile);
    for (const id of [...this.voices.keys()]) this.drop(id);
    if (this.field) {
      this.ease(this.field.gain.gain, 0, 0.03);
      for (const s of this.field.sources) s.stop(this.ctx.currentTime + 0.3);
      this.field = null;
    }
  }

  /** Auto przestaje mieć własny głos. */
  drop(id: string): void {
    const v = this.voices.get(id);
    if (!v) return;
    this.voices.delete(id);
    this.ease(v.out.gain, 0, 0.04);
    const end = this.ctx.currentTime + 0.35;
    for (const s of v.sources) s.stop(end);
    v.limiter?.source.stop(end);
    // odłączone węzły przeglądarka może sprzątnąć od razu
    v.sources[0]!.onended = () => {
      v.own.disconnect();
      v.rival.disconnect();
    };
  }

  /** Reszta stawki jako jeden wspólny, daleki szum silników. */
  crowd(s: FieldSound): void {
    if (!this.field) {
      if (s.level < 0.002) return;
      const pan = this.ctx.createStereoPanner();
      const gain = this.gain(0, this.buses.rivals);
      pan.connect(gain);
      const tone = this.ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.Q.value = 0.4;
      tone.connect(pan);
      // trzy rozstrojone pętle brzmią jak grupa aut, a nie jak jedno
      const buffer = this.banks[Math.floor(this.banks.length / 2)]!.power;
      this.field = { sources: [0.1, 0.55, 1.1].map((at) => this.source(buffer, tone, at)), tone, pan, gain };
    }
    const { sources, tone, pan, gain } = this.field;
    const middle = this.profile.anchors[Math.floor(this.banks.length / 2)]!;
    const rate = heardRpm(this.profile, s.rpm) / middle;
    [0.93, 1, 1.09].forEach((detune, i) => this.ease(sources[i]!.playbackRate, rate * detune, 0.25));
    this.ease(tone.frequency, s.clarity, 0.2);
    this.ease(pan.pan, s.pan, 0.2);
    this.ease(gain.gain, 0.45 * this.profile.level * s.level, 0.15);
  }

  /** Liczy pętle silnika Safety Cara, jedną na wywołanie, żeby nie przyciąć obrazu. Zwraca, czy są już wszystkie. */
  prepareSafety(): boolean {
    const { anchors } = SAFETY_ENGINE;
    if (this.safety.length === anchors.length) return true;
    const rpm = anchors[this.safety.length]!;
    const loop = this.buffer(engineBankLoop(SAFETY_ENGINE, !this.safetyPower, rpm));
    if (this.safetyPower) this.safety.push({ power: this.safetyPower, coast: loop });
    this.safetyPower = this.safetyPower ? null : loop;
    return this.safety.length === anchors.length;
  }

  car(id: string, s: CarSound): void {
    const v = this.voices.get(id) ?? this.voice(id, s.mine, s.road === true);
    this.ease(v.own.gain, s.mine ? 1 : 0, 0.05);
    this.ease(v.rival.gain, s.mine ? 0 : 1, 0.05);
    const profile = v.engine;
    const rpm = s.road ? s.rpm : heardRpm(profile, s.rpm);
    const high = clamp((rpm - profile.idle) / (profile.top - profile.idle), 0, 1);
    const mix = anchorMix(profile.anchors, rpm);
    const power = (0.1 + 0.9 * s.throttle) * (0.62 + 0.38 * high);
    // wolne obroty na postoju tylko mruczą, a pełny pomruk hamowania silnikiem zaczyna się wyżej
    const awake = 0.28 + 0.72 * Math.min(1, high * 2.5);
    const coast = (0.06 + 0.34 * (1 - s.throttle)) * (s.braking ? 1.35 : 1) * profile.overrun * awake;
    v.loops.forEach((pair, i) => {
      const rate = (rpm / profile.anchors[i]!) * s.doppler;
      this.ease(pair.power.source.playbackRate, rate);
      this.ease(pair.coast.source.playbackRate, rate);
      this.ease(pair.power.gain.gain, mix[i]! * power, 0.03);
      this.ease(pair.coast.gain.gain, mix[i]! * coast, 0.045);
    });
    // proste zęby wyścigowej skrzyni wyją, a skrzynia auta drogowego jest cicha
    this.tune(v.gears, (900 + s.rpm * 0.21) * s.doppler, s.road ? 0 : 0.004 + 0.008 * (1 - s.throttle));
    // wspomaganie narasta z mocą, odzysk opada razem z prędkością
    const boost = Math.max(0, s.electric);
    const harvest = Math.max(0, -s.electric);
    this.tune(v.boost, (1500 + s.rpm * 0.135 + 420 * boost) * s.doppler, 0.02 * profile.electric * boost);
    this.tune(v.harvest, (700 + s.speed * 26) * s.doppler, 0.018 * profile.electric * harvest);
    this.ease(v.turbo.filter.frequency, (2300 + 1500 * s.spool + 0.17 * s.rpm * s.spool) * s.doppler, 0.05);
    this.ease(v.turbo.gain.gain, profile.turbo * 0.34 * s.spool ** 1.5, 0.06);
    this.ease(v.tone.frequency, Math.min(s.clarity, 3000 + 12000 * s.throttle), 0.04);
    this.ease(v.shelf.gain, 5 * s.facing - (s.facing < 0 ? 1 : 0), 0.08);
    this.ease(v.pan.pan, s.pan, 0.05);
    this.ease(v.out.gain, profile.level * s.level * (1 - 0.22 * Math.max(0, s.facing)), 0.04);
  }

  /** Zmiana biegu: w górę krótka przerwa w ciągu i kliknięcie, w dół pomruk hamowania silnikiem. */
  shift(id: string, direction: 'up' | 'down'): void {
    const v = this.voices.get(id);
    if (!v) return;
    const now = this.ctx.currentTime;
    // każda zmiana ma trochę inną siłę i barwę, żeby seria biegów nie brzmiała jak jedno nagranie
    const own = Math.random();
    this.once(this.buffers.click, v.shelf, 0.1 + 0.06 * own, 0.86 + 0.28 * Math.random());
    if (direction === 'down') {
      // chwila luzu, a potem mocniejsze wejście niższego biegu: dzięki temu każdą redukcję słychać osobno
      v.shift.gain.cancelScheduledValues(now);
      v.shift.gain.setTargetAtTime(0.4, now, 0.004);
      v.shift.gain.setTargetAtTime(1.45 + 0.2 * own, now + 0.026, 0.01);
      v.shift.gain.setTargetAtTime(1, now + 0.085, 0.04);
      this.crackle(id, 0.34 + 0.2 * own, 0.6 + 0.25 * Math.random());
      return;
    }
    v.shift.gain.cancelScheduledValues(now);
    v.shift.gain.setTargetAtTime(0.16 + 0.14 * own, now, 0.004);
    v.shift.gain.setTargetAtTime(1, now + 0.03 + 0.012 * Math.random(), 0.022);
    if (own > 0.72) this.crackle(id, 0.13);
  }
  /** Zmiana biegu w Safety Carze: wolniejsza i miększa niż w bolidzie, z krótkim basowym strzałem pod gazem. */
  roadShift(id: string, direction: 'up' | 'down', throttle: number): void {
    const v = this.voices.get(id);
    if (!v) return;
    const now = this.ctx.currentTime;
    const { gain } = v.shift;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(direction === 'up' ? 0.5 : 0.65, now, 0.012);
    gain.setTargetAtTime(1, now + (direction === 'up' ? 0.075 : 0.06), 0.035);
    if (direction === 'down') this.crackle(id, 0.12 + 0.08 * Math.random(), 0.5);
    else if (throttle > 0.5) this.crackle(id, 0.3 * throttle, 0.42 + 0.06 * Math.random());
  }
  /** Ogranicznik prędkości w alei: silnik traci co któryś zapłon i terkocze. */
  limit(id: string, on: boolean): void {
    const v = this.voices.get(id);
    if (!v || (!on && !v.limiter)) return;
    if (!v.limiter) {
      const source = this.ctx.createOscillator();
      source.type = 'square';
      source.frequency.value = 17;
      const gain = this.gain(0, v.shift.gain);
      // sam prostokąt trzaskałby przy każdym przełączeniu
      source.connect(this.filters([['lowpass', 160, 0.5]], gain));
      source.start();
      v.limiter = { source, gain };
    }
    this.ease(v.limiter.gain.gain, on ? 0.5 : 0, 0.05);
  }
  /** Odgłos pracy mechaników. */
  knock({ sound, level, pan, rate, length, after }: Knock): void {
    const { ctx } = this;
    const at = ctx.currentTime + after;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.buses.crew);
    const s = ctx.createBufferSource();
    const g = this.gain(level, p);
    s.playbackRate.value = rate;
    if (sound === 'air' || sound === 'rub') {
      s.buffer = this.buffers.noise;
      s.connect(this.filters(sound === 'air' ? [['bandpass', 3900, 0.7]] : [['bandpass', 420, 1.1]], g));
    } else {
      s.buffer = this.buffers[sound];
      s.connect(g);
    }
    if (length === undefined) return s.start(at);
    s.loop = true;
    s.start(at, Math.random() * 0.5);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.012);
    if (sound === 'gun') {
      // klucz się rozpędza, a pod obciążeniem zwalnia i nagle cichnie
      s.playbackRate.setValueAtTime(rate * 0.8, at);
      s.playbackRate.linearRampToValueAtTime(rate * 1.08, at + length * 0.35);
      s.playbackRate.linearRampToValueAtTime(rate * 0.9, at + length);
    } else g.gain.setTargetAtTime(0, at + length * 0.4, length * 0.25);
    g.gain.setTargetAtTime(0, at + length, sound === 'gun' ? 0.006 : 0.03);
    s.stop(at + length + 0.2);
  }
  crackle(id: string, level: number, rate = 0.85 + Math.random() * 0.4): void {
    const v = this.voices.get(id);
    if (v) this.once(this.buffers.pop, v.tone, level, rate);
  }
  /** Turbina oddaje ciśnienie po puszczeniu gazu. */
  release(id: string, level: number): void {
    const v = this.voices.get(id);
    if (!v || !v.engine.turbo) return;
    const now = this.ctx.currentTime;
    const g = this.gain(0, v.shelf);
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(level, now + 0.015);
    g.gain.setTargetAtTime(0, now + 0.03, 0.07);
    const s = this.ctx.createBufferSource();
    s.buffer = this.buffers.noise;
    s.connect(this.filters([['bandpass', 4200, 1.1]], g));
    s.start(now, Math.random() * 2);
    s.stop(now + 0.5);
  }

  road(s: RoadSound): void {
    this.ease(this.wind.gain, 0.2 * s.wind, 0.08);
    this.ease(this.scrub.gain, 0.16 * s.scrub, 0.06);
    this.ease(this.roll.gain, 0.22 * s.roll, 0.08);
    this.ease(this.brakes.gain, 0.045 * s.brakes, 0.05);
    [s.squealLeft, s.squealRight].forEach((level, i) => {
      const { source, gain } = this.squeals[i]!;
      this.ease(gain.gain, 0.4 * level, 0.018);
      this.ease(source.playbackRate, 0.86 + s.speed * 0.0045, 0.05);
    });
  }

  /**
   * Tarka pod kołami jednej strony. pitch: odległość zębów (m), level 0 kończy dźwięk. Pierwsze uderzenie daje bump().
   */
  kerb(side: -1 | 1, level: number, speed: number, pitch: number): void {
    const { source, gain } = this.kerbs[side < 0 ? 0 : 1]!;
    this.ease(gain.gain, 0.36 * level, 0.012);
    if (level > 0) this.ease(source.playbackRate, clamp(speed / pitch / TEETH_PER_SECOND, 0.2, 4), 0.02);
  }
  /** Ulewa. Na sucho wszystko cichnie, więc po poprzednim wyścigu nic nie zostaje. */
  water(s: WaterSound): void {
    if (!this.wet) {
      if (s.rain + s.roof + s.tyres + s.through <= 0) return;
      const { ambient, effects } = this.buses;
      const loop = (buffer: AudioBuffer, filters: Filters, to: AudioNode): GainNode => {
        const gain = this.gain(0, to);
        this.source(buffer, this.filters(filters, gain));
        return gain;
      };
      const open = this.buffer(rainLoop(false));
      this.wet = {
        rain: loop(open, [['highpass', 380, 0.5]], ambient),
        roof: loop(this.buffer(rainLoop(true)), [['lowpass', 2600, 0.5]], ambient),
        tyres: this.noise(
          [
            ['bandpass', 2700, 0.45],
            ['highpass', 700, 0.6],
          ],
          effects,
        ),
        through: loop(open, [['bandpass', 1500, 0.5]], effects),
      };
    }
    this.ease(this.wet.rain.gain, 0.3 * s.rain, 0.3);
    this.ease(this.wet.roof.gain, 0.42 * s.roof, 0.25);
    this.ease(this.wet.tyres.gain, 0.2 * s.tyres, 0.08);
    this.ease(this.wet.through.gain, 0.5 * s.through, 0.12);
  }
  /** Koła wpadają w kałużę: głuche uderzenie i krótki rozbryzg. strength 0..1. */
  splash(strength: number): void {
    this.once(this.buffers.pop, this.buses.effects, 0.16 + 0.3 * strength, 0.5);
    this.hiss(0.05 + 0.2 * strength, 0.16 + 0.2 * strength);
  }
  /** Głuche uderzenie koła o krawędź albo dobicie podłogi. */
  bump(side: -1 | 1, level: number): void {
    const p = this.ctx.createStereoPanner();
    p.pan.value = side * SIDE;
    p.connect(this.buses.effects);
    this.once(this.buffers.pop, p, level, 0.42 + 0.12 * Math.random());
    this.once(this.buffers.click, p, level * 0.3, 0.45);
  }
  /** Odbicia od trybun i muru, 0..1. */
  walls(level: number): void {
    this.ease(this.echo.gain, 0.28 * level, 0.25);
  }

  /** Głośność radia w tej chwili, 0..1. Mierzy to, co naprawdę słychać, więc w przerwach między słowami opada. */
  get voiceLevel(): number {
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 4.5);
  }

  /** Przerywa kwestię, gdy pilniejsza wiadomość nie może czekać. */
  hush(): void {
    const { speech } = this;
    const now = this.ctx.currentTime;
    if (!speech || speech.end < now) return;
    this.speech = null;
    this.ease(speech.gain.gain, 0, 0.015);
    speech.source.stop(now + 0.1);
    for (const { gain } of [this.world, this.stall]) {
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(1, now, 0.22);
    }
  }

  /** Kwestia przez radio: węższe pasmo, kompresja, trzask otwarcia i zamknięcia. Zwraca czas do końca (s). */
  say(voice: AudioBuffer, level = 1): number {
    this.hush();
    const { ctx } = this;
    const all = this.gain(1, this.buses.radio);
    const from = ctx.currentTime + 0.16;
    const end = from + voice.duration;
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -26;
    squash.ratio.value = 5;
    squash.attack.value = 0.003;
    squash.release.value = 0.12;
    squash.connect(this.gain(1.5, all));
    const s = ctx.createBufferSource();
    s.buffer = voice;
    // górna granica sięga 5,6 kHz, bo „ś”, „sz” i „cz” różnią się właśnie między 3 a 6 kHz
    const band: Filters = [
      ['highpass', 330, 0.8],
      ['highpass', 330, 0.6],
      ['peaking', 2300, 0.9, 5],
      ['lowpass', 5600, 0.8],
    ];
    s.connect(this.filters(band, this.gain(level, squash)));
    s.start(from);
    const hush = this.gain(0, all);
    hush.gain.setValueAtTime(0.11, ctx.currentTime);
    hush.gain.setTargetAtTime(0.012, ctx.currentTime + 0.07, 0.02);
    hush.gain.setValueAtTime(0.1, end + 0.05);
    hush.gain.setTargetAtTime(0, end + 0.1, 0.015);
    const noise = ctx.createBufferSource();
    noise.buffer = this.buffers.noise;
    noise.loop = true;
    noise.connect(this.filters([['bandpass', 2300, 0.8]], hush));
    noise.start(ctx.currentTime, 0.7);
    noise.stop(end + 0.25);
    const { gain } = this.world;
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setTargetAtTime(DUCK, ctx.currentTime, 0.07);
    gain.setTargetAtTime(1, end, 0.22);
    // poprawkę przy kole trzeba usłyszeć także pod słowami „problem z kołem”
    const work = this.stall.gain;
    work.cancelScheduledValues(ctx.currentTime);
    work.setTargetAtTime(0.6, ctx.currentTime, 0.07);
    work.setTargetAtTime(1, end, 0.22);
    this.speech = { gain: all, source: s, end };
    return end - ctx.currentTime;
  }

  cue(name: Cue): void {
    const { effects } = this.buses;
    if (name === 'tap') return this.once(this.buffers.pop, effects, 0.14, 2.6);
    if (RADIO.has(name)) this.hiss(0.05, 0.1);
    for (const note of TUNES[name]) this.note(...note);
  }

  /** Uderzenie aut: głuchy stuk nadwozia i krótki zgrzyt włókna węglowego. strength 0..1. */
  hit(strength: number): void {
    const { effects } = this.buses;
    this.once(this.buffers.pop, effects, 0.35 + 0.65 * strength, 0.55 - 0.2 * strength);
    this.once(this.buffers.pop, effects, 0.2 + 0.4 * strength, 1.5);
    this.hiss(0.06 + 0.22 * strength, 0.12 + 0.3 * strength);
  }

  /** Nagranie w pętli, na przykład trybuny. Kolejne wywołania zmieniają tylko głośność i kierunek. */
  loop(name: string, buffer: AudioBuffer, level: number): void {
    let gain = this.loops.get(name);
    if (!gain) {
      gain = this.ctx.createGain();
      gain.gain.value = 0;
      this.source(buffer, gain);
      gain.connect(this.buses.ambient);
      this.loops.set(name, gain);
    }
    this.ease(gain.gain, level, 0.35);
  }
  /** Nagranie odtworzone raz. */
  play(buffer: AudioBuffer, level: number, pan = 0, rate = 1): void {
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.buses.ambient);
    this.once(buffer, p, level, rate);
  }

  // ---- części ----
  private bank(profile: ProfileId): Mixer['banks'] {
    const p = PROFILES[profile];
    const made =
      this.made.get(profile) ??
      p.anchors.map((rpm) => ({
        power: this.buffer(engineBankLoop(p, true, rpm)),
        coast: this.buffer(engineBankLoop(p, false, rpm)),
      }));
    this.made.set(profile, made);
    return made;
  }
  private buffer(data: Float32Array<ArrayBuffer>): AudioBuffer {
    const b = this.ctx.createBuffer(1, data.length, RATE);
    b.copyToChannel(data, 0);
    return b;
  }
  private ease(p: AudioParam, value: number, time = EASE): void {
    p.setTargetAtTime(value, this.ctx.currentTime, time);
  }
  private source(buffer: AudioBuffer, to: AudioNode, offset = 0): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.connect(to);
    s.start(0, offset);
    return s;
  }
  private gain(value: number, to: AudioNode | AudioParam): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    if (to instanceof AudioParam) g.connect(to);
    else g.connect(to);
    return g;
  }
  private once(buffer: AudioBuffer, to: AudioNode, level: number, rate = 1): void {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    s.playbackRate.value = rate;
    s.connect(this.gain(level, to));
    s.start();
  }

  private voice(id: string, mine: boolean, road: boolean): Voice {
    const { ctx } = this;
    const engine: EngineSound = road ? SAFETY_ENGINE : this.profile;
    const own = this.gain(mine ? 1 : 0, this.buses.engines);
    const rival = this.gain(mine ? 0 : 1, this.buses.rivals);
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(own);
    out.connect(rival);
    const number = this.started++;
    const pan = ctx.createStereoPanner();
    pan.connect(out);
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 2000;
    shelf.connect(pan);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.4;
    tone.connect(shelf);
    const shift = this.gain(1, tone);
    // auta zaczynają pętlę w innym miejscu, inaczej kilka silników brzmiałoby jak jeden. Pętle jednego auta
    // startują od tego samego kąta wału, więc przy przenikaniu nie znoszą się nawzajem
    const cycles = (number % 23) * 7;
    const loops = (road ? this.safety : this.banks).map((bank, i) => {
      const offset = (cycles * 120) / engine.anchors[i]!;
      const one = (buffer: AudioBuffer): Voice['loops'][number]['power'] => {
        const gain = this.gain(0, shift);
        return { gain, source: this.source(buffer, gain, offset) };
      };
      return { power: one(bank.power), coast: one(bank.coast) };
    });
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 22;
    const gain = this.gain(0, shelf);
    filter.connect(gain);
    const gears = this.tone('triangle', shift);
    const boost = this.tone('sine', shift);
    const harvest = this.tone('triangle', shelf);
    const sources: AudioScheduledSourceNode[] = [
      ...loops.flatMap(({ power, coast }) => [power.source, coast.source]),
      ...[gears, boost, harvest].map((t) => t.source),
    ];
    if (engine.turbo) sources.push(this.source(this.buffers.noise, filter, (number * 0.37) % 2.5));
    const v: Voice = {
      engine,
      loops,
      ...{ gears, boost, harvest, turbo: { filter, gain } },
      ...{ shift, tone, shelf, pan, out, own, rival, sources, limiter: null },
    };
    this.voices.set(id, v);
    return v;
  }
  private tone(type: OscillatorType, to: AudioNode): Tone {
    const source = this.ctx.createOscillator();
    source.type = type;
    const gain = this.gain(0, to);
    source.connect(gain);
    source.start();
    return { source, gain };
  }
  private tune({ source, gain }: Tone, frequency: number, level: number): void {
    this.ease(source.frequency, frequency, 0.03);
    this.ease(gain.gain, level, 0.06);
  }

  /** Filtry jeden za drugim. Zwraca wejście. */
  private filters(list: Filters, to: AudioNode): AudioNode {
    return list.reduceRight<AudioNode>((next, [type, frequency, q, gain]) => {
      const f = this.ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = frequency;
      f.Q.value = q;
      f.gain.value = gain ?? 0;
      f.connect(next);
      return f;
    }, to);
  }
  private noise(filters: Filters, to: AudioNode): GainNode {
    const gain = this.gain(0, to);
    this.source(this.buffers.noise, this.filters(filters, gain), Math.random() * 2);
    return gain;
  }

  private note(frequency: number, from: number, length: number, level: number): void {
    const at = this.ctx.currentTime + from;
    const g = this.gain(0, this.buses.effects);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.008);
    g.gain.setTargetAtTime(0, at + length * 0.6, length * 0.2);
    for (const [type, k] of [
      ['sine', 1],
      ['triangle', 2.003],
    ] as const) {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.value = frequency * k;
      o.connect(this.gain(k === 1 ? 0.8 : 0.16, g));
      o.start(at);
      o.stop(at + length * 2);
    }
  }
  private hiss(length: number, level: number): void {
    const now = this.ctx.currentTime;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2100;
    const s = this.ctx.createBufferSource();
    s.buffer = this.buffers.noise;
    s.connect(f).connect(this.gain(level, this.buses.effects));
    s.start(now, 0.5);
    s.stop(now + length);
  }
}
