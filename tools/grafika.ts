/**
 * Baner README, robiony z prawdziwej gry.
 *   PUBLICZNA=1 npm run build:plik && npm run grafika
 * Zmienna PUBLICZNA=1 jest ważna: na publicznych obrazach nie może być nazw z folderu `prywatne`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Browser } from './dev/browser.ts';
import { GAME_HTML, ROOT } from './dev/env.ts';
import { GameWindow } from './dev/picture.ts';
import { check, privateRules } from './skan.mjs';
import { DEFAULT_SETUP } from '../src/sim/setup.ts';

/** Wnętrze gry, tak jak w tools/dev/picture.ts. */
declare const window: { pitwall: any }; // eslint-disable-line

type Place = readonly [ahead: number, up: number, side: number];
interface Shot {
  readonly track: string;
  /** Miejsce prowadzącego auta: metry od linii startu. */
  readonly distance: number;
  /** Auta: metry względem prowadzącego i położenie w poprzek toru. */
  readonly cars: Readonly<Record<string, readonly [ahead: number, side: number]>>;
  readonly eye: Place;
  readonly look: Place;
  readonly fov: number;
  /** Smugi na otoczeniu, 0 to ostry obraz. */
  readonly streak: number;
  readonly speed: number;
}
const BANNER: Shot = {
  ...{ track: 'monza', distance: 5640, fov: 31, streak: 0.9, speed: 88 },
  ...{ eye: [10.2, 1.7, -5.6], look: [-2.6, 1.75, 0.6] },
  cars: { prz: [0, -2.2], lem: [-3.4, 1.7], fer: [-8.6, -1.4], var: [-900, 0] },
};

async function photo(shot: Shot, width: number, height: number): Promise<Buffer> {
  const game = await GameWindow.open({ width, height });
  try {
    await game.start({ ...DEFAULT_SETUP, track: shot.track }, 7);
    await game.advance({ step: 1800 });
    await game.browser.run((s: Shot) => {
      const g = window.pitwall;
      const { view } = g;
      const { race } = g.session;
      for (const [id, [ahead, side]] of Object.entries(s.cars))
        Object.assign(race.car(id), { distance: s.distance + ahead, lateral: side, speed: s.speed, acceleration: 0 });
      g.remember();
      g.follow = Object.keys(s.cars)[0];
      g.hud = false;
      view.streak = s.streak;
      view.free = { x: 0, y: 0, w: innerWidth, h: innerHeight };
      view.filmed = () => ({ eye: s.eye, look: s.look, on: 'car', fov: s.fov });
      // zachód słońca zamiast jednolitego nieba
      const sky = document.createElement('canvas');
      [sky.width, sky.height] = [16, 1024];
      const x = sky.getContext('2d')!;
      const colors = x.createLinearGradient(0, 0, 0, 1024);
      colors.addColorStop(0, '#142a5c');
      colors.addColorStop(0.24, '#4a73a8');
      colors.addColorStop(0.38, '#e8ae86');
      colors.addColorStop(0.47, '#ffd9ae');
      x.fillStyle = colors;
      x.fillRect(0, 0, 16, 1024);
      // biblioteka 3D jest zamknięta w pliku gry, więc nową teksturę robimy tak jak jedną z istniejących
      let like: any = null; // eslint-disable-line
      view.scene.traverse((o: any) => {
        // eslint-disable-line
        if (o.material?.map?.image instanceof HTMLCanvasElement) like ??= o.material.map;
        if (o.isDirectionalLight) o.color.set('#ffc489');
      });
      view.scene.background = Object.assign(new like.constructor(sky), { colorSpace: 'srgb' });
      view.scene.fog?.color.set('#f3c9a0');
      const style = document.createElement('style');
      style.textContent = '#root *:not(canvas):not(:has(canvas)){visibility:hidden!important}';
      document.head.append(style);
      for (let i = 0; i < 3; i++) g.update(0);
    }, shot);
    await new Promise((r) => setTimeout(r, 200));
    return await game.browser.shot();
  } finally {
    await game.close();
  }
}

/** Składa stronę i zapisuje ją jako obraz. */
async function page(html: string, folder: string, width: number, height: number, quality: number): Promise<Buffer> {
  const file = join(folder, 'strona.html');
  writeFileSync(file, html);
  const browser = await Browser.open({ width, height, visible: false, unlimited: false });
  try {
    await browser.goto(file);
    await browser.run(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => i.decode()));
    });
    const { data } = (await browser.send('Page.captureScreenshot', { format: 'jpeg', quality })) as { data: string };
    return Buffer.from(data, 'base64');
  } finally {
    await browser.close();
  }
}

if (check('index.html', readFileSync(GAME_HTML), privateRules(), true).length)
  throw new Error('To jest gra z prywatnymi nazwami. Zbuduj ją z PUBLICZNA=1.');
const folder = join(ROOT, 'raporty/grafika');
mkdirSync(folder, { recursive: true });
const [width, height] = [2400, 1080];
writeFileSync(join(folder, 'baner.png'), await photo(BANNER, width, height));
const fonts = pathToFileURL(join(ROOT, 'node_modules/@fontsource-variable/archivo/files/')).href;
const html = readFileSync(join(ROOT, 'tools/grafika/baner.html'), 'utf8')
  .replaceAll('{{obraz}}', 'baner.png')
  .replaceAll('{{kroje}}', fonts);
mkdirSync(join(ROOT, 'docs/grafika'), { recursive: true });
writeFileSync(join(ROOT, 'docs/grafika/baner.jpg'), await page(html, folder, width, height, 86));
