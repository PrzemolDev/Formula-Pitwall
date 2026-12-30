/** Puste krzesełka zamiast malowanych ludzi tam, gdzie siedzą postacie, żeby nikogo nie było widać dwa razy. */
import type * as THREE from 'three';

const HEAD = `#include <common>
  varying vec3 vFanAt; uniform float uLifeReach;
  float seated(){ return 1.-smoothstep(.8,1.,distance(cameraPosition,vFanAt)/uLifeReach); }`;
/** Malowana widownia na stopniach: kolumna obrazu to osoba, a ósma część wysokości to jeden rząd. */
const STEPS = `#include <map_fragment>
  { float t=fract(vMapUv.y*8.), k=seated(); vec3 step_=vec3(.20,.205,.215)*(.82+.18*smoothstep(0.,.25,t))*mix(1.,.55,smoothstep(.55,.95,t)); diffuseColor.rgb=mix(diffuseColor.rgb,step_,k); }`;
/** Widownia na trybunach z mapy: ten fragment shadera decyduje, na którym miejscu ktoś siedzi. */
const TAKEN = 'e=step(a,.86)';

export function emptySeats(material: THREE.MeshStandardMaterial, reach: { value: number }): void {
  if (material.userData['kibice']) return;
  material.userData['kibice'] = true;
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (sh, renderer) => {
    before(sh, renderer);
    sh.uniforms['uLifeReach'] = reach;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFanAt;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFanAt=transformed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', HEAD)
      .replace('#include <map_fragment>', material.map ? STEPS : '#include <map_fragment>')
      .replace(TAKEN, `${TAKEN}*(1.-seated())`);
  };
  material.customProgramCacheKey = () => `${key()}|puste`;
  material.needsUpdate = true;
}
