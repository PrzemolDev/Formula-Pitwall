/**
 * Dwa brzmienia silnika liczone w kodzie: V10 Hybrid i V6 Turbo Hybrid. Czyste funkcje bez Web Audio.
 *
 * Każdy zapłon to osobny impuls w wydechu swojego rzędu cylindrów, a potem działają stałe rezonanse rur. Pętle powstają
 * dla kilku obrotów, dzięki czemu rezonanse stoją w miejscu, gdy rośnie wysokość dźwięku. Jedna pętla przyspieszana
 * w całym zakresie brzmiałaby jak odtwarzana za szybko.
 *
 * Bez AudioWorklet: znajomi wchodzą przez http na adres WireGuard, a tam przeglądarka go nie udostępnia.
 */
import { IDLE_RPM, MAX_RPM } from './drive.ts';
import { random, RATE } from './synth.ts';

export type ProfileId = 'v10' | 'v6';

/** Rezonans: częstotliwość (Hz), szerokość pasma (Hz), siła. */
type Pipe = readonly [number, number, number];

interface Exhaust {
  readonly pipes: readonly Pipe[];
  /** Czas narastania i opadania impulsu (s). */
  readonly rise: number;
  readonly fall: number;
  /** Różnice siły i chwili kolejnych zapłonów. */
  readonly uneven: number;
  readonly jitter: number;
  /** Szum spalin i przesterowanie wydechu. */
  readonly rough: number;
  readonly drive: number;
  /** Powyżej tej częstotliwości (Hz) dźwięk słabnie, żeby góra nie męczyła. */
  readonly soft: number;
}

export interface EngineProfile {
  readonly id: ProfileId;
  readonly name: string;
  /** Obroty na postoju i najwyższe, tylko dla ucha. Biegi i osiągi są wspólne. */
  readonly idle: number;
  readonly top: number;
  /** Kąty zapłonów w cyklu 720 stopni, rząd i siła każdego cylindra. */
  readonly firing: readonly number[];
  readonly bank: readonly number[];
  readonly cylinder: readonly number[];
  /** Opóźnienie (s) i siła drugiego rzędu cylindrów. */
  readonly second: readonly [number, number];
  /** Odbicie w kolektorze: czas (s) i siła. */
  readonly echo: readonly [number, number];
  /** Obroty, dla których powstają pętle. */
  readonly anchors: readonly number[];
  readonly load: Exhaust;
  readonly coast: Exhaust;
  /** Wyrównanie głośności profili: przy tej samej jeździe oba mają brzmieć równie głośno. */
  readonly level: number;
  /** Głośność hamowania silnikiem. */
  readonly overrun: number;
  /** Głośność turbiny; 0 bez turbiny. */
  readonly turbo: number;
  /** Głośność napędu elektrycznego. */
  readonly electric: number;
}

/** Samo brzmienie, bez miejsca na liście do wyboru: takie ma też silnik Safety Cara. */
export type EngineSound = Omit<EngineProfile, 'id'>;

export const PROFILES: Readonly<Record<ProfileId, EngineProfile>> = {
  v10: {
    ...{ id: 'v10', name: 'V10 Hybrid', idle: 5200, top: 18600 },
    // prawie równe odstępy 78 i 66 stopni, razem dziesięć zapłonów w cyklu: równe dają krzyk, różnica chrypę
    firing: [0, 78, 144, 222, 288, 366, 432, 510, 576, 654],
    bank: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
    cylinder: [1, 0.93, 1.05, 0.97, 0.94, 1.06, 1.02, 0.9, 0.98, 1.04],
    second: [0.00006, 0.78],
    echo: [0.00118, 0.42],
    anchors: [6500, 10500, 14500, 18000],
    load: {
      pipes: [
        [390, 180, 0.4],
        [860, 340, 0.62],
        [1560, 560, 1],
        [2850, 900, 1.05],
        [4400, 1700, 0.6],
      ],
      ...{ rise: 0.00003, fall: 0.0001, uneven: 0.2, jitter: 0.035, rough: 0.55, drive: 2.2, soft: 6000 },
    },
    coast: {
      pipes: [
        [310, 160, 0.8],
        [760, 300, 0.8],
        [1450, 560, 0.6],
        [2600, 1000, 0.25],
      ],
      ...{ rise: 0.00006, fall: 0.0002, uneven: 0.45, jitter: 0.07, rough: 0.5, drive: 1.2, soft: 3200 },
    },
    ...{ level: 1.3, overrun: 0.78, turbo: 0, electric: 1.45 },
  },
  v6: {
    ...{ id: 'v6', name: 'V6 Turbo Hybrid', idle: 4300, top: 12000 },
    firing: [0, 90, 240, 330, 480, 570],
    bank: [0, 1, 0, 1, 0, 1],
    cylinder: [1, 0.9, 1.06, 0.94, 1.1, 0.96],
    second: [0.0003, 0.95],
    echo: [0.0021, 0.34],
    anchors: [5200, 7800, 10600],
    load: {
      pipes: [
        [250, 140, 0.55],
        [560, 240, 0.9],
        [1120, 460, 1],
        [2150, 900, 0.75],
        [3600, 1600, 0.35],
      ],
      ...{ rise: 0.00005, fall: 0.0002, uneven: 0.26, jitter: 0.045, rough: 0.8, drive: 2.6, soft: 4200 },
    },
    coast: {
      pipes: [
        [200, 130, 0.7],
        [470, 230, 0.8],
        [1000, 460, 0.4],
        [1900, 900, 0.12],
      ],
      ...{ rise: 0.0001, fall: 0.0004, uneven: 0.45, jitter: 0.07, rough: 0.5, drive: 1, soft: 2100 },
    },
    ...{ level: 1, overrun: 1.35, turbo: 1, electric: 1 },
  },
};

