/** Własne modele GLB z paczki toru: odczyt z tekstu i sprowadzenie do jednej skali. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { TrackPack, WorldModel } from './pack.ts';

export interface ReadyModel {
  readonly at: WorldModel;
  readonly scene: THREE.Object3D;
}
export async function readModels(pack: TrackPack): Promise<ReadyModel[]> {
  const loader = new GLTFLoader();
  const files = new Map<string, THREE.Object3D>();
  for (const [name, text] of Object.entries(pack.modele)) {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    files.set(name, (await loader.parseAsync(bytes.buffer, '')).scene);
  }
  return pack.swiat.modele.flatMap((at) => {
    const scene = files.get(at.plik);
    return scene ? [{ at, scene: scene.clone(true) }] : [];
  });
}
