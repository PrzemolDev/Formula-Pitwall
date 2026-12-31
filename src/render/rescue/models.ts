/** Bryły służb: wóz z dźwigiem i platformą, plandeka, parawan i porządkowi. Wszystkie powstają raz, razem z torem. */
import type * as THREE from 'three';
import { Frame, Solids } from '../trackside/kit.ts';
import { BED } from './scene.ts';

const YELLOW = '#f2b21c';
const DARK = '#26292e';
const TYRE = '#1b1c20';
const STEEL = '#8b9098';
const ORANGE = '#f0691c';
const WHITE = '#f1efe8';
const REFLEX = '#e9ecdf';
/** Układ modelu: f to przód (+x), u to góra (+y), r to prawo (+z). */
const AT = Frame.facing({ x: 0, y: 0, z: 0 }, 0);

const built = (draw: (s: Solids) => void): THREE.BufferGeometry => {
  const s = new Solids();
  draw(s);
  return s.build();
};

/** Podwozie, kabina, platforma i podstawa dźwigu. */
export const truckShape = (): THREE.BufferGeometry =>
  built((s) => {
    s.box(AT, [-1, 1], [0.5, 0.86], [BED.from, 2.7], DARK);
    // platforma z białym rantem i pasami ostrzegawczymi z tyłu
    s.box(AT, [-1.22, 1.22], [0.84, BED.top - 0.02], [BED.from, BED.to], '#5a6068', '#767d86');
    for (const r of [-1.25, 1.17]) s.box(AT, [r, r + 0.08], [0.84, 1.06], [BED.from, BED.to], WHITE);
    for (let k = 0; k < 6; k++)
      s.box(AT, [-1.2 + k * 0.4, -0.8 + k * 0.4], [0.5, 0.84], [BED.from - 0.05, BED.from], k % 2 ? DARK : YELLOW);
    // kabina
    s.box(AT, [-1.15, 1.15], [0.55, 1.5], [0.75, 2.85], YELLOW, '#f7c43a');
    s.box(AT, [-1.05, 1.05], [1.5, 2.25], [0.85, 2.45], '#1d2a35');
    s.box(AT, [-1.1, 1.1], [2.25, 2.42], [0.8, 2.5], YELLOW, '#f7c43a');
    s.box(AT, [-1, 1], [0.62, 0.85], [2.85, 2.93], WHITE);
    // podstawa dźwigu i podpory
    s.box(AT, [-0.55, 0.55], [0.86, 1.5], [-0.45, 0.45], '#3a3e45');
    for (const r of [-1.2, 1.2]) s.rod(AT.at(r, 0.02, 0), AT.at(r, 0.9, 0), 0.09, STEEL, 6);
    for (const r of [-1.02, 1.02])
      for (const f of [-5.6, -4.5, 1.8]) s.rod(AT.at(r - 0.17, 0.5, f), AT.at(r + 0.17, 0.5, f), 0.5, TYRE, 12);
  });

/** Słup o wysokości 1 i ramię o długości 1: rozciąga je skala. */
export const mastShape = (): THREE.BufferGeometry => built((s) => s.box(AT, [-0.2, 0.2], [0, 1], [-0.2, 0.2], YELLOW));
export const armShape = (): THREE.BufferGeometry =>
  built((s) => {
    s.box(AT, [-0.17, 0.17], [-0.16, 0.18], [-0.08, 0.62], YELLOW, '#f7c43a');
    s.box(AT, [-0.11, 0.11], [-0.1, 0.12], [0.62, 1], '#c98f12', '#e0a51a');
  });
/** Lina o długości 1, w dół od końca ramienia. */
export const cableShape = (): THREE.BufferGeometry =>
  built((s) => s.rod(AT.at(0, 0, 0), AT.at(0, -1, 0), 0.035, '#23262b', 4));
/** Belka z czterema pasami, na których wisi bolid. */
export const hookShape = (): THREE.BufferGeometry =>
  built((s) => {
    s.box(AT, [-0.09, 0.09], [-0.12, 0.12], [-1.1, 1.1], ORANGE);
    for (const f of [-1, 1])
      for (const r of [-0.42, 0.42]) s.rod(AT.at(0, -0.05, f), AT.at(r, -0.62, f * 1.25), 0.028, REFLEX, 4);
  });
