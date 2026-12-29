/** Pogoda pomiarów: ULEWA=1 przed poleceniem liczy te same wyścigi w czasie ulewy, na oponach W. */
import type { RaceConfig } from '../src/sim/types.ts';

export const rain = process.env.ULEWA === '1';
export const weather: Pick<RaceConfig, 'weather'> = rain ? { weather: 'rain' } : {};