/** Obroty wspólnej skrzyni przeliczone na obroty słyszane w danym profilu. */
export const heardRpm = (p: EngineSound, rpm: number): number =>
  p.idle + ((rpm - IDLE_RPM) / (MAX_RPM - IDLE_RPM)) * (p.top - p.idle);

/** Udział każdej pętli przy danych obrotach. Suma zawsze wynosi 1. */
export function anchorMix(anchors: readonly number[], rpm: number): number[] {
  const out = anchors.map(() => 0);
  let i = anchors.findIndex((a) => a > rpm);
  if (i < 0) i = anchors.length;
  if (i === 0) out[0] = 1;
  else if (i === anchors.length) out[i - 1] = 1;
  else {
    const [a, b] = [anchors[i - 1]!, anchors[i]!];
    out[i] = Math.log(rpm / a) / Math.log(b / a);
    out[i - 1] = 1 - out[i]!;
  }
  return out;
}

type Samples = Float32Array<ArrayBuffer>;
/** Filtr liczony dwa razy dookoła pętli: drugi obieg zaczyna w stanie ustalonym, więc złącze jest niesłyszalne. */
function around(n: number, step: (i: number) => void): void {
  for (let round = 0; round < 2; round++) for (let i = 0; i < n; i++) step(i);
}

function resonate(input: Samples, [frequency, width, gain]: Pipe, out: Samples): void {
  const r = Math.exp((-Math.PI * width) / RATE);
  const w = (2 * Math.PI * frequency) / RATE;
  const a = 2 * r * Math.cos(w);
  const b = -r * r;
  // wzmocnienie na częstotliwości rezonansu sprowadzone do 1
  const k = (1 - r) * Math.sqrt(1 - 2 * r * Math.cos(2 * w) + r * r) * gain;
  let y1 = 0;
  let y2 = 0;
  let last = false;
  around(input.length, (i) => {
    const y = k * input[i]! + a * y1 + b * y2;
    y2 = y1;
    y1 = y;
    if (last) out[i] = out[i]! + y;
    if (i === input.length - 1) last = true;
  });
}

function lowpass(data: Samples, frequency: number): void {
  const k = 1 - Math.exp((-2 * Math.PI * frequency) / RATE);
  let y = 0;
  const input = data.slice();
  around(data.length, (i) => (data[i] = y += (input[i]! - y) * k));
}

/** Pętla silnika dla podanych obrotów: wartość skuteczna 0,2, bez składowej stałej. */
export function engineBankLoop(p: EngineSound, loaded: boolean, rpm: number, seconds = 1.7): Samples {
  const e = loaded ? p.load : p.coast;
  const cycles = Math.max(8, Math.round((seconds * rpm) / 120));
  const n = Math.round((cycles * RATE * 120) / rpm);
  const cycle = n / cycles;
  const rnd = random(Math.round(rpm) + (loaded ? 7 : 19));
  const pulses = new Float32Array(n);
  const gate = new Float32Array(n);
  const length = Math.ceil((e.fall * 7 + e.rise) * RATE);
  let mood = 0;
  for (let c = 0; c < cycles; c++) {
    // siła spalania pływa powoli, więc długi ton nie jest martwy; zakładka na końcu wraca do początku
    mood = mood * 0.94 + rnd() * 0.06;
    const drift = 1 + mood * Math.sin((Math.PI * c) / cycles);
    p.firing.forEach((angle, k) => {
      const second = p.bank[k] === 1;
      const at = (c + angle / 720 + (rnd() * e.jitter) / p.firing.length) * cycle + (second ? p.second[0] * RATE : 0);
      const power = p.cylinder[k]! * (1 + rnd() * e.uneven) * drift * (second ? p.second[1] : 1);
      const from = Math.ceil(at);
      for (let i = 0; i < length; i++) {
        const t = (from + i - at) / RATE;
        const v = (1 - Math.exp(-t / e.rise)) * Math.exp(-t / e.fall);
        const j = (from + i + n) % n;
        pulses[j] = pulses[j]! + v * power;
        gate[j] = gate[j]! + v * power;
      }
    });
  }
  let mean = 0;
  for (const v of pulses) mean += v / n;
  // spaliny szumią w rytm zapłonów
  for (let i = 0; i < n; i++) pulses[i] = pulses[i]! - mean + rnd() * e.rough * gate[i]!;

  const delay = Math.round(p.echo[0] * RATE);
  const pipe = pulses.slice();
  around(n, (i) => (pipe[i] = pulses[i]! - p.echo[1] * pipe[(i - delay + n) % n]!));

  const out = new Float32Array(n);
  for (const resonance of e.pipes) resonate(pipe, resonance, out);
  let power = 0;
  for (const v of out) power += (v * v) / n;
  const level = e.drive / Math.sqrt(power);
  // nasycenie jest niesymetryczne jak fala ciśnienia w rurze, stąd parzyste harmoniczne
  for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i]! * level * 0.6 + 0.18) + 0.06 * e.rough * rnd();
  lowpass(out, e.soft);
  let sum = 0;
  for (const v of out) sum += v / n;
  let square = 0;
  for (let i = 0; i < n; i++) square += (out[i] = out[i]! - sum) ** 2 / n;
  const scale = 0.2 / Math.sqrt(square);
  for (let i = 0; i < n; i++) out[i] = out[i]! * scale;
  return out;
}
