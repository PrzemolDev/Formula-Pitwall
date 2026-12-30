/** Warstwy mapy, które gracz może schować. Żółtej flagi i własnego auta nie da się wyłączyć. */
export const LAYERS = [
  ['sectors', 'Sektory'],
  ['drs', 'DRS'],
  ['numbers', 'Numery'],
  ['pit', 'Boksy'],
] as const;
export type Layer = (typeof LAYERS)[number][0];
export type Layers = Readonly<Record<Layer, boolean>>;

const KEY = 'pitwall-mapa';
export function readLayers(): Layers {
  let off: readonly string[] = [];
  try {
    off = (localStorage.getItem(KEY) ?? '').split(',');
  } catch {
    // pamięć przeglądarki bywa zablokowana: widać wszystko
  }
  return Object.fromEntries(LAYERS.map(([id]) => [id, !off.includes(id)])) as Layers;
}
/** Pokazuje albo chowa warstwę i zapamiętuje wybór. */
export function withLayer(layers: Layers, id: Layer): Layers {
  const next = { ...layers, [id]: !layers[id] };
  try {
    localStorage.setItem(KEY, LAYERS.flatMap(([k]) => (next[k] ? [] : [k])).join(','));
  } catch {
    // brak zapisu nie przeszkadza w grze
  }
  return next;
}
