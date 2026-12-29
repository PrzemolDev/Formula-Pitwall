/**
 * Krótkie filmy z gry razem z dźwiękiem. Zbudowana gra jedzie klatka po klatce w Chromium, a zapisane przy tym sceny
 * dźwiękowe trafiają do tego samego miksera, tylko do pliku. Wymaga Playwright i dist-plik (patrz test-przegladarki).
 * DZWIEK=1 pomija obraz. node tools/probki/film.mjs [katalog] [postoj|czekanie|trybuny]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const [out = 'filmy', only = ''] = process.argv.slice(2);
/** Co który krok symulacji zapisuje obraz: 3 to 20 klatek na sekundę. */
const EVERY = 3;
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** Warunki piszą się krótko: r wyścig, c auto gracza, n krok nagrania. */
const FILMS = {
  postoj: {
    trial: 'czysty',
    change: '',
    film: true,
    parts: [['r.time > 141.5', 'c.pits.length && r.time > 197']],
    box: 60,
  },
  czekanie: {
    ...{ trial: 'ruch', film: true, box: 0, fresh: true },
    // kłopot z prawym tylnym kołem i rywal, który potem przejeżdża aleją
    change:
      'c.trial = { retry: { prz: 3 } }; const g = c.grid; g[2] = { ...g[2], slot: 80 }; g[3] = { ...g[3], slot: 98 };',
    parts: [['c.pit && c.pit.u > 0', 'c.pits.length && r.time > 201.5']],
  },
  trybuny: {
    ...{ trial: 'ruch', film: false, box: 0, fresh: true },
    change: '',
    // walka przed trybunami na początku drugiego okrążenia, potem ta sama prosta przejechana aleją
    parts: [
      ['c.distance > r.track.length - 420', 'c.distance > r.track.length + 900'],
      ['c.pit && c.pit.u > 0', 'c.pit && c.pit.phase === "out" && c.pit.u > r.pits.lane.limitTo + 60'],
    ],
  },
};

for (const [name, film] of Object.entries(FILMS)) {
  if (only && only !== name) continue;
  const dir = join(out, name);
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ args: GL });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('błąd', e.message));
  await page.addInitScript((film) => {
    localStorage.setItem('pitwall-jakosc', 'low');
    localStorage.setItem('pitwall-film-z-boksu', film ? '1' : '0');
    window.requestAnimationFrame = () => 1;
  }, film.film);
  await page.goto(new URL('../../dist-plik/index.html', import.meta.url).href);
  await page.waitForFunction(() => document.querySelector('#start'), null, { polling: 200, timeout: 40000 });
  // pierwsze kliknięcie włącza dźwięk i chowa podpowiedź o nim, a malowania bolidów wczytują się chwilę po starcie
  await page.mouse.click(5, 5);
  await page.waitForFunction(() => window.pitwall.sound.ctx?.state === 'running', null, { polling: 100 });
  await page.waitForTimeout(4000);
  await page.evaluate(
    ([film]) => {
      const p = window.pitwall;
      p.startTrial(film.trial);
      if (film.fresh) {
        // próba zaczyna się tuż przed zjazdem, a ten wyścig rusza od początku, w razie potrzeby z innym układem
        const { race } = p.session;
        const config = structuredClone(race.config);
        new Function('c', film.change)(config);
        p.session.race = new race.constructor(config);
        p.eventsRead = 0;
      }
      p.pitFilm = film.film;
      const log = (window.nagranie = { frames: [], parts: [] });
      const ready = (text) => new Function('r', 'c', `return ${text}`);
      const { sound, view } = p;
      let extra = [];
      sound.frame = (scene) => log.frames.push({ scene, extra: extra.splice(0) });
      for (const what of ['cue', 'say', 'hush', 'hit']) sound[what] = (...a) => void extra.push([what, ...a]);
      const draw = view.renderer.render;
      const step = (picture) => {
        // malowanie bolidu też jest rysowaniem, tylko do tekstury, więc nie wolno go pominąć
        const paint = (...a) => view.renderer.getRenderTarget() && draw.apply(view.renderer, a);
        view.renderer.render = picture ? draw : paint;
        p.update(1 / 60);
      };
      let part = -1;
      let n = 0;
      let ordered = false;
      window.nastepna = (every, picture) => {
        const { race } = p.session;
        const mine = race.car('prz');
        for (let i = 0; i < every;) {
          const recording = part >= 0 && !log.parts[part].to;
          if (!recording) {
            const next = film.parts[part + 1];
            if (!next) return false;
            // przewijanie bez obrazu
            p.view = null;
            while (!ready(next[0])(race, mine)) {
              p.update(1 / 60);
              if (!film.box && !ordered && race.time > 142) {
                ordered = true;
                p.box('M');
              }
            }
            p.view = view;
            p.snapCamera = true;
            extra = [];
            part++;
            log.parts.push({ from: log.frames.length });
          }
          step(++i === every && picture);
          if (film.box && ++n === film.box) p.box('M');
          if (ready(film.parts[part][1])(race, mine)) {
            log.parts[part].to = log.frames.length;
          }
        }
        p.publish();
        return true;
      };
    },
    [film],
  );
  const started = Date.now();
  let shots = 0;
  while (await page.evaluate((n) => window.nastepna(n, n < 9), process.env.DZWIEK ? 600 : EVERY)) {
    if (process.env.DZWIEK) continue;
    await page.screenshot({ path: join(dir, `${String(shots++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 88 });
    if (process.env.MOST && shots >= Number(process.env.MOST)) break;
  }
  writeFileSync(join(dir, 'dzwiek.json'), JSON.stringify(await page.evaluate(() => window.nagranie)));
  console.log(`${name}: ${shots} klatek, ${((Date.now() - started) / 1000).toFixed(0)} s`);
  await browser.close();
}
