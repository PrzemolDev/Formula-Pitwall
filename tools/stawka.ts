/** Duża stawka do prób bez grafiki. */
import { TEMPOS } from '../src/sim/params.ts';
import type { GridEntry } from '../src/sim/types.ts';

export const grid22 = (cars = 22): GridEntry[] =>
  Array.from({ length: cars }, (_, i) => ({
    driverId: `auto-${String(i + 1).padStart(2, '0')}`,
    slot: i,
    pace: 1.004 - i * 0.0004,
    tempo: 'normal',
    rival: {
      defends: i % 3 === 0,
      tempos: [
        { from: 3000 + i * 400, tempo: TEMPOS[i % 3]! },
        { from: 9000 + i * 300, tempo: TEMPOS[(i + 1) % 3]! },
      ],
    },
  }));