/** Plandeka na platformie. Zwinięta przy kabinie ma długość 0, a rozwinięta zasłania cały bolid. */
export const COVER = BED.to - BED.from;
export const coverShape = (): THREE.BufferGeometry =>
  built((s) => {
    s.box(AT, [-1.24, 1.24], [BED.top, BED.top + 1.3], [-1, 0], '#d9dcdf', '#eceef0');
    for (let k = 0; k < 5; k++)
      s.box(AT, [-1.27, 1.27], [BED.top, BED.top + 1.34], [-0.04 - k * 0.235, -0.01 - k * 0.235], ORANGE);
  });

/** Parawan wokół bolidu: cztery ściany o wysokości 1 i dach o szerokości 1, rozwijany od strony bandy. */
export const SCREEN = { long: 6.6, wide: 3, tall: 1.55 } as const;
export const wallsShape = (): THREE.BufferGeometry =>
  built((s) => {
    const [l, w] = [SCREEN.long / 2, SCREEN.wide / 2];
    const n = 6;
    for (let k = 0; k < n; k++) {
      const [a, b] = [-l + (k * 2 * l) / n, -l + ((k + 1) * 2 * l) / n];
      for (const r of [-w, w]) s.box(AT, [r - 0.03, r + 0.03], [0, 1], [a, b], k % 2 ? WHITE : ORANGE);
    }
    for (const f of [-l, l])
      for (let k = 0; k < 3; k++) s.box(AT, [-w + k, -w + k + 1], [0, 1], [f - 0.03, f + 0.03], k % 2 ? WHITE : ORANGE);
  });
export const roofShape = (): THREE.BufferGeometry =>
  built((s) => {
    const l = SCREEN.long / 2 + 0.05;
    const n = 6;
    for (let k = 0; k < n; k++) {
      const [a, b] = [-l + (k * 2 * l) / n, -l + ((k + 1) * 2 * l) / n];
      s.box(AT, [-1, 0], [-0.03, 0.03], [a, b], k % 2 ? WHITE : ORANGE);
    }
  });

/** Porządkowy w częściach, żeby mógł iść: tułów z głową, noga od biodra i ręka od barku, wszystkie skierowane w dół. */
export const HIP = 0.88;
export const SHOULDER = 1.4;
export const torsoShape = (): THREE.BufferGeometry =>
  built((s) => {
    s.box(AT, [-0.23, 0.23], [-0.06, 0.6], [-0.14, 0.14], ORANGE);
    s.box(AT, [-0.24, 0.24], [0.14, 0.23], [-0.15, 0.15], REFLEX);
    s.box(AT, [-0.24, 0.24], [0.36, 0.44], [-0.15, 0.15], REFLEX);
    s.rod(AT.at(0, 0.6, 0), AT.at(0, 0.7, 0), 0.07, '#d9a784', 6);
    s.rod(AT.at(0, 0.68, 0), AT.at(0, 0.94, 0), 0.14, WHITE, 8);
  });
export const legShape = (): THREE.BufferGeometry =>
  built((s) => {
    s.rod(AT.at(0, 0, 0), AT.at(0, -HIP + 0.06, 0), 0.095, ORANGE, 6);
    s.box(AT, [-0.08, 0.08], [-HIP, -HIP + 0.1], [-0.09, 0.19], TYRE);
  });
export const armOfMan = (): THREE.BufferGeometry =>
  built((s) => {
    s.rod(AT.at(0, 0, 0), AT.at(0, -0.5, 0), 0.065, ORANGE, 6);
    s.rod(AT.at(0, -0.5, 0), AT.at(0, -0.62, 0), 0.055, TYRE, 6);
  });
/** Odłamek poszycia. */
export const shardShape = (): THREE.BufferGeometry =>
  built((s) => s.box(AT, [-0.5, 0.5], [0, 0.12], [-0.5, 0.5], '#ffffff'));
