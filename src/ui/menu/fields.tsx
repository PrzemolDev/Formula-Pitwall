/** Wspólne pola ustawień: lista, suwak i przełącznik. */
import { SCALE } from '../../app/prefs.ts';

export function Choose<T extends string>(p: {
  id: string;
  name: string;
  value: T;
  list: ReadonlyArray<readonly [T, string]>;
  set: (v: T) => void;
}) {
  return (
    <label htmlFor={p.id} className="rg">
      {p.name}
      <select id={p.id} value={p.value} onChange={(e) => p.set(e.target.value as T)}>
        {p.list.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Range(p: {
  id: string;
  name: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  set: (v: number) => void;
}) {
  return (
    <label htmlFor={p.id} className="rg">
      {p.name}
      <input
        id={p.id}
        type="range"
        min={p.min ?? 0}
        max={p.max ?? 100}
        step={p.step ?? SCALE.step}
        value={p.value}
        disabled={p.disabled}
        onChange={(e) => p.set(Number(e.target.value))}
      />
      <output htmlFor={p.id}>{p.value}%</output>
    </label>
  );
}
export function Check(p: { id: string; name: string; note?: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <label htmlFor={p.id} className="ck2">
      <span>
        {p.name}
        {p.note && <small>{p.note}</small>}
      </span>
      <input id={p.id} type="checkbox" checked={p.on} onChange={(e) => p.set(e.target.checked)} />
    </label>
  );
}
