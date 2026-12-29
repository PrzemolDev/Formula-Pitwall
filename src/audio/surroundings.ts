/**
 * Trybuny, łąka przy torze i klucze pneumatyczne z garaży: nagrania na licencji CC0 (lista w docs/LICENCJE.md).
 * Nagrania są wbudowane w grę, więc działa też jako jeden plik bez internetu.
 */
import gunLong from './nagrania/klucz-1.mp3?inline';
import gunShort from './nagrania/klucz-2.mp3?inline';
import meadow from './nagrania/laka.mp3?inline';
import crowd from './nagrania/trybuny.mp3?inline';
import cheer from './nagrania/wiwat.mp3?inline';
import { seamless } from './synth.ts';

const FILES = { crowd, cheer, meadow, gunLong, gunShort };
type Recordings = Record<keyof typeof FILES, AudioBuffer>;

/** Tyle z miksera potrzebuje otoczenie. */
export interface Player {
  loop(name: string, buffer: AudioBuffer, level: number): void;
  play(buffer: AudioBuffer, level: number, pan?: number, rate?: number): void;
}

/** Zakładka na złączu pętli (s). Bez niej co kilkanaście sekund byłoby słychać cięcie. */
const OVERLAP = 1.5;

export async function loadRecordings(ctx: BaseAudioContext): Promise<Recordings> {
  const decode = async ([name, url]: [string, string]): Promise<[string, AudioBuffer]> => {
    const text = atob(url.slice(url.indexOf(',') + 1));
    const buffer = await ctx.decodeAudioData(Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer);
    if (name !== 'crowd' && name !== 'meadow') return [name, buffer];
    const data = seamless(buffer.getChannelData(0), Math.round(OVERLAP * buffer.sampleRate));
    const loop = ctx.createBuffer(1, data.length, buffer.sampleRate);
    loop.copyToChannel(data, 0);
    return [name, loop];
  };
  return Object.fromEntries(await Promise.all(Object.entries(FILES).map(decode))) as Recordings;
}

export interface Place {
  /** Bliskość trybun, 0..1. */
  readonly stands: number;
  /** Jak blisko toru jest kamera, 0..1. */
  readonly near: number;
  /** Prędkość śledzonego auta (m/s). */
  readonly speed: number;
  /** Przed startem w garażach pracują klucze pneumatyczne. */
  readonly garage: boolean;
}

export class Surroundings {
  private readonly player: Player;
  private readonly recordings: Recordings;
  private stands = 0;
  /** Sekundy do następnego możliwego wiwatu i do następnego klucza. */
  private calm = 0;
  private gun = 1.5;

  constructor(player: Player, recordings: Recordings) {
    this.player = player;
    this.recordings = recordings;
  }

  frame(place: Place, dt: number): void {
    const { player, recordings } = this;
    const { stands, near, speed, garage } = place;
    this.calm -= dt;
    // z góry słychać cały tor, więc trybuny nie milkną zupełnie
    player.loop('crowd', recordings.crowd, (0.05 + 0.5 * stands) * (0.35 + 0.65 * near));
    player.loop('meadow', recordings.meadow, 0.2 * (1 - 0.7 * stands) * (0.4 + 0.6 * near));
    // widzowie witają auto, które wpada przed trybunę
    if (stands >= 0.8 && this.stands < 0.8 && speed > 25) this.cheer(0.22 + 0.2 * near);
    this.stands = stands;
    if (!garage) return;
    this.gun -= dt;
    if (this.gun > 0) return;
    const long = Math.random() < 0.4;
    this.gun = 2.8 + Math.random() * 4.5;
    const level = 0.14 + Math.random() * 0.14;
    player.play(
      recordings[long ? 'gunLong' : 'gunShort'],
      level,
      Math.random() * 1.4 - 0.7,
      0.94 + Math.random() * 0.14,
    );
  }

  /** Wiwat trybun. Kolejne nakładają się najwyżej co kilka sekund. */
  cheer(level: number): void {
    if (this.calm > 0) return;
    this.calm = 7;
    this.player.play(this.recordings.cheer, level, Math.random() * 0.6 - 0.3, 0.95 + Math.random() * 0.1);
  }
}
