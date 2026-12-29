/** Dźwięki liczone w kodzie, bez nagrań: cykle silnika i szum. Czyste funkcje, więc da się je sprawdzić bez głośników. */

export const RATE = 44100;
/** Obroty, przy których pętla silnika brzmi bez zmiany wysokości. Jeden cykl ma wtedy dokładnie 504 próbki. */
export const BASE_RPM = 10500;
const CYCLE = (RATE * 120) / BASE_RPM;
const CYCLES = 48;
/** Zapłony silnika V6 o kącie 90 stopni w jednym cyklu 720 stopni: odstępy na zmianę 90 i 150. */
const FIRING = [0, 90, 240, 330, 480, 570];
/** Drobne różnice między cylindrami. Bez nich silnik brzmi jak syrena. */
const CYLINDER = [1, 0.9, 1.06, 0.94, 1.1, 0.96];

export const random = (seed: number) => (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
};

function normalise(out: Float32Array<ArrayBuffer>, peak: number): Float32Array<ArrayBuffer> {
  let mean = 0;
  for (const v of out) mean += v / out.length;
  let max = 0;
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs((out[i] = out[i]! - mean)));
  for (let i = 0; i < out.length; i++) out[i] = (out[i]! / max) * peak;
  return out;
}

/** Pętla silnika. Pod gazem ostra i jasna, bez gazu ciemniejsza i nierówna. */
export function engineLoop(load: boolean): Float32Array<ArrayBuffer> {
  const n = CYCLE * CYCLES;
  const out = new Float32Array(n);
  const rnd = random(load ? 7 : 19);
  // rury wydechu: częstotliwość (Hz), czas wybrzmiewania (s), siła
  const pipes = load
    ? [
        [310, 0.0042, 1],
        [820, 0.0026, 0.75],
        [1750, 0.0013, 0.5],
        [3300, 0.0007, 0.3],
      ]
    : [
        [240, 0.005, 1],
        [610, 0.003, 0.5],
        [1300, 0.0012, 0.16],
      ];
  const length = Math.round(RATE * 0.016);
  for (let c = 0; c < CYCLES; c++)
    FIRING.forEach((angle, k) => {
      const start = Math.round((c + angle / 720) * CYCLE + rnd() * (load ? 1.5 : 5));
      const power = CYLINDER[k]! * (1 + rnd() * (load ? 0.07 : 0.3));
      for (let i = 0; i < length; i++) {
        const t = i / RATE;
        let v = Math.exp(-t / 0.0011) * (1 + (load ? 0.5 : 0.25) * rnd());
        for (const [f, decay, gain] of pipes as Array<[number, number, number]>)
          v += gain * Math.exp(-t / decay) * Math.sin(2 * Math.PI * f * t);
        const at = (start + i + n) % n;
        out[at] = out[at]! + v * power;
      }
    });
  return normalise(out, 0.8);
}

/** Koniec przechodzi płynnie w początek, dzięki czemu pętla nie ma słyszalnego złącza. Wynik jest krótszy o zakładkę. */
export function seamless(data: Float32Array, overlap: number): Float32Array<ArrayBuffer> {
  const n = data.length - overlap;
  const out = new Float32Array(data.subarray(0, n));
  for (let i = 0; i < overlap; i++) {
    const angle = ((i / overlap) * Math.PI) / 2;
    out[i] = data[i]! * Math.sin(angle) + data[n + i]! * Math.cos(angle);
  }
  return out;
}

/** Równy szum w pętli. */
export function noiseLoop(seconds: number, seed: number, soft = 0): Float32Array<ArrayBuffer> {
  const n = Math.round(seconds * RATE);
  const fade = Math.round(n * 0.1);
  const rnd = random(seed);
  const raw = new Float32Array(n + fade);
  let last = 0;
  for (let i = 0; i < raw.length; i++) raw[i] = last = last * soft + rnd() * (1 - soft);
  return normalise(seamless(raw, fade), 0.8);
}

