import { useEffect, useRef, useState, type PointerEvent, type CSSProperties } from 'react';

type Place = readonly [number, number];
/** Tyle pikseli okna zostaje zawsze na ekranie, żeby dało się je złapać z powrotem. */
const KEEP = 48;

const read = (key: string): Place | null => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? (v as unknown as Place) : null;
  } catch {
    return null;
  }
};
const write = (key: string, at: Place | null): void => {
  try {
    if (at) localStorage.setItem(key, JSON.stringify(at));
    else localStorage.removeItem(key);
  } catch {
    // bez zapisu okno wraca na swoje miejsce po odświeżeniu
  }
};

/**
 * Okno przesuwane za nagłówek myszą albo palcem. Miejsce zostaje w przeglądarce, a dwuklik przywraca domyślne.
 * Dopóki nikt go nie ruszył, o położeniu decyduje arkusz stylów.
 */
export function useDrag(key: string) {
  const box = useRef<HTMLElement>(null);
  const grab = useRef<Place | null>(null);
  const [at, setAt] = useState(() => read(key));

  const inside = ([x, y]: Place): Place => {
    const { offsetWidth: w = 0 } = box.current ?? {};
    return [
      Math.round(Math.min(Math.max(x, KEEP - w), innerWidth - KEEP)),
      Math.round(Math.min(Math.max(y, 0), innerHeight - KEEP)),
    ];
  };
  // mniejsze okno przeglądarki nie może zostawić panelu poza ekranem
  useEffect(() => {
    const fit = (): void => setAt((now) => now && inside(now));
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, []);

  const style: CSSProperties | undefined = at
    ? { left: at[0], top: at[1], right: 'auto', bottom: 'auto', transform: 'none' }
    : undefined;
  const handle = {
    onPointerDown: (e: PointerEvent<HTMLElement>): void => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      const { left, top } = box.current!.getBoundingClientRect();
      grab.current = [e.clientX - left, e.clientY - top];
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    onPointerMove: (e: PointerEvent<HTMLElement>): void => {
      if (grab.current) setAt(inside([e.clientX - grab.current[0], e.clientY - grab.current[1]]));
    },
    onPointerUp: (): void => {
      if (grab.current) write(key, at);
      grab.current = null;
    },
    onPointerCancel: (): void => {
      grab.current = null;
    },
    onDoubleClick: (): void => {
      setAt(null);
      write(key, null);
    },
  };
  return { box, style, handle };
}
