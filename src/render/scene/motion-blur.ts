/**
 * Rozmycie ruchu. Kamera jedzie razem z oglądanym bolidem, więc przy dużej prędkości tor i otoczenie uciekają do tyłu:
 * właśnie one się rozmywają, wzdłuż kierunku jazdy. Bolidy, deszcz, światła i znacznik pod autem zostają ostre.
 *
 * Gotowy obraz jest kopiowany z ekranu, a jeden pełnoekranowy przebieg uśrednia go wzdłuż drogi, którą punkt na
 * wysokości jezdni pokonuje w czasie „otwartej migawki". Bez prędkości przebiegu w ogóle nie ma, a obraz jest taki sam
 * jak przedtem. To wyłącznie wygląd: nic stąd nie wraca do wyścigu.
 */
import * as THREE from 'three';

/** Rzeczy rysowane na końcu, na rozmytym obrazie. */
export const OVER_BLUR = 1;
/** Rzeczy, które się nie rozmywają: maska z ich sylwetkami. */
export const KEPT_SHARP = 2;

/** Od tej prędkości (m/s) ruch zaczyna się rozmywać i przy tej jest rozmyty w pełni: około 110 i 290 km/h. */
const FROM = 30;
const FULL = 80;
/** Czas otwarcia migawki przy pełnej prędkości (s): krótki, żeby faktura jezdni i trawy była widoczna także w pędzie. */
const SHUTTER = 1 / 110;
/** Najdłuższa smuga jako część wysokości obrazu, żeby przy zbliżeniu dało się czytać tor. */
const LONGEST = 0.07;
const TAPS = 12;

/** Ile metrów drogi zlewa się w jedną smugę przy tej prędkości. */
export function streak(speed: number): number {
  const t = Math.min(1, Math.max(0, (speed - FROM) / (FULL - FROM)));
  return speed * SHUTTER * t * t * (3 - 2 * t);
}

export interface Motion {
  /** Punkt na jezdni i kierunek jazdy. */
  readonly y: number;
  readonly tx: number;
  readonly tz: number;
  /** Długość smugi w świecie (m). */
  readonly metres: number;
  /** Drganie gorącego powietrza: siła 0..1 i zegar (s). */
  readonly heat?: readonly [number, number];
}

