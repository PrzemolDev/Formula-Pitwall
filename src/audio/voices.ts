/** Nagrane kwestie radiowe. Są wbudowane w grę, więc radio działa bez internetu, także z jednego pliku HTML. */
import type { LineId } from './radio.ts';

const FILES = import.meta.glob<string>('./glosy/*.mp3', { query: '?inline', import: 'default', eager: true });
/** Kwestie z imionami, jeśli są na tym komputerze. */
const OWN = import.meta.glob<string>('@prywatne/glosy/*.mp3', { query: '?inline', import: 'default', eager: true });
const named = Object.fromEntries(Object.entries(OWN).map(([path, url]) => [path.split('/').at(-1), url]));
const ready = new Map<LineId, Promise<AudioBuffer>>();

export const recorded = (id: LineId): string | undefined => FILES[`./glosy/${id}.mp3`] ?? named[`${id}.mp3`];

export async function voiceClip(ctx: BaseAudioContext, id: LineId): Promise<AudioBuffer | null> {
  const url = recorded(id);
  if (!url) return null;
  let clip = ready.get(id);
  if (!clip) {
    const text = atob(url.slice(url.indexOf(',') + 1));
    clip = ctx.decodeAudioData(Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer);
    ready.set(id, clip);
  }
  return clip;
}
