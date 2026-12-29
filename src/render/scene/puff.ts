/** Miękkie kłęby i krople wspólne dla mgły wodnej i dymu: jedna tekstura dla całej gry. */
import * as THREE from 'three';

let shared: THREE.CanvasTexture | null = null;

/** Lewa połowa: kłąb nierówny, żeby nie wyglądał jak dym z balonów. Prawa: krople, z których składa się wachlarz. */
export function puff(): THREE.CanvasTexture {
  if (shared) return shared;
  const size = 128;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [size * 2, size];
  const x = canvas.getContext('2d')!;
  const blob = (a: number, b: number, r: number, alpha: number): void => {
    const g = x.createRadialGradient(a, b, 0, a, b, r);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(a - r, b - r, r * 2, r * 2);
  };
  for (let i = 0; i < 46; i++) {
    const [a, d] = [i * 2.399963, Math.sqrt(i / 46) * 40];
    blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 12 + ((i * 7) % 12), 0.2);
  }
  for (let i = 0; i < 90; i++) {
    const [a, d] = [i * 2.399963, Math.sqrt(i / 90) * 52];
    blob(192 + Math.cos(a) * d, 64 + Math.sin(a) * d * 0.8, 2 + ((i * 5) % 7), 0.75);
  }
  blob(192, 64, 56, 0.3);
  return (shared = new THREE.CanvasTexture(canvas));
}
