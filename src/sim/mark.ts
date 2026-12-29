/** Skrót tekstu (FNV-1a, 32 bity). Taki sam w każdej przeglądarce i w Node.js. */
export function textMark(text: string, from = 0): number {
  let h = (0x811c9dc5 ^ from) >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