export class MotionBlur {
  private picture: THREE.FramebufferTexture | null = null;
  private readonly mask = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RedFormat });
  private readonly white = new THREE.MeshBasicMaterial({ color: '#fff', side: THREE.DoubleSide, toneMapped: false });
  private readonly scene = new THREE.Scene();
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly pass: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly size = new THREE.Vector2();

  constructor() {
    this.white.fog = false;
    this.pass = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uPicture: { value: null },
          uSharp: { value: this.mask.texture },
          uView: { value: new THREE.Matrix4() },
          uBack: { value: new THREE.Matrix4() },
          uEye: { value: new THREE.Vector3() },
          uGround: { value: 0 },
          uMove: { value: new THREE.Vector3() },
          uAspect: { value: 1 },
          uHeat: { value: new THREE.Vector2() },
        },
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
        fragmentShader: `varying vec2 vUv; uniform sampler2D uPicture,uSharp; uniform mat4 uView,uBack; uniform vec3 uEye,uMove;
          uniform float uGround,uAspect; uniform vec2 uHeat;
          vec2 seen(vec3 p){ vec4 c=uView*vec4(p,1.); return c.xy/c.w*.5+.5; }
          /* gorące powietrze faluje tylko nad daleką jezdnią oglądaną prawie poziomo; ostre rzeczy (auta, tablice) nie drgają
             ani nie są rozciągane na boki */
          vec2 shimmer(float slope,float metres,float sharp){
            float k=uHeat.x*(1.-smoothstep(.03,.17,abs(slope)))*smoothstep(25.,90.,metres)*(1.-sharp);
            if(k<=0.)return vec2(0.);
            float up=vUv.y*150.-uHeat.y*7.,a=sin(up+2.1*sin(vUv.x*uAspect*38.+uHeat.y*1.7)),b=sin(up*1.9+vUv.x*uAspect*61.);
            vec2 d=vec2(a*.6+b*.4,.45*b)*k*.0016; d.x/=uAspect;
            return texture2D(uSharp,vUv+d).r>0.?vec2(0.):d;
          }
          void main(){
            float sharp=texture2D(uSharp,vUv).r;
            vec4 far=uBack*vec4(vUv*2.-1.,1.,1.); vec3 ray=far.xyz/far.w-uEye;
            float reach=length(ray),slope=ray.y/reach;
            vec2 bent=vUv;
            if(uHeat.x>0.)bent+=shimmer(slope,slope<0.?(uGround-uEye.y)/slope:400.,sharp);
            vec3 here=texture2D(uPicture,bent).rgb;
            float t=(uGround-uEye.y)/min(ray.y,-1e-4);
            vec2 way=vec2(0.);
            // nad horyzontem jest niebo, które się nie przesuwa
            if(ray.y<0.){ vec3 p=uEye+ray*t; way=seen(p+uMove*.5)-seen(p-uMove*.5); }
            way.x*=uAspect; float len=length(way); way*=min(1.,${LONGEST}/max(len,1e-5)); way.x/=uAspect;
            float start=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
            vec3 sum=here*.001; float all=.001;
            for(int i=0;i<${TAPS};i++){
              vec2 at=bent+way*((float(i)+.5+start*.8)/${TAPS}.-.5);
              // bolid nie ciągnie za sobą własnej smugi po asfalcie
              float w=(1.-texture2D(uSharp,at).r)*step(0.,at.x)*step(at.x,1.)*step(0.,at.y)*step(at.y,1.);
              sum+=texture2D(uPicture,at).rgb*w; all+=w;
            }
            gl_FragColor=vec4(mix(sum/all,here,sharp),1.);
          }`,
      }),
    );
    this.pass.frustumCulled = false;
    this.scene.add(this.pass);
  }

  /**
   * Rysuje scenę z rozmyciem. Wszystko z warstwy OVER_BLUR trafia na wierzch, już ostre. half: zasłona nad miejscami,
   * w których ostry obraz ma przebijać spod smugi; jej kolor mówi, jak mocno.
   */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    motion: Motion,
    half: THREE.Mesh | null = null,
  ): void {
    const { width, height } = renderer.getDrawingBufferSize(this.size);
    if (this.picture?.image.width !== width || this.picture.image.height !== height) {
      this.picture?.dispose();
      this.picture = new THREE.FramebufferTexture(width, height);
      this.picture.minFilter = this.picture.magFilter = THREE.LinearFilter;
      this.mask.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    }
    const layers = camera.layers.mask;
    const { background, overrideMaterial } = scene;
    const { shadowMap, autoClear } = renderer;
    const { autoUpdate } = shadowMap;
    camera.layers.set(0);
    renderer.render(scene, camera);
    renderer.copyFramebufferToTexture(new THREE.Vector2(0, 0), this.picture);

    // cienie z tej klatki już są, a tło nie może zmazać obrazu
    shadowMap.autoUpdate = false;
    scene.background = null;
    camera.layers.set(KEPT_SHARP);
    scene.overrideMaterial = this.white;
    renderer.setRenderTarget(this.mask);
    if (half) {
      half.layers.enable(KEPT_SHARP);
      renderer.render(half, camera);
      renderer.autoClear = false;
    }
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = overrideMaterial;

    renderer.autoClear = false;
    const u = this.pass.material.uniforms;
    u['uPicture']!.value = this.picture;
    const view = (u['uView']!.value as THREE.Matrix4).multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    (u['uBack']!.value as THREE.Matrix4).copy(view).invert();
    (u['uEye']!.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
    u['uGround']!.value = motion.y;
    (u['uMove']!.value as THREE.Vector3).set(motion.tx, 0, motion.tz).multiplyScalar(motion.metres);
    u['uAspect']!.value = width / height;
    (u['uHeat']!.value as THREE.Vector2).set(...(motion.heat ?? [0, 0]));
    renderer.render(this.scene, this.flat);
    camera.layers.set(OVER_BLUR);
    renderer.render(scene, camera);

    renderer.autoClear = autoClear;
    shadowMap.autoUpdate = autoUpdate;
    scene.background = background;
    camera.layers.mask = layers;
  }

  dispose(): void {
    this.picture?.dispose();
    this.mask.dispose();
    this.white.dispose();
    this.pass.geometry.dispose();
    this.pass.material.dispose();
  }
}

/** Zaznacza bryły, które mają zostać ostre. */
export function keepSharp(o: THREE.Object3D): void {
  o.traverse((part) => {
    // cień leży na asfalcie: rozmywa się razem z nim
    if (part instanceof THREE.Mesh && part.renderOrder < 8) part.layers.enable(KEPT_SHARP);
  });
}