/**
 * Ulewa w pętli: gęsty szum i pojedyncze krople o różnej sile i wysokości. Na dachu krople dudnią niżej i słychać je
 * osobno, a na asfalcie zlewają się w szum.
 */
export function rainLoop(roof: boolean): Float32Array<ArrayBuffer> {
  const seconds = 4;
  const n = Math.round(seconds * RATE);
  const rnd = random(roof ? 83 : 71);
  const raw = new Float32Array(n);
  let low = 0;
  for (let i = 0; i < n; i++) {
    low += (rnd() - low) * (roof ? 0.12 : 0.5);
    raw[i] = low * (roof ? 0.5 : 0.62);
  }
  const drops = seconds * (roof ? 330 : 900);
  const length = Math.round(RATE * (roof ? 0.02 : 0.006));
  for (let k = 0; k < drops; k++) {
    const at = Math.floor((rnd() * 0.5 + 0.5) * n);
    const tone = roof ? 260 + 520 * (rnd() * 0.5 + 0.5) : 1800 + 3600 * (rnd() * 0.5 + 0.5);
    // większość kropel jest cicha, a tylko niektóre wyraźne
    const power = (rnd() * 0.5 + 0.5) ** 4 * (roof ? 1.5 : 0.9);
    for (let i = 0; i < length && at + i < n; i++) {
      const t = i / RATE;
      raw[at + i]! += power * Math.sin(2 * Math.PI * tone * t) * Math.exp(-t / (roof ? 0.0055 : 0.0014));
    }
  }
  return normalise(seamless(raw, Math.round(RATE * 0.3)), 0.8);
}

/** Pojedynczy strzał z wydechu przy redukcji biegu. */
export function pop(): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(RATE * 0.07));
  const rnd = random(31);
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    low += (rnd() - low) * 0.35;
    out[i] = low * Math.exp(-t / 0.012) + 0.6 * Math.sin(2 * Math.PI * 130 * t) * Math.exp(-t / 0.018);
  }
  return normalise(out, 0.9);
}

/**
 * Pisk zablokowanego koła: guma na przemian chwyta i puszcza, a wysokość lekko pływa. Leży nad głównym tonem V10
 * podczas hamowania (około 1200 Hz), inaczej silnik by go zakrył.
 */
export function squealLoop(): Float32Array<ArrayBuffer> {
  const fade = Math.round(RATE * 0.15);
  const n = Math.round(RATE * 1.6) + fade;
  const rnd = random(77);
  const raw = new Float32Array(n);
  let [phase, second, wander, grit] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    wander += (rnd() - wander) * 0.0009;
    grit += (rnd() - grit) * 0.25;
    const f = 1750 * (1 + 2.6 * wander + 0.012 * grit);
    phase += (2 * Math.PI * f) / RATE;
    second += (2 * Math.PI * f * 1.283) / RATE;
    const slip = Math.sin(phase) + 0.45 * Math.sin(2 * phase + 0.6) + 0.22 * Math.sin(3 * phase);
    raw[i] = (slip + 0.5 * Math.sin(second)) * (0.75 + 0.6 * grit) + 0.9 * grit;
  }
  return normalise(seamless(raw, fade), 0.8);
}

/** Zęby tarki: pętla ośmiu uderzeń, każde trochę inne. Przy szybkości 1 jest ich 40 na sekundę. */
export const TEETH_PER_SECOND = 40;
export function kerbLoop(): Float32Array<ArrayBuffer> {
  const gap = Math.round(RATE / TEETH_PER_SECOND);
  const out = new Float32Array(gap * 8);
  const rnd = random(53);
  for (let k = 0; k < 8; k++) {
    const power = 1 + rnd() * 0.25;
    let low = 0;
    for (let i = 0; i < gap * 2; i++) {
      const t = i / RATE;
      low += (rnd() - low) * 0.3;
      const v = low * Math.exp(-t / 0.004) + 0.7 * Math.sin(2 * Math.PI * 118 * t) * Math.exp(-t / 0.009);
      const at = (k * gap + i) % out.length;
      out[at] = out[at]! + v * power;
    }
  }
  return normalise(out, 0.85);
}

