import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { checkup, CHECK_SCENES, fits, rowOf, type CheckState } from '../src/app/checkup.ts';
import {
  changed,
  density,
  DROPS,
  graphicsOf,
  PRESETS,
  readOwn,
  rebuilds,
  SHADOW_SIZE,
  SPRAY,
  type Preset,
} from '../src/render/graphics.ts';
import { inSight } from '../src/render/trackside/screens.ts';

describe('profile grafiki', () => {
  it('Wysoka rysuje dokładnie to, co przed profilami', () => {
    const { shadows, world, crowd, shine, weather, models, blur } = PRESETS.high;
    expect([SHADOW_SIZE[shadows], DROPS[weather], SPRAY[weather]]).toEqual([2048, 7000, 2600]);
    expect([world, crowd, shine, models, blur]).toEqual([2, 2, 1, 1, 1]);
    expect([density(PRESETS.high, 1, 1), density(PRESETS.high, 1.5, 1), density(PRESETS.high, 3, 1)]).toEqual([
      1, 1.5, 2,
    ]);
  });

  it('każdy następny profil jest co najmniej tak dokładny jak poprzedni', () => {
    const order: Preset[] = ['low', 'medium', 'high', 'ultra'];
    for (let i = 1; i < order.length; i++) {
      const [a, b] = [PRESETS[order[i - 1]!], PRESETS[order[i]!]];
      for (const key of Object.keys(a) as Array<keyof typeof a>) expect(b[key]).toBeGreaterThanOrEqual(a[key]);
      expect(b).not.toEqual(a);
    }
  });

  it('deszcz i mgła wodna zostają w każdym profilu', () => {
    for (const p of Object.values(PRESETS)) expect(Math.min(DROPS[p.weather], SPRAY[p.weather])).toBeGreaterThan(500);
  });

  it('faktury i połysk ma każdy profil poza Niskim, a Ultra ma więcej wody niż Wysoka', () => {
    expect([PRESETS.low, PRESETS.medium, PRESETS.high, PRESETS.ultra].map((p) => p.surface)).toEqual([0, 1, 1, 1]);
    expect(SPRAY[PRESETS.ultra.weather]).toBeGreaterThan(SPRAY[PRESETS.high.weather]);
    // własny profil zapisany przed tą opcją nie traci pozostałych wyborów
    const { surface: _, ...old } = PRESETS.medium;
    expect(readOwn(old)).toEqual(PRESETS.medium);
  });

  it('jedna zmiana tworzy własny profil, a gotowe zostają takie same', () => {
    const before = structuredClone(PRESETS);
    const own = changed(PRESETS.medium, { crowd: 2 });
    expect(own).toEqual({ ...PRESETS.medium, crowd: 2 });
    expect(graphicsOf('own', own)).toBe(own);
    // 100% znaczy zawsze pełną ostrość ekranu, także gdy profil zaczął się od Niskiego
    expect(density(changed(PRESETS.low, { scale: 100 }), 2, 1)).toBe(2);
    expect(PRESETS).toEqual(before);
  });

  it('zepsuty zapis własnego profilu wraca do bezpiecznych wartości, a dobre pola zostają', () => {
    expect(readOwn(null)).toEqual(PRESETS.high);
    expect(readOwn('x')).toEqual(PRESETS.high);
    expect(readOwn({ shadows: 9, world: 0, crowd: '2', scale: 1e9, cap: -1, shine: 0.5 })).toEqual({
      ...PRESETS.high,
      world: 0,
    });
    const own = changed(PRESETS.low, { scale: 70, shadows: 3 });
    expect(readOwn(JSON.parse(JSON.stringify(own)))).toEqual(own);
  });

  it('tor buduje się od nowa tylko po zmianie cieni albo otoczenia', () => {
    const { high } = PRESETS;
    expect(rebuilds(high, { ...high, crowd: 0, shine: 0, weather: 0, surface: 0, models: 0, blur: 0, scale: 60 })).toBe(
      false,
    );
    expect(rebuilds(high, { ...high, shadows: 1 })).toBe(true);
    expect(rebuilds(high, { ...high, world: 1 })).toBe(true);
  });
});

/** Komputer, na którym klatka danego profilu trwa tyle ms. */
async function run(cost: Readonly<Record<Preset, number>>, stopAt = Infinity) {
  const asked: string[] = [];
  const told: CheckState[] = [];
  const end = await checkup(
    async (scene, preset) => {
      asked.push(`${preset} ${CHECK_SCENES.indexOf(scene)}`);
      return asked.length > stopAt ? null : Array.from({ length: 60 }, () => cost[preset]);
    },
    (state) => told.push(state),
  );
  return { end, asked, told };
}

describe('test komputera', () => {
  it('szuka profilu od Wysokiego i mierzy tylko to, co potrzebne', async () => {
    const strong = await run({ low: 2, medium: 3, high: 5, ultra: 9 });
    expect(strong.end?.advice).toBe('ultra');
    expect(strong.asked).toEqual(['high 0', 'high 1', 'ultra 0', 'ultra 1']);
    expect((await run({ low: 2, medium: 5, high: 10, ultra: 14 })).end?.advice).toBe('high');
    const weak = await run({ low: 8, medium: 13, high: 20, ultra: 40 });
    expect(weak.end?.advice).toBe('medium');
    // za ciężki profil odpada po pierwszej scenie
    expect(weak.asked).toEqual(['high 0', 'medium 0', 'medium 1']);
    expect((await run({ low: 30, medium: 60, high: 90, ultra: 200 })).end?.advice).toBe('low');
  });

  it('pokazuje użyte sceny i zmierzone czasy, a przerwany niczego nie proponuje', async () => {
    const { end, told } = await run({ low: 2, medium: 3, high: 5, ultra: 20 });
    expect(told.map((t) => t.now)).toEqual([CHECK_SCENES[0]!.name, CHECK_SCENES[1]!.name, CHECK_SCENES[0]!.name]);
    expect(end?.rows.map((r) => [r.preset, r.median, r.frames])).toEqual([
      ['high', 5, 60],
      ['high', 5, 60],
      ['ultra', 20, 60],
    ]);
    expect((await run({ low: 2, medium: 3, high: 5, ultra: 9 }, 2)).end).toBeNull();
  });

  it('o wyniku decydują najwolniejsze klatki, a nie średnia', () => {
    const uneven = [...Array.from({ length: 90 }, () => 6), ...Array.from({ length: 10 }, () => 30)];
    const row = rowOf('scena', 'high', uneven);
    expect([row.median, row.p95]).toEqual([6, 30]);
    expect(fits('high', [row])).toBe(false);
    expect(fits('low', [row])).toBe(true);
  });
});

it('telebim maluje nowy obraz tylko wtedy, gdy widać go w kadrze', () => {
  const eye = new THREE.PerspectiveCamera(40, 16 / 9, 0.3, 5000);
  eye.position.set(0, 20, 0);
  eye.lookAt(100, 20, 0);
  eye.updateMatrixWorld();
  const at = (x: number, z = 0): THREE.Sphere[] => [new THREE.Sphere(new THREE.Vector3(x, 20, z), 8)];
  expect(inSight(at(100), eye)).toBe(true);
  // brzeg ekranu wchodzi w kadr wcześniej niż jego środek
  expect(inSight(at(100, 68), eye)).toBe(true);
  expect(inSight(at(100, 200), eye)).toBe(false);
  expect(inSight(at(-100), eye)).toBe(false);
  expect(inSight(at(2000), eye)).toBe(false);
  expect(inSight([...at(-100), ...at(50)], eye)).toBe(true);
});
