/**
 * Ujęcie służb przy pracy. Kamera wisi nad jezdnią naprzeciw rozbitego auta, więc widać wrak, porządkowych i wóz za
 * bandą. Czysta matematyka: metry wzdłuż toru od auta i od osi toru.
 */
import type { Shot } from '../broadcast/angles.ts';
import type { ScenePath } from '../scene/path.ts';

const EYE = { back: 13, inward: 9, up: 6 } as const;
/** Pod dachem kamera wisi niżej. */
const INDOORS = 3.2;
const LOOK = { out: 2.6, up: 1.2 } as const;
const FOV = 45;

export function serviceShot(
  path: ScenePath,
  { distance, lateral }: { readonly distance: number; readonly lateral: number },
  { indoors, zoom }: { readonly indoors: boolean; readonly zoom: number },
): Shot {
  const side = lateral < 0 ? -1 : 1;
  const eye = path.at(distance - EYE.back, lateral - side * EYE.inward);
  const look = path.at(distance, lateral + side * LOOK.out);
  return {
    eye: [eye.x, eye.y + (indoors ? INDOORS : EYE.up), eye.z],
    look: [look.x, look.y + LOOK.up, look.z],
    fov: FOV * zoom,
    near: 0.3,
  };
}