/** Mechaniczne kliknięcie skrzyni biegów. */
export function click(): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(RATE * 0.05));
  const rnd = random(91);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] =
      Math.sin(2 * Math.PI * 2350 * t) * Math.exp(-t / 0.0022) +
      0.6 * Math.sin(2 * Math.PI * 3890 * t) * Math.exp(-t / 0.0015) +
      0.9 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.009) +
      0.5 * rnd() * Math.exp(-t / 0.0016);
  }
  return normalise(out, 0.85);
}

/** Tyle uderzeń na sekundę ma klucz do kół przy zwykłej prędkości odtwarzania. */
const GUN_HITS = 38;
/** Klucz pneumatyczny do kół: gęste, metaliczne uderzenia na tle uciekającego powietrza. Pętla. */
export function gunLoop(seconds = 0.79): Float32Array<ArrayBuffer> {
  const rnd = random(61);
  const n = Math.round(seconds * RATE);
  const hits = Math.round(seconds * GUN_HITS);
  const out = new Float32Array(n);
  const rings = [1180, 2260, 3480, 5150];
  for (let h = 0; h < hits; h++) {
    // młotek nie bije idealnie równo, a co drugie uderzenie jest mocniejsze
    const start = Math.floor(((h + rnd() * 0.08) / hits) * n);
    const force = (h % 2 ? 0.76 : 1) + 0.14 * rnd();
    const tune = 1 + 0.015 * rnd();
    for (let i = 0; i < 0.03 * RATE; i++) {
      const t = i / RATE;
      let v = rnd() * Math.exp(-t / 0.0026) * 1.1;
      rings.forEach((f, k) => (v += Math.sin(2 * Math.PI * f * tune * t) * Math.exp(-t / (0.007 - k * 0.0012)) * 0.42));
      v += Math.sin(2 * Math.PI * 210 * t) * Math.exp(-t / 0.008) * 0.7;
      out[(start + i + n) % n]! += v * force;
    }
  }
  // powietrze: jaśniejszy szum, bez słyszalnego początku pętli
  let low = 0;
  for (let i = 0; i < n; i++) {
    const w = rnd();
    low += (w - low) * 0.35;
    out[i]! += (w - low) * 0.2;
  }
  return normalise(out, 0.9);
}

/** Uderzenie gumy o beton: głuche, z krótkim odbiciem i bez dźwięcznego metalu. */
export function thud(): Float32Array<ArrayBuffer> {
  const rnd = random(67);
  let low = 0;
  return normalise(
    Float32Array.from({ length: Math.round(0.32 * RATE) }, (_, i) => {
      const t = i / RATE;
      low += (rnd() - low) * 0.09;
      const body = (at: number, f: number): number =>
        t < at ? 0 : Math.sin(2 * Math.PI * f * (t - at) * (1 - 0.5 * (t - at))) * Math.exp(-(t - at) / 0.045);
      return body(0, 104) + 0.38 * body(0.105, 118) + low * 2.4 * Math.exp(-t / 0.03);
    }),
    0.9,
  );
}

/** Stal o stal: podnośnik, zatrzask nakrętki. */
export function clank(): Float32Array<ArrayBuffer> {
  const rnd = random(71);
  const rings = [
    [412, 0.085, 0.8],
    [935, 0.06, 0.7],
    [1610, 0.045, 0.5],
    [2740, 0.03, 0.36],
    [4390, 0.018, 0.25],
  ] as const;
  return normalise(
    Float32Array.from({ length: Math.round(0.4 * RATE) }, (_, i) => {
      const t = i / RATE;
      const hit = rnd() * Math.exp(-t / 0.003);
      return rings.reduce((v, [f, fall, a]) => v + a * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / fall), hit);
    }),
    0.9,
  );
}
