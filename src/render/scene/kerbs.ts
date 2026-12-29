/** Wysokość zewnętrznego brzegu tarki (m). */
const TOP = 0.09;

/**
 * Tarka z bliska: spoiny między odlewami, poprzeczne żebra, farba starta przez koła i ślady gumy przy jezdni. Barwy
 * i rytm pasów zostają te same. Szczegół znika, zanim stałby się cieńszy niż piksel, więc z daleka nic nie miga.
 * Oczekuje vUv.x w odlewach (jeden ma około 2,5 m), vUv.y od jezdni (0) do zewnętrznego brzegu (1), uN i vW.
 */
export const KERB_GLSL = `{
      float px=max(fwidth(vUv.x)*2.5,1e-4),py=max(fwidth(vUv.y)*1.4,1e-4);
      float joint=abs(fract(vUv.x+.5)-.5)*2.5;
      diffuseColor.rgb*=1.-.6*clamp((.02-joint)/px+.5,0.,1.)*min(1.,.05/px);
      /* żebra co 28 cm: jaśniejszy grzbiet i ciemniejszy bok */
      float rib=fract(vUv.x*9.); diffuseColor.rgb*=1.+(smoothstep(0.,.25,rib)*smoothstep(1.,.45,rib)-.55)*.24*smoothstep(.16,.05,px);
      float rough_=texture2D(uN,vec2(vUv.x*.23,vUv.y*.35)).g,fine=texture2D(uN,vW.xz*1.7).r;
      float gone=smoothstep(.52,.78,rough_*.75+fine*.25+.24*(1.-vUv.y))*smoothstep(.95,.5,vUv.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.295,.285)*(.7+.6*fine),gone*.45);
      diffuseColor.rgb*=1.-.42*smoothstep(.34,.0,vUv.y)*(.35+.65*rough_);
      diffuseColor.rgb*=1.-.3*clamp((.03-(1.-vUv.y)*1.4)/py+.5,0.,1.)*min(1.,.06/py);
    }`;

/** Wysokość tarek pod kołem, zapisana przy ich budowaniu, więc zgadza się z tym, co widać. Tylko dla obrazu. */
export class Kerbs {
  /** Szerokość tarki (m) po lewej i po prawej w każdym punkcie toru, 0 tam, gdzie jej nie ma. */
  private readonly width: readonly [Float32Array, Float32Array];
  /** Szerokość niższego pasa za tarką. */
  private readonly after: readonly [Float32Array, Float32Array];
  private readonly ds: number;

  constructor(points: number, ds: number) {
    this.ds = ds;
    this.width = [new Float32Array(points), new Float32Array(points)];
    this.after = [new Float32Array(points), new Float32Array(points)];
  }

  add(from: number, count: number, side: number, width: number, after: number): void {
    const [w, a] = [this.width[side > 0 ? 1 : 0], this.after[side > 0 ? 1 : 0]];
    for (let i = from; i < Math.min(w.length, from + count); i++) {
      w[i] = width;
      a[i] = after;
    }
  }

  /** Te same tarki na nitce o innym podziale: map podaje dla jej punktów numery punktów tutaj. */
  along(map: readonly number[], ds: number): Kerbs {
    const other = new Kerbs(map.length, ds);
    for (const k of [0, 1] as const)
      map.forEach((from, i) => {
        other.width[k][i] = this.width[k][from]!;
        other.after[k][i] = this.after[k][from]!;
      });
    return other;
  }

  /** out: ile metrów za krawędzią jezdni; ujemne to jeszcze jezdnia. Końce tarki wznoszą się łagodnie. */
  height(distance: number, side: number, out: number): number {
    if (out <= 0) return 0;
    const k = side > 0 ? 1 : 0;
    const n = this.width[k].length;
    const i = Math.round(distance / this.ds);
    const reach = Math.max(1, Math.round(1.2 / this.ds));
    let sum = 0;
    for (let j = -reach; j <= reach; j++) {
      const at = (((i + j) % n) + n) % n;
      const [w, a] = [this.width[k][at]!, this.after[k][at]!];
      if (w === 0) continue;
      if (out <= w) sum += 0.03 + (TOP - 0.03) * (out / w);
      else if (out <= w + a) sum += TOP - (TOP - 0.05) * ((out - w) / a);
      // za tarką koło zjeżdża z niej na szerokości opony
      else sum += Math.max(0, (a ? 0.05 : TOP) * (1 - (out - w - a) / 0.3));
    }
    return sum / (2 * reach + 1);
  }
}
