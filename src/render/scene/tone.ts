/**
 * Zamiana światła na barwy ekranu.
 *
 * Do wersji 0.4.8 robiła to krzywa ACES. Przyciemniała czernie prawie trzykrotnie, więc nocą ginęły szczegóły ciemnych
 * bolidów i opon, a jasne barwy drużyn traciły nasycenie. Ta krzywa zostawia barwy w środku skali takie, jakie są
 * w malowaniu, łagodnie zagina dopiero jasne miejsca, a siłę czerni dobiera do pory dnia i pogody.
 *
 * three.js podaje krzywej tylko jedną liczbę, ekspozycję, dlatego niesie ona też nastrój i siłę efektu (toneOf). Przy sile
 * zero obraz przechodzi przez dawną krzywą, bez różnic.
 */
import * as THREE from 'three';
import type { Mood } from './mood.ts';

const STEP = 4;
const LEVEL = 16;
/** Ekspozycja (poniżej 4), nastrój i siła 0..1 w jednej liczbie. */
export function toneOf(exposure: number, { night, rain }: Mood, level: number): number {
  const strength = Math.round(Math.min(1, Math.max(0, level)) * 100);
  return strength ? exposure + STEP * (Number(night) + 2 * Number(rain)) + LEVEL * strength : exposure;
}

/** O ile jaśniej widać w tunelu w dzień i ile sekund oczy przyzwyczajają się do cienia i do słońca. */
const OPEN = 0.16;
const INTO = 0.5;
const OUT = 0.9;
/**
 * Oko w tunelu: obraz rozjaśnia się łagodnie po wjeździe, a po wyjeździe światło dzienne przez chwilę razi. Tablice
 * i światła zmieniają się tak samo jak reszta obrazu, więc nic nie ginie. Nocą tunel jest jaśniejszy od toru i oko śpi.
 */
export class Eye {
  private open = 0;
  /** under: jak głęboko pod dachem jest oglądane auto (0..1). Zwraca mnożnik ekspozycji. */
  update(under: number, { night }: Mood, dt: number, snap: boolean, level: number): number {
    const wanted = night ? 0 : under;
    this.open += (wanted - this.open) * (snap ? 1 : 1 - Math.exp(-dt / (wanted > this.open ? INTO : OUT)));
    return 1 + OPEN * this.open * level;
  }
}

const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
const aces = /vec3 ACESFilmicToneMapping\([\s\S]*?\n}/
  .exec(chunk)![0]
  .replace('ACESFilmicToneMapping( vec3 color )', 'oldTone(vec3 color,float exposure)')
  .replace('toneMappingExposure', 'exposure');

THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `${aces}
  // haze: ile białej poświaty odbitego nieba zdjąć z barwy, a zarazem jak ciemne są czernie; gain: jasność środka skali
  vec3 newTone(vec3 c,float haze,float gain){
    c*=gain;
    float x=min(c.r,min(c.g,c.b)); c-=haze*(x<.08?x-6.25*x*x:.04);
    float peak=max(c.r,max(c.g,c.b));
    const float KNEE=.55;
    if(peak<=KNEE)return max(c,0.);
    float d=1.-KNEE,out_=1.-d*d/(peak+d-KNEE);
    // bardzo jasne światło idzie w stronę bieli, zamiast zmieniać barwę
    return mix(c*(out_/peak),vec3(out_),1.-1./(.15*(peak-out_)+1.));
  }
  vec3 CustomToneMapping(vec3 color){
    float level=floor(toneMappingExposure/${LEVEL}.),rest=toneMappingExposure-level*${LEVEL}.,mood=floor(rest/${STEP}.),exposure=rest-mood*${STEP}.;
    vec3 old=oldTone(color,exposure);
    if(level<.5)return old;
    bool night=mod(mood,2.)>.5,rain=mood>1.5;
    vec3 now=newTone(color*exposure,night?.75:rain?.95:1.,night?1.28:1.32);
    return mix(old,now,min(1.,level*.01));
  }`,
);
