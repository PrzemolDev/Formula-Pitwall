/** Profil pod mapą: wysokość, szerokość i prędkość wzdłuż okrążenia. Najechanie pokazuje miejsce na mapie. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { l } from './kroki.tsx';
import { mapaEdytora } from './main.tsx';
import { useStan } from './stan.ts';

export function Profil(): ReactNode {
  const { podglad: g, wyscig } = useStan();
  const el = useRef<HTMLCanvasElement>(null);
  const [i, setI] = useState<number | null>(null);
  const [szer, setSzer] = useState(0);
  useEffect(() => {
    const r = new ResizeObserver(([e]) => setSzer(e!.contentRect.width));
    r.observe(el.current!);
    return () => r.disconnect();
  }, []);
  useEffect(() => {
    const p = el.current!;
    const gestosc = window.devicePixelRatio || 1;
    const [w, h] = [p.clientWidth, p.clientHeight];
    [p.width, p.height] = [w * gestosc, h * gestosc];
    const c = p.getContext('2d')!;
    c.scale(gestosc, gestosc);
    c.clearRect(0, 0, w, h);
    if (!g || !wyscig) return;
    const pasmo = (
      d: Float64Array,
      y0: number,
      y1: number,
      kolor: string,
      od: number,
      do_: number,
      wypelnij: boolean,
    ): void => {
      c.beginPath();
      for (let x = 0; x <= w; x++) {
        const v = d[Math.min(g.n - 1, Math.floor((x / w) * g.n))]!;
        const y = y1 - ((v - od) / Math.max(do_ - od, 1e-6)) * (y1 - y0);
        if (x) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      if (wypelnij) {
        c.lineTo(w, y1);
        c.lineTo(0, y1);
        c.fillStyle = kolor;
        c.fill();
      } else {
        c.strokeStyle = kolor;
        c.lineWidth = 1.5;
        c.stroke();
      }
    };
    const [min, max] = [Math.min(...g.wysokosci), Math.max(...g.wysokosci)];
    pasmo(g.wysokosci, 8, h * 0.56, '#cbd8bd', min - 1, Math.max(max, min + 4), true);
    pasmo(g.predkosc, 8, h * 0.56, '#2f6fdb', 0, Math.max(...g.predkosc), false);
    pasmo(g.szerokosc, h * 0.62, h - 2, '#8b8f95', 4, Math.max(...g.szerokosc), true);
    c.fillStyle = 'rgb(224 51 43 / 14%)';
    for (const z of g.weekend.zakrety) {
      const [a, b] = [(z.od / g.L) * w, (z.do / g.L) * w];
      if (b > a) c.fillRect(a, 0, b - a, h);
    }
    if (i !== null) {
      c.fillStyle = '#111';
      c.fillRect((i / g.n) * w, 0, 1, h);
    }
  }, [g, i, szer, wyscig]);
  const wskaz = (nr: number | null): void => {
    setI(nr);
    mapaEdytora?.wskaz(nr);
  };
  return (
    <div className="profil">
      <canvas
        ref={el}
        aria-label="Profil okrążenia"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          if (g) wskaz(Math.min(g.n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * g.n))));
        }}
        onPointerLeave={() => wskaz(null)}
        onClick={() => {
          if (g && i !== null) mapaEdytora?.pokaz([g.x[i]!, g.z[i]!]);
        }}
      />
      <p>
        {g && i !== null
          ? `${l(i * g.ds)} m toru: szerokość ${l(g.szerokosc[i]!, 1)} m, prędkość ${l(g.predkosc[i]! * 3.6)} km/h${g.zTerenu ? `, ${l(g.wysokosci[i]!, 1)} m n.p.m.` : ''}, oś ${l(g.odchylenie[i]!, 1)} m od osi ulicy`
          : 'Zielone tło: wysokość. Niebieska linia: prędkość. Szary pas: szerokość jezdni. Różowe paski: zakręty.'}
      </p>
    </div>
  );
}
