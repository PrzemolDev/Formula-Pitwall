/**
 * Układ współrzędnych projektu: poprzeczny Mercator z południkiem osiowym w punkcie odniesienia, elipsoida GRS80.
 * W promieniu 5 km od niego błąd skali jest mniejszy niż 1 : 1 000 000, więc metr na planie to metr w terenie.
 *
 * Miejsca w projekcie są zapisane jako długość i szerokość geograficzna, a tor liczy się w metrach: x na wschód,
 * z na południe, tak jak w scenie 3D. Oba przeliczenia są tutaj, więc z toru zawsze da się wrócić na mapę.
 */
export type LonLat = readonly [lon: number, lat: number];
export type XZ = readonly [x: number, z: number];

const A = 6378137;
const F = 1 / 298.257222101;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const N1 = F / (2 - F);
const RAD = Math.PI / 180;

/** Długość łuku południka od równika. */
function meridian(lat: number): number {
  const n = N1;
  const [n2, n3, n4] = [n * n, n ** 3, n ** 4];
  const a = (A / (1 + n)) * (1 + n2 / 4 + n4 / 64);
  return (
    a *
    (lat -
      ((3 * n) / 2 - (9 * n3) / 16) * Math.sin(2 * lat) +
      ((15 * n2) / 16 - (15 * n4) / 32) * Math.sin(4 * lat) -
      ((35 * n3) / 48) * Math.sin(6 * lat) +
      ((315 * n4) / 512) * Math.sin(8 * lat))
  );
}

/** Szerokość geograficzna, której odpowiada łuk południka. */
function footpoint(m: number): number {
  let lat = m / A;
  for (let i = 0; i < 8; i++) lat += (m - meridian(lat)) / A;
  return lat;
}

/** Poprzeczny Mercator: wschód i północ w metrach od południka osiowego i od równika. */
export function mercator([lon, lat]: LonLat, lon0: number, k = 1): [number, number] {
  const f = lat * RAD;
  const [s, c] = [Math.sin(f), Math.cos(f)];
  const t = (s / c) ** 2;
  const e = EP2 * c * c;
  const a = (lon - lon0) * RAD * c;
  const nu = A / Math.sqrt(1 - E2 * s * s);
  const east =
    k * nu * (a + ((1 - t + e) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * e - 58 * EP2) * a ** 5) / 120);
  const north =
    k *
    (meridian(f) +
      nu *
        (s / c) *
        ((a * a) / 2 +
          ((5 - t + 9 * e + 4 * e * e) * a ** 4) / 24 +
          ((61 - 58 * t + t * t + 600 * e - 330 * EP2) * a ** 6) / 720));
  return [east, north];
}

export function fromMercator(east: number, north: number, lon0: number, k = 1): [number, number] {
  const f = footpoint(north / k);
  const [s, c] = [Math.sin(f), Math.cos(f)];
  const t = (s / c) ** 2;
  const e = EP2 * c * c;
  const w = 1 - E2 * s * s;
  const nu = A / Math.sqrt(w);
  const rho = (A * (1 - E2)) / w ** 1.5;
  const d = east / (nu * k);
  const lat =
    f -
    ((nu * (s / c)) / rho) *
      ((d * d) / 2 -
        ((5 + 3 * t + 10 * e - 4 * e * e - 9 * EP2) * d ** 4) / 24 +
        ((61 + 90 * t + 298 * e + 45 * t * t - 252 * EP2 - 3 * e * e) * d ** 6) / 720);
  const lon =
    (d - ((1 + 2 * t + e) * d ** 3) / 6 + ((5 - 2 * e + 28 * t - 3 * e * e + 8 * EP2 + 24 * t * t) * d ** 5) / 120) / c;
  return [lon0 + lon / RAD, lat / RAD];
}

/** Państwowy układ PL-1992 (EPSG:2180), w którym Geoportal podaje wysokości i zdjęcia: [wschód, północ]. */
export const doPL1992 = (p: LonLat): [number, number] => {
  const [e, n] = mercator(p, 19, 0.9993);
  return [e + 500000, n - 5300000];
};
export const zPL1992 = (e: number, n: number): [number, number] => fromMercator(e - 500000, n + 5300000, 19, 0.9993);

export interface Uklad {
  readonly odniesienie: LonLat;
  /** Z mapy na metry toru: x na wschód, z na południe. */
  metry(p: LonLat): [number, number];
  /** Z metrów toru z powrotem na mapę, zaokrąglone do około centymetra. */
  mapa(p: XZ): [number, number];
}

/** Zaokrąglenie współrzędnych geograficznych: siedem miejsc po przecinku to około 1 cm. */
export const e7 = (v: number): number => Math.round(v * 1e7) / 1e7;

export function uklad(odniesienie: LonLat): Uklad {
  const [lon0] = odniesienie;
  const [, n0] = mercator(odniesienie, lon0);
  return {
    odniesienie,
    metry: (p) => {
      const [e, n] = mercator(p, lon0);
      return [e, n0 - n];
    },
    mapa: ([x, z]) => {
      const [lon, lat] = fromMercator(x, n0 - z, lon0);
      return [e7(lon), e7(lat)];
    },
  };
}
