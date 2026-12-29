/* Obiekty charakterystyczne torów. Własne, uproszczone bryły w prawdziwych miejscach.
   Przeniesione z prezentacji 25 torów. Kształty i położenia pochodzą z danych o prawdziwych miejscach, wygląd jest własny. */
import { Geo } from './core.js';

const LAND = {
  monaco(c) {
    /* tunel: półprzezroczysty strop, żeby było widać bolid */
    const { P, D } = c,
      q = (n) => D.cor.find((e) => e[0] === String(n))[1],
      s0 = q(8) + 30,
      s1 = q(9) + 95,
      g = new Geo(),
      e = new Geo();
    for (let s = s0; s < s1; s += 10) {
      const a = (z, d, h) => {
          const r = P.at(z, d, h);
          return [r.x, r.y, r.z];
        },
        t = Math.min(s1, s + 10),
        w = 8.2;
      g.quad(a(s, -w, 6.6), a(t, -w, 6.6), a(t, w, 6.6), a(s, w, 6.6), '#b9c0c6');
      for (const k of [-w, w]) {
        g.quad(a(s, k, 0), a(t, k, 0), a(t, k, 6.6), a(s, k, 6.6), '#a7adb2');
        e.tube(a(s, k, 6.7), a(t, k, 6.7), 0.28, '#f4f1ea', 5);
      }
      e.tube(a(s, -w, 6.7), a(s, w, 6.7), 0.16, '#dfe2e4', 4);
    }
    for (const s of [s0, s1]) {
      const m = P.at(s, 0),
        an = c.ang(m);
      e.box(m.x, m.y + 6.2, m.z, 1.4, 1.6, 17.6, an, '#e8e4da');
    }
    c.add(g.build(), c.vm({ transparent: true, opacity: 0.3, depthWrite: false }), { order: 12, recv: false });
    c.add(e.build(), c.vm(), { cast: false });
  },
};
export const landmarks = (id, c) => LAND[id]?.(c);
