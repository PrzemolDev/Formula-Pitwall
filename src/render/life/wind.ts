/**
 * Wiatr: jeden kierunek i łagodne porywy dla flag, koron drzew i trawy. Czas bierze z symulacji, więc pauza zatrzymuje
 * wszystko naraz. To wyłącznie obraz: auta, mgła i opady nic o nim nie wiedzą.
 */
import * as THREE from 'three';

/** Kierunek na mapie (rad) i siła: spokojny dzień oraz ulewa. */
const HEADING = 0.7;
const FORCE = { dry: 0.62, rain: 1 };

/** xy: kierunek, z: siła (0 bez ruchu), w: czas (s). Ten sam obiekt dostaje każdy shader. */
export const WIND = { uWind: { value: new THREE.Vector4(Math.cos(HEADING), Math.sin(HEADING), 0, 0) } };

export function setWind(time: number, rain: boolean, level: number, calm: boolean): void {
  const force = (rain ? FORCE.rain : FORCE.dry) * level;
  // przy ograniczonym ruchu zostaje lekkie wygięcie i bardzo powolne kołysanie
  WIND.uWind.value.z = calm ? force * 0.35 : force;
  WIND.uWind.value.w = (calm ? time * 0.3 : time) % 3600;
}

/** gust: siła porywu w tym miejscu, idzie z wiatrem przez cały tor. flutter: fala na płótnie, 0 przy drzewcu. */
export const WIND_GLSL = `
  uniform vec4 uWind;
  float gust(vec2 at){ float d=dot(at,uWind.xy); return uWind.z*(.72+.2*sin(d*.031-uWind.w*.62)+.14*sin(d*.083-uWind.w*1.27+at.x*.02)); }
  float flutter(vec2 at,float edge,float phase){ return gust(at)*(sin(edge*5.2-uWind.w*7.5+phase)+.35*sin(edge*9.1-uWind.w*11.3+phase*2.)); }`;
