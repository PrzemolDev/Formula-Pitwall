/**
 * Zapisuje ściany budynków, które stoją najwyżej 60 m od osi toru ulicznego. Znaki i kontrola potrzebują ich od razu,
 * a pełne otoczenie toru wczytuje się dopiero przy jego wyborze.
 *
 *   npm run tor -- sciany
 */
import { writeFileSync } from 'node:fs';
import { MONACO } from '../../src/render/scene/city/monaco.data.js';
import { ringOf } from '../../src/render/scene/city/path.js';
import { SPIELBERG } from '../../src/render/scene/city/spielberg.data.js';
import { getTrack } from '../../src/sim/track.ts';

const NEAR = 60;
/* niższe murki nie sięgają znaku na bandzie, a to, co zaczyna się wyżej, wisi nad nim */
const LOWEST = 1.3,
  ABOVE = 3.5;

function wallsNear(id, houses) {
  const { n, x, z } = getTrack(id);
  const near = ([ax, az], [bx, bz]) => {
    const long = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
    for (let i = 0; i < n; i++) {
      const t = Math.min(1, Math.max(0, ((x[i] - ax) * (bx - ax) + (z[i] - az) * (bz - az)) / long));
      if ((ax + (bx - ax) * t - x[i]) ** 2 + (az + (bz - az) * t - z[i]) ** 2 < NEAR * NEAR) return true;
    }
    return false;
  };
  return (
    houses
      .filter(([height, from]) => height >= LOWEST && from <= ABOVE)
      .map(([, , , ring]) => ringOf(ring))
      .filter((r) => r.length > 2 && r.some((p, k) => near(p, r[(k + 1) % r.length])))
      // w decymetrach, tak jak w danych toru, więc bez zaokrągleń
      .map((r) => r.flat().map((v) => Math.round(v * 10)))
  );
}

const walls = { monaco: wallsNear('monaco', MONACO.b), spielberg: wallsNear('spielberg', SPIELBERG.b) };
const text = `/* Obrysy budynków najwyżej ${NEAR} m od torów ulicznych, w decymetrach. Plik robi \`npm run tor -- sciany\`, nie zmieniaj go ręcznie.
   Budynki: © OpenStreetMap contributors, Overture Maps Foundation, ODbL. */
export const WALLS = ${JSON.stringify(walls)};
`;
writeFileSync(new URL('../../src/render/scene/city/houses.data.js', import.meta.url), text);
console.log(`houses.data.js: ${(text.length / 1000).toFixed(0)} kB`);
