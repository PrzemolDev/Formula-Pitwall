/**
 * Rzeźby na rondach w Rybniku: żużlowcy na Gliwickim i stalowe łuki na Wodzisławskim. To własne, uproszczone bryły:
 * sylwetkę żużlowców ustalono ze zdjęć w internecie, a łuki tylko z cienia na zdjęciu lotniczym, więc ich kształt jest
 * oszacowany. Zdjęcia nie trafiły ani do modeli, ani do repozytorium.
 *
 *   node --experimental-strip-types generator/narzedzia/rzezby.ts tory-wlasne/rybnik/modele
 */
import { zapiszModel } from './bryly.ts';
import { type P3, Siatka } from './glb.ts';

type Ruch = (p: P3) => P3;
const minus = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const wektorowy = (a: P3, b: P3): P3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const wersor = (a: P3): P3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Rura od a do b o promieniach ra i rb, z zaślepionymi końcami. */
function rura(s: Siatka, a: P3, b: P3, ra: number, rb: number, kolor: string, n = 7): void {
  const d = wersor(minus(b, a));
  const u = wersor(wektorowy(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const v = wektorowy(d, u);
  const krag = (c: P3, r: number): P3[] =>
    Array.from({ length: n }, (_, i) => {
      const t = (i / n) * 2 * Math.PI;
      const [x, y] = [Math.cos(t) * r, Math.sin(t) * r];
      return [c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y, c[2] + u[2] * x + v[2] * y];
    });
  const [p, q] = [krag(a, ra), krag(b, rb)];
  s.bryla(p, q, kolor);
  s.sciana([...p].reverse(), kolor);
}
/** Elipsoida o półosiach r, obrócona i przesunięta ruchem m. */
function bryla(s: Siatka, c: P3, r: P3, m: Ruch, kolor: string, n = 9): void {
  const q = (i: number, j: number): P3 => {
    const [a, b] = [(i / n) * 2 * Math.PI, (j / (n - 3)) * Math.PI];
    return m([
      c[0] + r[0] * Math.sin(b) * Math.cos(a),
      c[1] + r[1] * Math.cos(b),
      c[2] + r[2] * Math.sin(b) * Math.sin(a),
    ]);
  };
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n - 3; j++) {
      s.trojkat(q(i, j), q(i + 1, j + 1), q(i, j + 1), kolor);
      s.trojkat(q(i, j), q(i + 1, j), q(i + 1, j + 1), kolor);
    }
}

/** Żużlowiec w ślizgu: przód w stronę x, pochylony do środka łuku, lewa noga wysunięta po torze. */
function zuzlowiec(s: Siatka, m: Ruch): void {
  const [STAL, CIEMNA, RDZA] = ['#4b4745', '#35322f', '#6a564a'];
  const r = (a: P3, b: P3, ra: number, rb = ra, kolor = STAL): void => rura(s, m(a), m(b), ra, rb, kolor);
  // koła: obręcz z odcinków i szprychy; przednie skręcone w stronę poślizgu
  const kolo = (x: number, prom: number, skret: number, gruba: number): void => {
    const q = (i: number, d: number): P3 => {
      const t = (i / 18) * 2 * Math.PI;
      return [x + Math.cos(t) * d * Math.cos(skret), prom + Math.sin(t) * d, Math.cos(t) * d * Math.sin(skret)];
    };
    for (let i = 0; i < 18; i++) r(q(i, prom - gruba), q(i + 1, prom - gruba), gruba, gruba, CIEMNA);
    for (let i = 0; i < 9; i++) r(q(i * 2, 0.06), q(i * 2, prom - gruba), 0.014);
    r([x - Math.sin(skret) * 0.14, prom, -Math.cos(skret) * -0.14], [x + Math.sin(skret) * 0.14, prom, -0.14], 0.07);
  };
  kolo(-1.15, 0.56, 0, 0.075);
  kolo(1.25, 0.58, 0.5, 0.06);
  // rama, silnik i widelec
  r([-1.15, 0.56, 0.12], [-0.35, 0.62, 0.1], 0.045);
  r([-1.15, 0.56, -0.12], [-0.35, 0.62, -0.1], 0.045);
  r([-0.35, 0.5, 0], [0.45, 0.48, 0], 0.06);
  r([0.45, 0.48, 0], [0.85, 1.35, 0], 0.055);
  r([-0.35, 0.55, 0], [-0.45, 1.15, 0], 0.05);
  r([-0.45, 1.15, 0], [0.82, 1.3, 0], 0.055);
  bryla(s, [0.08, 0.78, 0], [0.3, 0.3, 0.2], m, RDZA);
  r([0.08, 0.95, 0], [0.2, 1.22, 0], 0.13, 0.15);
  r([0.15, 0.7, 0.2], [-1.2, 0.5, 0.3], 0.05, 0.075, RDZA);
  bryla(s, [0.28, 1.36, 0], [0.36, 0.14, 0.16], m, STAL);
  bryla(s, [-0.5, 1.24, 0], [0.34, 0.07, 0.15], m, CIEMNA);
  for (const e of [-0.12, 0.12]) r([0.8, 1.5, e], [1.25 + e * 0.5, 0.58, e * 1.1], 0.04);
  r([0.72, 1.62, -0.52], [0.72, 1.62, 0.52], 0.035);
  r([-1.55, 1.02, 0], [-0.9, 1.2, 0], 0.13, 0.11, STAL);
  // jeździec: tułów pochylony nad kierownicą, kask z daszkiem
  const [biodra, barki]: [P3, P3] = [
    [-0.5, 1.42, 0],
    [0.12, 2.2, -0.08],
  ];
  r(biodra, barki, 0.21, 0.27);
  bryla(s, barki, [0.24, 0.2, 0.4], m, STAL);
  bryla(s, [0.36, 2.52, -0.1], [0.24, 0.25, 0.21], m, CIEMNA);
  r([0.5, 2.62, -0.1], [0.82, 2.58, -0.1], 0.13, 0.1, CIEMNA);
  for (const e of [-1, 1]) {
    const lokiec: P3 = [0.35, 1.86, e * 0.62];
    r([0.14, 2.18, e * 0.33], lokiec, 0.11, 0.09);
    r(lokiec, [0.72, 1.64, e * 0.45], 0.09, 0.07);
  }
  r([-0.48, 1.4, 0.16], [0.22, 1.2, 0.34], 0.15, 0.12);
  r([0.22, 1.2, 0.34], [-0.05, 0.55, 0.3], 0.12, 0.08);
  r([-0.12, 0.5, 0.3], [0.2, 0.48, 0.3], 0.09);
  r([-0.48, 1.4, -0.16], [0.4, 1.02, -0.5], 0.15, 0.12);
  r([0.4, 1.02, -0.5], [0.95, 0.62, -0.78], 0.12, 0.08);
  r([0.9, 0.62, -0.78], [1.28, 0.66, -0.82], 0.1, 0.07, CIEMNA);
}
function zuzlowcy(): Siatka {
  const s = new Siatka();
  const ruch =
    (x0: number, z0: number, kat: number, przechyl: number, skala: number): Ruch =>
    ([x, y, z]) => {
      const [c, d] = [Math.cos(przechyl), Math.sin(przechyl)];
      const [y1, z1] = [y * c + z * d, z * c - y * d];
      const [a, b] = [Math.cos(kat), Math.sin(kat)];
      return [x0 + (x * a - z1 * b) * skala, 0.32 + Math.max(-0.02, y1) * skala, z0 + (x * b + z1 * a) * skala];
    };
  // niska podstawa z szyn
  for (const z of [-1.5, -0.4, 0.8, 1.9])
    s.budynek(
      [
        [-2.8, -z - 0.09],
        [2.8, -z - 0.09],
        [2.8, -z + 0.09],
        [-2.8, -z + 0.09],
      ],
      [-0.1, 0.3],
      '#5b4a40',
      '#6a5649',
    );
  for (const x of [-2.4, 0, 2.4])
    s.budynek(
      [
        [x - 0.12, -2],
        [x + 0.12, -2],
        [x + 0.12, 1.6],
        [x - 0.12, 1.6],
      ],
      [-0.1, 0.24],
      '#4d423b',
      '#5b4a40',
    );
  zuzlowiec(s, ruch(0.5, -0.25, -0.1, 0.42, 1.4));
  zuzlowiec(s, ruch(-0.7, 1.75, 0.05, 0.5, 1.4));
  return s;
}

/** Łuki ze stalowych rur wychodzące z okrągłego klombu. */
function luki(): Siatka {
  const s = new Siatka();
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * 2 * Math.PI + 0.3;
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    const [zasieg, h] = [2.1 + (k % 3) * 0.45, 3.4 + (k % 2) * 0.9];
    const q = (t: number): P3 => {
      const r = 1.1 - 1.9 * t + (zasieg + 0.8) * t * t;
      return [dx * r, h * 4 * t * (1 - t) * 0.55 + h * 0.62 * t, dz * r];
    };
    for (let i = 0; i < 10; i++) rura(s, q(i / 10), q((i + 1) / 10), 0.06, 0.06, '#a9afb3', 6);
  }
  return s;
}

const cel = process.argv[2];
if (!cel) throw new Error('Podaj folder na modele.');
zapiszModel(cel, 'zuzlowcy', 'Żużlowcy', zuzlowcy(), 467558.9, 248408.4);
zapiszModel(cel, 'luki-wodzislawskie', 'Łuki na rondzie Wodzisławskim', luki(), 466577.4, 247024.5);
