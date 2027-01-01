/**
 * Podgląd dla autora toru: nazwa, metry i strona nad każdym obiektem oraz koło wolnego miejsca, które obiekt robi
 * w drzewach i budynkach. Czerwony podpis oznacza uwagę z kontroli. Włącza go suwak w trybie deweloperskim (?obraz),
 * a gracz go nie widzi. Siatki powstają dopiero przy pierwszym włączeniu.
 */
import * as THREE from 'three';
import { halfAt, type Track } from '../../sim/track.ts';
import { OVER_BLUR } from '../scene/motion-blur.ts';
import { metres, type Problem } from './check.ts';
import type { Ground } from './ground.ts';
import { FONT } from './kit.ts';
import { CLEAR, type TrackObject } from './objects.ts';

const LABEL = { w: 512, h: 104 };

function label(lines: readonly [string, string], bad: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [LABEL.w, LABEL.h];
  const x = canvas.getContext('2d')!;
  x.fillStyle = bad ? '#a81e10' : '#0b2a4a';
  x.fillRect(0, 0, LABEL.w, LABEL.h);
  x.fillStyle = '#ffffff';
  x.textBaseline = 'middle';
  x.font = `800 42px ${FONT}`;
  x.fillText(lines[0], 12, 30, LABEL.w - 24);
  x.font = `600 34px ${FONT}`;
  x.fillText(lines[1], 12, 76, LABEL.w - 24);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false }));
  sprite.scale.set(13, (13 * LABEL.h) / LABEL.w, 1);
  sprite.renderOrder = 50;
  sprite.layers.set(OVER_BLUR);
  return sprite;
}

export class Preview {
  readonly group = new THREE.Group();

  constructor(track: Track, ground: Ground, objects: readonly TrackObject[], notes: readonly Problem[]) {
    const ring: number[] = [];
    for (const o of objects) {
      const away = o.away ?? Math.min(ground.barrier(o.s, o.side), halfAt(track, o.s) + 9);
      const p = ground.at(o.s, o.side * away);
      const own = notes.filter((n) => n.id === o.id);
      const sprite = label([o.id, own[0]?.text ?? metres(track, o.s, o.side)], own.length > 0);
      sprite.position.set(p.x, p.y + 7, p.z);
      this.group.add(sprite);
      const radius = CLEAR[o.kind];
      if (!radius) continue;
      const c = ground.at(o.s, o.side * (halfAt(track, o.s) + 5), 0.15);
      for (let k = 0; k < 24; k++)
        for (const a of [k, k + 1].map((v) => (v * Math.PI) / 12))
          ring.push(c.x + Math.cos(a) * radius, c.y, c.z + Math.sin(a) * radius);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#ffd400', depthTest: false }));
    lines.frustumCulled = false;
    lines.layers.set(OVER_BLUR);
    this.group.add(lines);
  }

  dispose(): void {
    for (const o of this.group.children) {
      if (o instanceof THREE.Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      } else if (o instanceof THREE.LineSegments) {
        (o.geometry as THREE.BufferGeometry).dispose();
        (o.material as THREE.Material).dispose();
      }
    }
  }
}
