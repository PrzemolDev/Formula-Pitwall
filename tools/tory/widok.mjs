/**
 * Zdjęcia dowolnego miejsca toru w prawdziwej grze, żeby autor obejrzał swój tor z bliska.
 *
 *   npm run build:plik && npm run tor -- widok <tor> <folder> "<nazwa>:<s>,<w bok>,<odległość>,<pochylenie>,<obrót>" …
 *
 * s to metry od linii startu, w bok dodatnio w prawo, pochylenie 0 patrzy pionowo w dół, a obrót 0 patrzy
 * w kierunku jazdy. Na końcu można dopisać porę: ,night albo ,rain albo ,nightrain.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const [track, folder, ...views] = process.argv.slice(2);
const file = process.env.GRA ?? 'dist-plik/index.html';
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('BŁĄD', e.message));
await page.goto(`file://${resolve(file)}`);
await page.waitForSelector('#start', { timeout: 40000 });
await page.addStyleTag({ content: 'body *{visibility:hidden!important}canvas{visibility:visible!important}' });
let before = '';
for (const view of views) {
  const [name, rest] = view.split(':');
  const [s, lateral, dist, tilt, turn, mood = 'day'] = rest.split(',');
  if (mood !== before) {
    await page.evaluate(({ track, mood }) => window.pitwall.start({ track, timeOfDay: mood.includes('night') ? 'night' : 'day', weather: mood.includes('rain') ? 'rain' : 'dry' }), { track, mood }); // prettier-ignore
    await page.waitForFunction(
      (t) => !window.pitwall.building && window.pitwall.view?.track.id === t && !!window.pitwall.view.path.BD,
      track,
      { polling: 100, timeout: 60000 },
    );
    before = mood;
  }
  await page.evaluate(([s, lateral, dist, tilt, turn]) => {
    const { view } = window.pitwall;
    window.pitwall.hud = false;
    const { rig, path } = view;
    const p = path.at(s, lateral);
    const y = path.GY ? path.GY(p.x, p.z) : p.y;
    delete rig.update;
    rig.update = () =>
      Object.assign(rig.state, {
        ...{ x: p.x, y, z: p.z, dist, tilt: (tilt * Math.PI) / 180 },
        head: Math.atan2(p.tz, p.tx) + (turn * Math.PI) / 180,
      });
  }, [s, lateral, dist, tilt, turn].map(Number));
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${folder}/${name}.png` });
}
await browser.close();
