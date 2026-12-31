/**
 * Testy gry w prawdziwej przeglądarce (Chromium przez Playwright), na zbudowanym pliku dist-plik/index.html.
 *
 * Playwright nie jest potrzebny do gry, dlatego nie ma go w package.json. Uruchomienie:
 *   npm install --no-save playwright && npx playwright install chromium
 *   npm run build:plik && node tools/test-przegladarki.mjs [ui|hud|menu|sezon|powroty|sterowanie|walka|skutki|podpisy|restarty|wyscig|zegar|dzwiek|radio|wyglad|model|monako|minimapa|boksy|opona|postoj|wypadek|wraki|baner|baner-wypadek|boost|kary|szkody|pogoda|zmienna|trening|weekend|kierowca|zgloszenie|transmisja|brak-grafiki]
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { layoutFaults } from './uklad-hud.mjs';

const load = () => {
  for (const base of [import.meta.url, '/opt/node22/lib/node_modules/'])
    try {
      return createRequire(base)('playwright');
    } catch {
      // próbujemy następnego miejsca
    }
  throw new Error('Brak pakietu playwright, instrukcja jest na początku pliku.');
};
const { chromium } = load();
/** GRA: ścieżka do innego pliku gry, na przykład z rozpakowanej paczki dla graczy. */
const FILE = process.env.GRA ? pathToFileURL(process.env.GRA) : new URL('../dist-plik/index.html', import.meta.url);
/**
 * Grę podaje mały serwer na tym komputerze, tak jak START.cmd u gracza. Otwarta prosto z dysku (file://) czasem
 * dostaje po odświeżeniu puste localStorage: robi to Chromium, a nie gra, i próba sezonu przerywała się wtedy losowo.
 */
const server = createServer((request, response) => {
  if (new URL(request.url, 'http://gra').pathname !== '/') return void response.writeHead(404).end();
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(readFileSync(FILE));
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const PAGE = `http://127.0.0.1:${server.address().port}/`;
/** Wszystkie kwestie radia, żeby mierzyć panele z najdłuższymi zdaniami. */
const LINES = JSON.parse(readFileSync(new URL('../src/audio/glosy/kwestie.json', import.meta.url), 'utf8'));
const SHOTS = process.env.SHOTS;
/** Tyle aut ma nowa gra, dopóki gracz nie zmieni liczby w ustawieniach (DEFAULT_SETUP.cars). */
const CARS = 10;
/** Nazwa bolidu #24 taka, z jaką zbudowano grę: z prywatnych ustawień albo z repozytorium. */
const OWN = new URL('../prywatne/ustawienia.json', import.meta.url);
const RIVAL =
  (process.env.PUBLICZNA !== '1' && existsSync(OWN) && JSON.parse(readFileSync(OWN, 'utf8')).kierowcy?.lem?.name) ||
  'Lemar';
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'BŁĄD'} ${name}${detail ? ` | ${detail}` : ''}`);
};

/** manual: klatki rysujemy ręcznie, żeby test na wolnym komputerze nie czekał na wyścig w czasie rzeczywistym. */
async function open({
  width,
  height,
  manual = true,
  args = GL,
  quality = 'low',
  folder = null,
  touch = false,
  disk = false,
}) {
  const window_ = { viewport: { width, height }, hasTouch: touch, isMobile: touch };
  // folder: profil przeglądarki na dysku, żeby zapisy przetrwały zamknięcie gry; disk: gra otwarta prosto z pliku
  const browser = folder
    ? await chromium.launchPersistentContext(folder, { args, ...window_ })
    : await chromium.launch({ args });
  const page = folder ? (browser.pages()[0] ?? (await browser.newPage())) : await browser.newPage(window_);
  // bez karty graficznej budowanie sceny po kliknięciu startu potrafi zająć stronie ponad 30 s
  page.setDefaultTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(
    ([manual, quality]) => {
      localStorage.setItem('pitwall-jakosc', quality);
      // prezentację i podium sprawdza próba transmisja, a pozostałe zaczynają od razu od wyścigu
      if (!localStorage.getItem('pitwall-ustawienia'))
        localStorage.setItem('pitwall-ustawienia', JSON.stringify({ show: false }));
      // każdy wyścig ma inne ziarno, a próby muszą dać się powtórzyć
      let number = 1;
      Math.random = () => (number = (number * 16807) % 2147483647) / 2147483647;
      window.rafCalls = 0;
      window.rafQueue = [];
      const real = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (fn) => {
        window.rafCalls++;
        if (manual) window.rafQueue.push(fn);
        return manual ? 1 : real(fn);
      };
    },
    [manual, quality],
  );
  await page.goto(disk ? FILE.href : PAGE);
  await page.waitForFunction(() => window.pitwall?.view || document.querySelector('#problem'), null, {
    polling: 100,
    timeout: 90000,
  });
  /** Dojeżdża autem gracza do podanej drogi (m) bez rysowania po drodze. */
  const driveTo = (metres) =>
    page.evaluate((m) => {
      const g = window.pitwall;
      const view = g.view;
      g.view = null;
      while (g.session.race.car('prz').distance < m) g.update(1 / 60);
      g.view = view;
      for (let i = 0; i < 3; i++) g.update(1 / 60);
      g.publish();
    }, metres);
  const frames = (n, dt = 0.1) =>
    page.evaluate(
      ([n, dt]) => {
        for (let i = 0; i < n; i++) window.pitwall.update(dt);
        window.pitwall.publish();
      },
      [n, dt],
    );
  /** Czeka, aż wszyscy skończą i otworzy się tabela wyników. Zwraca czas wyścigu, który minął (s). */
  const finishRace = (seconds = 180) =>
    page.evaluate((seconds) => {
      const g = window.pitwall;
      const view = g.view;
      const from = g.session.race.time;
      g.view = null;
      for (let i = 0; i < 60 * seconds && !(g.session.race.phase === 'finished' && g.results); i++) g.update(1 / 60);
      g.view = view;
      g.update(1 / 60);
      g.publish();
      return g.session.race.phase === 'finished' && g.results ? g.session.race.time - from : Infinity;
    }, seconds);
  const state = () => page.evaluate(() => JSON.parse(window.pitwall.diagnosticsText()));
  const shot = async (name) => SHOTS && (await page.screenshot({ path: `${SHOTS}/${name}.png` }));
  return { browser, page, errors, driveTo, finishRace, frames, state, shot };
}

/** Zakładka menu, tak jak otwiera ją gracz. */
const tab = async (page, name) => {
  await page.click(`.glowne nav a[href="#${name}"]`);
  await page.waitForFunction((name) => !!document.querySelector(`.X-${name}`), name, { polling: 20, timeout: 5000 });
};
/** Prawdziwe kliknięcia od menu do pól startowych: szybki wyścig, wybory na ekranie toru, start. */
async function race(page, ...choices) {
  await tab(page, 'gp');
  if (choices.some((c) => /layout|pick-/.test(c))) await page.click('.gpo summary');
  for (const css of choices) await page.click(css);
  await page.click('.choose');
  await page.click('.go');
  await page.waitForFunction(() => window.pitwall.screen === 'race' && !window.pitwall.building, null, {
    polling: 50,
    timeout: 90000,
  });
}
/** Próba z ekranu toru. */
async function trial(page, id) {
  await tab(page, 'gp');
  await page.click('.trials summary');
  await page.click(`#t-${id}`);
  await page.waitForFunction(() => !window.pitwall.building, null, { polling: 50, timeout: 90000 });
}

/** Rozgrywa trening albo kwalifikacje bez rysowania, aż pojawią się wyniki, wybrany stan auta gracza albo minie podany czas (s). */
const playing =
  (page) =>
  (seconds, until = 'results') =>
    page.evaluate(
      ([seconds, until]) => {
        const p = window.pitwall;
        const { view } = p;
        p.view = null;
        const mine = () =>
          p.session.race.session?.state.runners[p.session.race.cars.findIndex((c) => c.driverId === p.me)];
        const met = () =>
          until === 'results'
            ? !!p.results
            : until === 'break'
              ? p.session.race.session.state.phase === 'break'
              : until === 'next'
                ? p.session.race.session.state.phase === 'run'
                : mine().stage === until;
        let n = 0;
        for (; n < 60 * seconds && !met(); n++) p.update(1 / 60);
        p.view = view;
        p.update(1 / 60);
        p.publish();
        return met() ? n / 60 : Infinity;
      },
      [seconds, until],
    );

/** Próba uruchomiona bez klikania, gdy sprawdzane jest coś innego niż menu. */
async function direct(page, id) {
  await page.evaluate((id) => window.pitwall.startTrial(id), id);
  await built(page);
}
const built = (page) => page.waitForFunction(() => !window.pitwall.building, null, { polling: 50, timeout: 90000 });

/** Napis panelu z tej chwili. Brak panelu to też odpowiedź, więc na niego się nie czeka. */
const words = (page, css) => page.evaluate((css) => document.querySelector(css)?.innerText ?? '', css);

const settle = (page) =>
  page.evaluate(async () => {
    await new Promise((done) => setTimeout(done, 30));
    for (const a of document.getAnimations()) if (a.effect?.getTiming().iterations === 1) a.finish();
  });

/** Prostokąty paneli, ucięte napisy i położenie auta gracza. */
const inspect = async (page) => {
  // jednorazowe animacje wejścia przesuwają panele, a mierzy się ich miejsce docelowe
  await settle(page);
  const seen = await page.evaluate(() => {
    const box = (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, r: r.right, b: r.bottom, name: e.id || e.className, e };
    };
    const hit = (a, b, m = 0) => a.x < b.r - m && b.x < a.r - m && a.y < b.b - m && b.y < a.b - m;
    const panels = [
      'strip',
      'tower',
      'board',
      'cmds',
      'ses-table',
      'ses-run',
      'cams',
      'mini',
      'watching',
      'lights',
      'yellow',
      'notice',
      'case',
      'battle',
      'radio',
      'pit',
    ]
      .map((id) => document.getElementById(id))
      .filter(Boolean)
      .map(box);
    const overlaps = [];
    panels.forEach((a, i) =>
      panels
        .slice(i + 1)
        .forEach((b) => hit(a, b) && !a.e.contains(b.e) && !b.e.contains(a.e) && overlaps.push(`${a.name}/${b.name}`)),
    );
    const outside = panels
      .filter((p) => p.x < 0 || p.y < 0 || p.r > innerWidth + 0.5 || p.b > innerHeight + 0.5)
      .map((p) => p.name);
    const cut = [
      ...document.querySelectorAll(
        '#ses-table button, #ses-table button > *, #ses-run button, .ses-state, .ses-time, .tile, .tile *, .cmd, .cmd *, .cb *, #battle, #battle b, #yellow, #notice, #notice *, #case, #case *, #drs, #drs *, #tyres, #tyres *, .mode small, #tower button, #tower em, .speed, .mode b, .times div, #strip > *, #cams button, #pit b, #pit span, #pit strong, #pit p, #pit dd',
      ),
    ]
      .filter(
        (e) =>
          e.clientWidth > 0 &&
          // skośne tło kafelka wystaje poza jego prostokąt; same napisy mierzy layoutFaults
          !e.classList.contains('cb') &&
          !e.querySelector(':scope > .cb') &&
          getComputedStyle(e).display !== 'inline' &&
          e.scrollWidth > e.clientWidth + 1,
      )
      .map((e) => `${e.className || e.tagName}: ${e.textContent}`);
    const tags = [...document.querySelectorAll('.tag')].filter((e) => !e.hidden);
    const marks = tags.map((e) => ({
      ...box(document.querySelector('#tags').classList.contains('far') ? e.querySelector('b') : e),
      name: e.dataset.driver,
    }));
    const tagHits = [];
    marks.forEach((a, i) => marks.slice(i + 1).forEach((b) => hit(a, b, 0.5) && tagHits.push(`${a.name}/${b.name}`)));
    const me = marks.find((m) => m.name === 'prz');
    const covered = me ? panels.filter((p) => hit(p, me)).map((p) => p.name) : ['poza ekranem'];
    return {
      overlaps,
      outside,
      cut,
      tagHits,
      covered,
      gaps: [...document.querySelectorAll('.tile, .cb')].map((t) => t.innerText.replace(/\s+/g, ' ')),
      full: !!document.querySelector('.vc'),
    };
  });
  // duży HUD ma skośne kafelki, więc mierzy go osobna, dokładniejsza funkcja
  if (seen.full) seen.cut.push(...(await page.evaluate(layoutFaults)));
  return seen;
};

/** Rozmiary okna można podać osobno, np. ROZMIAR=1366x768. */
const sizesOf = (all) => (process.env.ROZMIAR ?? all).split(',').map((s) => s.split('x').map(Number));

/** Mniejszy obraz 3D przyspiesza test, a układ paneli od niego nie zależy. */
const small = async (page) => {
  await page.waitForFunction(() => window.pitwall?.view, null, { polling: 50, timeout: 90000 });
  await page.evaluate(() => {
    const { view } = window.pitwall;
    Object.defineProperty(view.fluency, 'scale', { value: 0.6, configurable: true });
    view.resize(innerWidth, innerHeight);
  });
};
/** Próby banera: gra w kilku rozmiarach okna, odczyt widocznego tekstu i układ paneli. */
const banners = (sizes, play) =>
  Promise.all(
    sizes.map(async ([width, height]) => {
      const name = `${width}×${height}`;
      const touch = width < 1100;
      const g = await open({ width, height, touch });
      const { page } = g;
      await small(page);
      /** Baner w kadrze, nieprzezroczysty i niczym nie zasłonięty. */
      const banner = async () => {
        await settle(page);
        return page.evaluate(() => {
          const e = document.querySelector('#notice');
          const r = e?.getBoundingClientRect();
          if (!r?.width || r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight) return '';
          if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return '';
          const old = e.style.pointerEvents;
          e.style.pointerEvents = 'auto';
          const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          e.style.pointerEvents = old;
          return e.contains(top) ? e.innerText.replace(/\s+/g, ' ').trim() : '';
        });
      };
      const problems = [];
      const look = async (where) => {
        const r = await inspect(page);
        for (const k of ['overlaps', 'outside', 'cut'])
          if (r[k].length) problems.push(`${where} ${k}: ${r[k].join('; ')}`);
        await g.shot(`baner-${where}-${width}x${height}`);
      };
      const until = (ready) =>
        page.evaluate((ready) => {
          const p = window.pitwall;
          const { view } = p;
          const done = new Function('p', 'r', 'drs', `return ${ready}`);
          p.view = null;
          let n = 0;
          const now = () => done(p, p.session.race, p.session.race.drsView('prz'));
          while (!now() && n++ < 60 * 400) p.update(1 / 60);
          p.view = view;
          p.snapCamera = true;
          p.update(1 / 60);
          p.publish();
          return n < 60 * 400;
        }, ready);
      await play({ name, touch, g, page, banner, look, until });
      check(
        `${name}: panele się nie zasłaniają, a napisy mieszczą się w całości`,
        !problems.length,
        problems.join(' || '),
      );
      check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
      await g.browser.close();
    }),
  );
const suites = {
  async ui() {
    const sizes = sizesOf('1920x1080,1366x768,860x390');
    await Promise.all(
      sizes.map(async ([width, height]) => {
        const g = await open({ width, height });
        await small(g.page);
        const name = `${width}×${height}`;
        const menu = await g.page.evaluate(() => {
          const e = document.querySelector('#start');
          const last = [...e.querySelectorAll('nav a')].at(-1).getBoundingClientRect();
          return { wide: e.scrollWidth > e.clientWidth + 1, last: last.bottom <= innerHeight };
        });
        check(`${name}: całe menu widać bez przewijania`, !menu.wide && menu.last);
        await g.shot(`start-${width}x${height}`);
        await race(g.page);
        const problems = [];
        const look = async (where) => {
          const r = await inspect(g.page);
          for (const k of ['overlaps', 'outside', 'cut', 'tagHits', 'covered'])
            if (r[k].length) problems.push(`${where} ${k}: ${r[k].join('; ')}`);
          return r;
        };
        await g.driveTo(-1e9);
        await g.frames(2);
        await look('start');
        let gaps;
        for (const m of [300, 560, 640, 1100, 1840, 2570, 3640]) {
          await g.driveTo(m);
          if (m === 1100) {
            // najdłuższe napisy naraz: trwająca obrona i komunikat na ekranie
            await g.page.keyboard.press('q');
            await g.frames(2);
          }
          if (m === 300 || m === 560 || m === 1100) await g.shot(`jazda-${m}-${width}x${height}`);
          gaps = (await look(`bolid ${m} m`)).gaps;
        }
        await g.page.keyboard.press('m');
        await g.frames(14);
        const mini = await g.page.$('#mini');
        for (const m of [4600, 5000, 5793 + 640, 5793 + 1870, 5793 + 2300, 5793 + 3700]) {
          await g.driveTo(m);
          await g.frames(4);
          await look(`cały tor ${m} m`);
        }
        await g.page.keyboard.press('m');
        await g.frames(8);
        const back = await g.page.$('#mini');
        await g.page.click('#tower li button:not(.me, .exp) >> nth=0');
        await g.frames(8);
        const watch = await inspect(g.page);
        check(
          `${name}: panele nie zachodzą na siebie i mieszczą się na ekranie, napisy nie są ucięte, moje auto jest odsłonięte, numery się nie nakładają (14 miejsc na torze)`,
          !problems.length,
          problems.join(' || ') || gaps.join(' · '),
        );
        check(
          `${name}: podgląd rywala nie zasłania poleceń`,
          !watch.overlaps.length && !watch.outside.length,
          watch.overlaps.join(),
        );
        check(`${name}: mapka znika w widoku całego toru i wraca`, !mini && !!back);
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /**
   * Duży HUD: układ w czterech rozdzielczościach i obu trybach, cała ścieżka boksów prawdziwymi kliknięciami i zmiana
   * trybu w trakcie wyścigu. Pilnuje błędu z prototypu: „Zmień” zasłaniało numer okrążenia i napis „potwierdzony”.
   */
  async hud() {
    const one = async ([width, height]) => {
      const name = `${width}×${height}`;
      const g = await open({ width, height });
      const { page } = g;
      await small(page);
      await page.evaluate(() => window.pitwall.start({ laps: 60 }));
      await page.waitForFunction(() => window.pitwall.screen === 'race' && !window.pitwall.building, null, {
        polling: 50,
        timeout: 90000,
      });
      const text = async (css) => (await words(page, css)).replace(/\s+/g, ' ').trim();
      const box = () => page.evaluate(() => window.pitwall.session.race.car('prz').box);
      const problems = [];
      let looks = 0;
      const advanced = (on) => page.evaluate((on) => window.pitwall.setPrefs({ advanced: on }), on);
      /** Układ w obu trybach. Animacje wejścia muszą się skończyć, bo przesuwają panele. */
      const look = async (where) => {
        for (const on of [false, true]) {
          await advanced(on);
          await page.evaluate(() => window.pitwall.publish());
          await settle(page);
          const found = await page.evaluate(layoutFaults);
          looks++;
          if (found.length) problems.push(`${where}${on ? ', zaawansowany' : ''}: ${found.join('; ')}`);
          await g.shot(`hud-${where.replaceAll(' ', '-')}-${on ? 'pelny' : 'prosty'}-${width}x${height}`);
        }
        await advanced(false);
      };
      /** Przycisk naprawdę odbiera kliknięcie w środek: nic na nim nie leży. */
      const reachable = (css) =>
        page.evaluate(
          (css) =>
            [...document.querySelectorAll(css)].every((b) => {
              const r = b.getBoundingClientRect();
              return b.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
            }),
          css,
        );

      await g.frames(2, 1 / 60);
      await look('start');
      await g.driveTo(900);
      await look('jazda');
      check(
        `${name}: środek obrazu nie jest zasłonięty niewidzialnym panelem`,
        await page.evaluate(() =>
          [
            [0.5, 0.4],
            [0.5, 0.6],
            [0.35, 0.3],
            [0.62, 0.35],
          ].every(([x, y]) => document.elementFromPoint(innerWidth * x, innerHeight * y)?.tagName === 'CANVAS'),
        ),
      );

      // ---- strategia: okrążenie o dwucyfrowym numerze i wybrane opony
      await page.click('#pit .more');
      await g.frames(1, 1 / 60);
      await look('strategia');
      await page.click('#strategy .choice button:has-text("Pośrednie")');
      await page.click('#strategy [aria-label="Okrążenie 57"]');
      await g.frames(1, 1 / 60);
      const plan = await page.evaluate(() => ({
        label: document.querySelector('#strategy .now-t em').getBoundingClientRect().width,
        text: document.querySelector('#strategy').innerText.replace(/\s+/g, ' '),
      }));
      check(
        `${name}: przy późnym zjeździe opony starczą do mety, a podpis nie zasłania paska`,
        !/nie dojadą/.test(plan.text) && plan.label < 200,
        JSON.stringify(plan),
      );
      await page.click('#strategy .yes');
      await g.frames(2, 1 / 60);
      const first = await box();
      const said = await text('#pit');
      check(
        `${name}: plan z panelu: okrążenie 57, pośrednie, a kafelek mówi to całym zdaniem`,
        first?.lap === 57 && first.compound === 'M' && /^M Zjazd, okr\. 57 .*Zmień Odwołaj$/.test(said),
        `${JSON.stringify(first)} ${said}`,
      );
      await page.waitForTimeout(1200);
      await g.frames(20);
      check(`${name}: potem stoi „potwierdzony”`, /potwierdzony/.test(await text('#pit')), await text('#pit'));
      await look('zjazd potwierdzony');
      check(`${name}: „Zmień” i „Odwołaj” odbierają kliknięcia`, await reachable('#pit .change'));

      // miernik musi widzieć błąd z prototypu, inaczej jego cisza nic nie znaczy
      const seen = await page.evaluate((measure) => {
        const old = document.createElement('style');
        old.textContent =
          '.vc .pit.set{display:flex}.vc .pit.set .go{flex:1 1 0;width:0}.vc .pit .two{display:flex}.vc .pit .two .sm{padding:0 13px;height:var(--tile)}';
        document.head.append(old);
        const found = new Function(`return (${measure})()`)();
        old.remove();
        return found;
      }, layoutFaults.toString());
      check(
        `${name}: miernik wykrywa dawne nachodzenie „Zmień” na napis`,
        seen.some((x) => /change/.test(x) && /nachodzi/.test(x)),
        seen.join('; ').slice(0, 300),
      );

      // ---- zmiana, tryb w trakcie, odwołanie, ponowne wezwanie i podwójne kliknięcie
      await page.click('#pit .change >> nth=0');
      await g.frames(1, 1 / 60);
      check(
        `${name}: „Zmień” otwiera strategię i nie rusza planu`,
        (await box())?.lap === 57 && !!(await page.$('#strategy')),
      );
      await look('zmiana planu');
      const before = await page.evaluate(() => {
        const p = window.pitwall;
        p.watch(p.getSnapshot().rows.find((r) => r.id !== 'prz').id);
        const { follow, rows } = p.getSnapshot();
        return JSON.stringify([follow, rows.map((r) => r.tempo), p.session.race.car('prz').box]);
      });
      await page.keyboard.press('z');
      await g.frames(1, 1 / 60);
      const after = await page.evaluate(() => {
        const p = window.pitwall;
        const { follow, rows, prefs } = p.getSnapshot();
        const kept = JSON.stringify([follow, rows.map((r) => r.tempo), p.session.race.car('prz').box]);
        return { kept, on: prefs.advanced, seen: !!document.querySelector('.vc.adv .tele') };
      });
      check(
        `${name}: klawisz Z włącza tryb zaawansowany, a postój, tempo i oglądany rywal zostają`,
        after.kept === before && after.on && after.seen && !!(await page.$('#strategy')),
        after.kept,
      );
      await page.click('#detail [role=radio] >> nth=0');
      check(`${name}: przełącznik pod mapą wraca do prostego`, !(await page.$('.vc.adv')));
      await look('oglądany rywal');
      await page.click('#watching .primary');
      await page.click('#strategy .choice button:has-text("Twarde")');
      await page.click('#strategy [aria-label="Zjazd okrążenie wcześniej"]');
      await page.click('#strategy .yes');
      await g.frames(2, 1 / 60);
      const second = await box();
      check(`${name}: zmiana planu działa`, second?.lap === 56 && second.compound === 'H', JSON.stringify(second));
      await page.click('#pit .change >> nth=1');
      await g.frames(2, 1 / 60);
      const none = await box();
      await page.waitForTimeout(400);
      await page.dblclick('#c-box');
      await g.frames(2, 1 / 60);
      const again = await box();
      check(
        `${name}: „Odwołaj” odwołuje, a szybkie podwójne kliknięcie „Boksy” zamawia zjazd raz i go nie zmienia`,
        none === null && again?.lap === 1 && !(await page.$('#strategy')),
        JSON.stringify([none, again]),
      );
      const ride = (ready) =>
        page.evaluate((ready) => {
          const p = window.pitwall;
          const { view } = p;
          const done = new Function('c', 's', `return ${ready}`);
          p.view = null;
          let n = 0;
          do {
            p.update(1 / 60);
            if (n % 6 === 0) p.publish();
          } while (!done(p.session.race.car('prz'), p.getSnapshot()) && n++ < 60 * 150);
          p.view = view;
          p.snapCamera = true;
          p.update(1 / 60);
          p.publish();
          return n < 60 * 150;
        }, ready);
      check(`${name}: auto dojeżdża do chwili, w której planu nie da się zmienić`, await ride('s.pit?.committed'));
      check(
        `${name}: po decyzji kafelek mówi „już nie zmienisz” i nie ma przycisków`,
        /już nie zmienisz/.test(await text('#pit')) && !(await page.$('#pit .change')),
        await text('#pit'),
      );
      await look('decyzja zablokowana');
      await ride("c.pit && c.pit.phase === 'stop' && c.pit.stop");
      await g.frames(5);
      check(`${name}: przy kołach jest tablica postoju`, !!(await page.$('.stop .wheels')), await text('.stop'));
      await look('obsługa');
      await ride('!c.pit');
      check(`${name}: po wyjeździe znowu można wezwać`, /^B Boksy/.test(await text('#pit')), await text('#pit'));
      await look('po wyjeździe');

      // ---- najdłuższe napisy naraz: wiadomość radia, komunikat, flaga, kary
      await page.evaluate(() => {
        const p = window.pitwall;
        const r = p.session.race;
        r.officials.state.yellow[r.officials.sectorOf(r.car('prz').distance)] = r.time + 8;
        for (const c of r.cars) c.penalty = 15;
        p.say('Kontakt z VAR: masz uszkodzone przednie skrzydło, inżynier liczy stratę');
        const note = {
          ...{ id: 999, who: 'engineer', lap: 12, urgent: true, plan: true, seconds: 5, state: 'now' },
          text: 'Miękkie nie dotrwają do mety. Zjedź na koniec tego okrążenia albo zwolnij i oszczędzaj opony.',
        };
        p.radio.log = [note, ...p.radio.log];
        p.radio.caption = { who: 'engineer', text: note.text };
        p.publish();
      });
      await look('długie napisy');

      // ---- historia radia: sześć najdłuższych kwestii nie może wyjść za okno ani zasłonić boksów
      const longest = Object.values(LINES)
        .map((x) => x.text)
        .sort((a, b) => b.length - a.length)
        .slice(0, 6);
      const filled = await page.evaluate((texts) => {
        const p = window.pitwall;
        const old = { who: 'engineer', lap: 12, urgent: false, plan: false, seconds: 5, state: 'heard' };
        p.radio.log = [p.radio.log[0], ...texts.map((text, i) => ({ ...old, id: 900 + i, text }))].slice(0, 6);
        p.publish();
        return p.radio.log.length;
      }, longest);
      await settle(page);
      await page.click('#radio button[aria-label="Historia radia"]');
      await look('historia radia');
      const scroll = () =>
        page.evaluate(() => {
          const e = document.querySelector('#hist ol');
          return { top: e.scrollTop, room: e.scrollHeight - e.clientHeight };
        });
      const [still, zoomed] = [await scroll(), await page.evaluate(() => window.pitwall.view.rig.zoom.own)];
      await page.hover('#hist ol');
      await page.mouse.wheel(0, 60);
      await page.waitForTimeout(250);
      check(
        `${name}: kółko myszy nad historią przewija ją, zamiast przybliżać obraz`,
        (still.room < 1 || (await scroll()).top > 0) &&
          zoomed === (await page.evaluate(() => window.pitwall.view.rig.zoom.own)),
        JSON.stringify([still, await scroll()]),
      );
      const fits = [];
      for (const on of [false, true]) {
        await advanced(on);
        await settle(page);
        fits.push(
          await page.evaluate(() => {
            const panel = document.querySelector('#hist').getBoundingClientRect();
            const list = document.querySelector('#hist ol');
            list.scrollTop = 1e6;
            const last = list.lastElementChild.getBoundingClientRect();
            return panel.bottom <= innerHeight && last.bottom <= panel.bottom + 1 && list.children.length;
          }),
          await reachable('#pit button'),
        );
      }
      await advanced(false);
      check(
        `${name}: historia radia mieści się w oknie, da się ją przewinąć do końca, a „Boksy” i „Strategia” odbierają kliknięcia`,
        fits.join() === [filled, true, filled, true].join(),
        fits.join(),
      );
      await page.click('#hist button[aria-label="Zamknij"]');
      check(`${name}: historia radia się zamyka`, !(await page.$('#hist')));
      check(`${name}: układ bez błędów (${looks} pomiarów)`, !problems.length, problems.join(' || '));
      check(`${name}: bez błędów strony`, !g.errors.length, g.errors.join(' | '));
      await g.browser.close();
    };
    const sizes = sizesOf('1280x720,1366x768,1920x1080,2560x1440');
    // po dwa okna naraz, żeby wolny komputer nie przekroczył czasu
    for (let i = 0; i < sizes.length; i += 2) await Promise.all(sizes.slice(i, i + 2).map(one));
  },

  /** Menu: każda zakładka, formularz, zapis, anulowanie i powrót, myszą, klawiaturą i dotykiem. */
  async menu() {
    await Promise.all(
      sizesOf('1920x1080,1366x768,390x844,844x390').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const phone = Math.min(width, height) < 500;
        // z pliku na dysku, bo tylko wtedy sam kod pokoju nie wystarczy do dołączenia
        const g = await open({ width, height, touch: phone, disk: true });
        const { page } = g;
        await small(page);
        const press = (css) => (phone ? page.tap(css) : page.click(css));
        const route = () => page.evaluate(() => [window.pitwall.getSnapshot().route, location.hash].join());
        const text = async (css) => (await words(page, css)).replace(/\s+/g, ' ').trim();
        const stored = (key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
        const people = () => page.evaluate(() => window.pitwall.getSnapshot().people.prz);

        // menu widać przed bolidami 3D, więc kliknięcie w tej chwili też musi zadziałać
        const early = await g.browser.newPage({ viewport: { width, height } });
        await early.addInitScript(() => {
          const look = setInterval(() => {
            const link = document.querySelector('.glowne nav a[href="#garaz"]');
            if (!link) return;
            clearInterval(look);
            window.early = !window.pitwall?.view;
            link.click();
          }, 5);
        });
        await early.goto(PAGE);
        await early.waitForFunction(() => window.pitwall?.view, null, { polling: 50, timeout: 90000 });
        const quick = await early.evaluate(() => {
          const s = window.pitwall.getSnapshot();
          return [window.early, s.route, s.showroom].join();
        });
        check(`${name}: kliknięcie przed wczytaniem bolidów otwiera garaż`, quick === 'true,garaz,true', quick);
        await early.close();

        const order = await page.$$eval('.glowne nav a', (all) => all.map((a) => a.textContent));
        check(
          `${name}: gra zaczyna się od menu z prototypu, w tej samej kolejności`,
          order.join() === 'Graj ze znajomymi,Szybki wyścig,Weekend Grand Prix,Mistrzostwa,Profil i garaż,Ustawienia' &&
            /Formula\s*Pitwall/.test(await page.innerText('h1')) &&
            (await page.isVisible('.code input')),
          order.join(' · '),
        );
        const wrong = [];
        for (const id of ['pokoj', 'gp', 'sezon', 'garaz', 'ustawienia']) {
          await tab(page, id);
          await g.frames(2);
          if ((await route()) !== `${id},#${id}`) wrong.push(`${id}: ${await route()}`);
          const bad = await page.evaluate(() => {
            const e = document.querySelector('.ekran');
            const foot = e.querySelector('.nx').getBoundingClientRect();
            const dead = [...e.querySelectorAll('button, a')].filter((b) =>
              b.tagName === 'A'
                ? !b.getAttribute('href')
                : !Object.keys(b).some(
                    (k) => k.startsWith('__reactProps') && (b[k].onClick || b.form || b.type === 'submit'),
                  ),
            );
            const cut = [...e.querySelectorAll('button, a, h2, label, summary, th')].filter(
              (x) =>
                x.clientWidth > 0 &&
                getComputedStyle(x).display !== 'inline' &&
                !x.closest('.scroll, .sw') &&
                x.scrollWidth > x.clientWidth + 2,
            );
            return [
              e.scrollWidth > e.clientWidth + 1 && 'szerszy niż okno',
              (foot.bottom > innerHeight + 1 || foot.top < 0) && 'dolny pasek poza ekranem',
              dead.length && `martwe przyciski: ${dead.map((b) => b.textContent).join('; ')}`,
              cut.length && `ucięte: ${cut.map((b) => b.textContent).join('; ')}`,
            ]
              .filter(Boolean)
              .join(', ');
          });
          if (bad) wrong.push(`${id}: ${bad}`);
          await g.shot(`menu-${id}-${width}x${height}`);
          // raz przyciskiem przeglądarki, raz przyciskiem gry
          if (id === 'gp' || id === 'sezon') await page.goBack();
          else await press('.nx a:has-text("Wstecz")');
          await page.waitForSelector('.glowne', { timeout: 3000 }).catch(() => undefined);
          if (!/^menu,/.test(await route())) wrong.push(`${id}: powrót na ${await route()}`);
        }
        check(
          `${name}: wszystkie zakładki otwierają się, mieszczą, nie mają martwych przycisków i wracają do menu`,
          !wrong.length,
          wrong.join(' || '),
        );

        // ---- garaż: anulowanie, zapis, własny kolor, półka i profil w pliku
        await tab(page, 'garaz');
        const before = await people();
        await page.fill('#gn', '<b>Ola</b>');
        await page.fill('#gx', '42');
        await page.fill('#gt', 'Zorza GP');
        await press('[data-pattern=waves]');
        await page.fill('.sw input >> nth=0', '#1144cc');
        const drafted = await people();
        await press('text=Anuluj');
        const dropped = await people();
        check(
          `${name}: garaż pokazuje zmianę od razu, a Anuluj wszystko cofa`,
          drafted.number === 42 &&
            drafted.look.c1 === '#1144cc' &&
            dropped.number === before.number &&
            dropped.look.c1 === before.look.c1 &&
            (await stored('pitwall-profil')) === null,
          `${drafted.number}, ${dropped.number}`,
        );
        await tab(page, 'garaz');
        await page.fill('#gn', '<b>Ola</b>');
        await page.fill('#gx', '42');
        await page.fill('#gt', 'Zorza GP');
        await press('[data-pattern=waves]');
        await page.selectOption('#gk', 'pl');
        await press('text=Zapisane malowania');
        await page.fill('#gs', 'Morska');
        await press('text=Dodaj obecne');
        await press('.keep');
        const kept = await people();
        check(
          `${name}: Zapisz zapisuje nick, numer, zespół, wzór i flagę, a półka malowanie`,
          kept.number === 42 &&
            kept.team === 'Zorza GP' &&
            kept.look.p === 'waves' &&
            (await stored('pitwall-malowania')).length === 1,
          JSON.stringify([kept.name, kept.number, kept.team, kept.flag]),
        );
        await press('.nx a:has-text("Wstecz")');
        check(
          `${name}: nazwa gracza jest zwykłym tekstem, a nie kodem strony`,
          !(await page.$('.ekran b > b')) && !(await page.$('.pojedynek b b')),
        );

        // ---- zaproszenie wpisane z klawiatury
        await page.fill('.code input', 'X7K92');
        await page.keyboard.press('Enter');
        check(
          `${name}: sam kod dostaje wyjaśnienie, czego brakuje`,
          /adresu gospodarza/.test(await text('.code [role=alert]')),
          await text('.code [role=alert]'),
        );

        // ---- ustawienia: zapis, działanie i zmiana klawisza
        await tab(page, 'ustawienia');
        // jeden szczegół grafiki tworzy profil własny, a gotowy profil wraca bez śladu po nim
        await page.click('.grafika summary');
        await page.selectOption('#g-crowd', '1');
        const own = await page.evaluate(() => {
          const { quality, graphics } = window.pitwall.getSnapshot();
          return { quality, crowd: graphics.crowd, shadows: graphics.shadows };
        });
        await page.selectOption('#gq', 'medium');
        const ready = await page.evaluate(() => window.pitwall.getSnapshot().graphics);
        check(
          `${name}: szczegół grafiki tworzy własny profil, a gotowy zostaje bez zmian`,
          own.quality === 'own' && own.crowd === 1 && ready.shadows === 1 && ready.scale === 100,
          JSON.stringify({ own, ready }),
        );
        await page.focus('#sk');
        for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
        await press('#rm');
        await press('#fx');
        await press('#mb');
        await page.selectOption('#pick-drs-mode', 'manual');
        await page.selectOption('#pick-shot', 'full');
        await press('#nt');
        await press('[data-key=attack]');
        await page.keyboard.press('x');
        const prefs = { ...(await stored('pitwall-ustawienia')), keys: await stored('pitwall-klawisze') };
        check(
          `${name}: ustawienia są zapisane`,
          prefs.scale > 100 &&
            prefs.calm === true &&
            prefs.light === true &&
            prefs.blur === false &&
            /KeyX/.test(JSON.stringify(prefs.keys)),
          JSON.stringify(prefs),
        );
        await g.shot(`menu-ustawienia-po-${width}x${height}`);
        await press('.nx a:has-text("Wstecz")');

        // ---- pola startowe i wyścig z tymi ustawieniami
        await tab(page, 'gp');
        const lapsNow = () => page.evaluate(() => window.pitwall.getSnapshot().setup.laps);
        await press('[data-track=monaco]');
        await press('[data-laps="78"]');
        const most = [await lapsNow(), await text('.X-gp .lead')];
        await press('[data-track=spielberg]');
        const austria = [await lapsNow(), await page.getAttribute('#laps-own', 'max'), await text('.X-gp .lead')];
        check(
          `${name}: Spielberg ma pełną kartę ze zdjęciem i 71 okrążeń pełnego Grand Prix`,
          austria[0] === 71 &&
            austria[1] === '71' &&
            /Austria/.test(austria[2]) &&
            (await page.$eval('[data-track=spielberg]', (e) => /url/.test(getComputedStyle(e).backgroundImage))),
          austria.join(' | '),
        );
        await g.shot(`menu-spielberg-${width}x${height}`);
        await press('[data-track=monza]');
        most.push(await lapsNow(), await page.getAttribute('#laps-own', 'max'));
        await page.fill('#laps-number', '99');
        await page.press('#laps-number', 'Tab');
        most.push(await lapsNow());
        await page.fill('#laps-number', '17');
        await page.waitForTimeout(500);
        most.push(await lapsNow());
        await page.focus('#laps-own');
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(500);
        most.push(await lapsNow());
        check(
          `${name}: można wybrać każdą liczbę okrążeń do pełnego Grand Prix: Monako 78, Monza 53`,
          [most[0], most[2], most[3], most[4], most[5], most[6]].join() === '78,53,53,53,17,18' &&
            /78 okrążeń/.test(most[1]),
          most.join(' | '),
        );
        await g.shot(`menu-dystans-${width}x${height}`);
        await press('[data-laps="5"]');
        // wskaźnik stoi nadal na wybranym kafelku i nie może zabrać mu jasnego tła
        const tile = await page.$eval('[data-laps="5"]', (e) => {
          const light = (c) =>
            c
              .match(/[\d.]+/g)
              .slice(0, 3)
              .reduce((a, x) => a + Number(x), 0) / 3;
          const { color, backgroundColor } = getComputedStyle(e);
          return Math.abs(light(color) - light(backgroundColor));
        });
        check(`${name}: wybrany kafelek jest czytelny także pod wskaźnikiem`, tile > 120, tile.toFixed(0));
        await press('.choose');
        await page.waitForSelector('[data-tyre]');
        const plans = await page.locator('.plans > div').count();
        check(
          `${name}: przed startem są opony i plany policzone dla tego toru`,
          plans > 1 &&
            !/(\S+), potem \1/.test(await text('.plans')) &&
            (await page.locator('[data-tyre]').count()) === 3,
          await text('.plans'),
        );
        await press('[data-tyre=S]');
        const line = () => page.$$eval('.gridc li', (all) => all.map((e) => e.classList.contains('me')).indexOf(true));
        const stood = await line();
        await press('[data-place="5"]');
        check(
          `${name}: gracz wybiera pole startowe, domyślnie P3, a lista od razu pokazuje nową kolejność`,
          stood === 2 && (await line()) === 4,
          `pole ${stood + 1}, potem ${(await line()) + 1}`,
        );
        const over = await page.$eval('.gridc', (card) => {
          const end = card.getBoundingClientRect().bottom;
          return Math.max(...[...card.querySelectorAll('li')].map((e) => e.getBoundingClientRect().bottom - end));
        });
        check(`${name}: wszystkie pola mieszczą się na swojej karcie`, over <= 0, `${over.toFixed(0)} px`);
        await g.shot(`menu-start-${width}x${height}`);
        await press('.go');
        await page.waitForFunction(() => window.pitwall.screen === 'race' && !window.pitwall.building, null, {
          polling: 50,
          timeout: 90000,
        });
        await g.frames(2, 1 / 60);
        const live = await page.evaluate(() => {
          const p = window.pitwall;
          const { race } = p.session;
          const s = p.getSnapshot();
          return {
            tyre: race.car('prz').tyres.compound,
            laps: race.config.laps,
            place: s.rows.findIndex((r) => r.id === 'prz') + 1,
            shot: s.shot,
            drs: s.drsMode,
            quality: s.quality,
            number: s.people.prz.number,
            zoom: getComputedStyle(document.querySelector('#hud > *')).zoom,
          };
        });
        check(
          `${name}: opony, dystans, pole startowe, widok, DRS, grafika, numer i skala działają w wyścigu`,
          live.tyre === 'S' &&
            live.laps === 5 &&
            live.place === 5 &&
            live.shot === 'full' &&
            live.drs === 'manual' &&
            live.quality === 'medium' &&
            live.number === 42 &&
            Number(live.zoom) > 1,
          JSON.stringify(live),
        );
        await g.driveTo(700);
        await page.keyboard.press('3');
        await g.frames(1, 1 / 60);
        const old = await page.evaluate(() => window.pitwall.session.race.car('prz').tempo);
        await page.keyboard.press('x');
        await g.frames(1, 1 / 60);
        const fresh = await page.evaluate(() => window.pitwall.session.race.car('prz').tempo);
        check(
          `${name}: zmieniony klawisz działa zamiast dawnego`,
          old === 'normal' && fresh === 'attack',
          `${old}, ${fresh}`,
        );

        // ---- pauza zatrzymuje wyścig solo, a skróty pod nią nie działają
        await press('#c-pause');
        const step = () => page.evaluate(() => window.pitwall.session.race.step);
        const from = await step();
        await g.frames(20);
        await page.keyboard.press('1');
        check(
          `${name}: pauza zatrzymuje wyścig solo i nie przepuszcza skrótów`,
          (await step()) === from &&
            (await page.evaluate(() => window.pitwall.session.race.car('prz').tempo)) === 'attack',
        );
        await g.shot(`menu-pauza-${width}x${height}`);
        await press('#pauza >> text=Ustawienia');
        await page.selectOption('#pick-drs-mode', 'auto');
        await g.shot(`menu-pauza-ustawienia-${width}x${height}`);
        await press('text=Wróć do wyścigu');
        await g.frames(3);
        check(
          `${name}: po powrocie wyścig jedzie dalej ze zmianą`,
          (await step()) > from && (await page.evaluate(() => window.pitwall.getSnapshot().drsMode)) === 'auto',
        );
        await page.keyboard.press('Escape');
        check(`${name}: Esc otwiera pauzę`, await page.isVisible('#pauza'));
        await press('text=Wróć do menu');
        check(`${name}: wyjście w trakcie wyścigu prosi o potwierdzenie`, await page.isVisible('text=Na pewno wyjdź'));
        await press('text=Na pewno wyjdź');
        check(
          `${name}: z pauzy wraca się do menu, a niedokończony wyścig nie jest wynikiem`,
          /^menu,/.test(await route()) && (await stored('pitwall-historia')) === null,
        );

        // ---- cały wyścig: wynik, historia i ten sam wynik po odświeżeniu
        await tab(page, 'gp');
        await press('[data-laps="3"]');
        await press('.choose');
        await press('.go');
        await page.waitForFunction(() => window.pitwall.screen === 'race' && !window.pitwall.building, null, {
          polling: 50,
          timeout: 90000,
        });
        await g.driveTo(5793 * 3);
        await g.finishRace();
        await g.shot(`menu-wyniki-${width}x${height}`);
        const table = await text('#results .me');
        check(
          `${name}: po mecie są wyniki z moim nickiem i numerem`,
          /42/.test(table) && table.includes(kept.name),
          table,
        );
        await press('#results >> text=Menu');
        const duel = await text('.pojedynek');
        check(
          `${name}: menu pokazuje ostatni pojedynek z tego wyścigu`,
          /Monza/.test(duel) && duel.includes('Ola'),
          duel,
        );
        await g.shot(`menu-po-wyscigu-${width}x${height}`);
        await page.evaluate(() => window.pitwall.go('wyniki'));
        const again = await text('.rt .me');
        check(`${name}: zapisany wynik jest taki sam jak na mecie`, again === table, again);
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Dwie rundy sezonu z zamknięciem gry pomiędzy nimi. Odświeżenie strony nie może dodać punktów drugi raz. */
  async sezon() {
    const folder = mkdtempSync(join(tmpdir(), 'pitwall-sezon-'));
    let g = await open({ width: 1366, height: 768, folder });
    const season = () => g.page.evaluate(() => window.pitwall.getSnapshot().career.season);
    const round = async () => {
      await g.page.click('.lh .go');
      await g.page.click('.nx .go');
      await g.page.waitForFunction(() => window.pitwall.screen === 'race' && !window.pitwall.building, null, {
        polling: 50,
        timeout: 90000,
      });
      await g.driveTo(1);
      const { length } = await g.page.evaluate(() => window.pitwall.session.race.track);
      await g.driveTo(length * 3);
      await g.finishRace(400);
    };
    await tab(g.page, 'sezon');
    await g.page.fill('#sn', 'Liga czwartkowa');
    await g.page.click('[data-plan=rounds-2]');
    await g.page.click('[data-plan=laps-3]');
    await g.page.click('text=Rozpocznij sezon');
    await round();
    const points = async () =>
      JSON.stringify((await season()).rounds.map((r) => r.result?.map((x) => x.points) ?? null));
    const first = await points();
    check('runda 1 daje punkty każdemu', /^\[\[(\d+,){9}\d+\],null\]$/.test(first) && first.includes('25'), first);
    await g.page.reload();
    await g.page.waitForSelector('#start', { timeout: 90000 });
    check(
      'odświeżenie strony nie dodaje punktów',
      (await points()) === first && (await g.page.evaluate(() => window.pitwall.getSnapshot().history.length)) === 1,
    );
    await g.page.waitForTimeout(1500);
    await g.browser.close();
    g = await open({ width: 1366, height: 768, folder });
    check('po zamknięciu gry sezon czeka na rundę 2', (await points()) === first);
    await tab(g.page, 'sezon');
    check(
      'przycisk prowadzi do rundy 2',
      /runda 2/i.test(await g.page.innerText('.lh .go')),
      await g.page.innerText('.lh .go'),
    );
    await g.shot('sezon-miedzy-rundami');
    await round();
    await g.page.click('#results .go');
    const all = await season();
    const sum = (id) => all.rounds.reduce((n, r) => n + r.result.find((x) => x.id === id).points, 0);
    const shown = await g.page.$$eval('#standings tbody tr', (rows) =>
      rows.map((r) => Number(r.cells[r.cells.length - 1].innerText)),
    );
    const wanted = all.rounds[0].result.map((x) => sum(x.id)).sort((a, b) => b - a);
    check('klasyfikacja sumuje punkty z obu rund, od największej liczby', shown.join() === wanted.join(), shown.join());
    await g.shot('sezon-koniec');
    await g.page.click('#end-season');
    check('zakończony sezon zostaje w historii', await g.page.isVisible('text=Liga czwartkowa'));

    // wypadek na początku pełnego Grand Prix: gracz wychodzi od razu, a wynik reszty liczy się w tle
    await g.page.click('[data-plan=rounds-2]');
    await g.page.fill('#laps-number', '53');
    await g.page.press('#laps-number', 'Tab');
    await g.page.click('text=Rozpocznij sezon');
    await g.page.click('.lh .go');
    await g.page.click('.nx .go');
    await built(g.page);
    const left = await g.page.evaluate(() => {
      const p = window.pitwall;
      const { race } = p.session;
      for (let i = 0; i < 1500; i++) race.advance();
      const car = race.car('prz');
      car.speed = 0;
      car.out = { at: race.time, corner: 'Curva Grande', cleared: false };
      const from = performance.now();
      p.toStartScreen();
      return performance.now() - from;
    });
    await g.page.waitForTimeout(200);
    const waits = await g.page.innerText('.lh .go');
    const response = await g.page.evaluate(async () => {
      let most = 0;
      for (let i = 0; i < 40; i++) {
        const from = performance.now();
        await new Promise((r) => setTimeout(r, 0));
        most = Math.max(most, performance.now() - from);
      }
      return most;
    });
    await g.page.waitForFunction(() => !window.pitwall.getSnapshot().settling, null, { polling: 200, timeout: 120000 });
    const rest = (await season()).rounds[0];
    check(
      'po wypadku w pełnym Grand Prix reszta dojeżdża w tle, a menu działa',
      left < 1500 && /dojeżdża/.test(waits) && response < 300,
      `wyjście ${left.toFixed(0)} ms, najdłuższa przerwa w menu ${response.toFixed(0)} ms, ${waits}`,
    );
    check(
      'runda ma wynik wszystkich, a rozbity gracz nie ma punktów',
      rest.laps !== 0 && rest.result?.length === CARS && rest.result.find((r) => r.id === 'prz').points === 0,
      JSON.stringify(rest.result?.map((r) => [r.id, r.points])),
    );

    // runda jako weekend ze sprintem: punkty z obu wyścigów, każde raz, także po odświeżeniu strony
    await g.page.click('#end-season');
    await g.page.click('#end-season');
    await g.page.click('[data-plan=rounds-2]');
    await g.page.click('[data-plan=format-sprint]');
    await g.page.fill('#laps-number', '6');
    await g.page.press('#laps-number', 'Tab');
    await g.page.click('text=Rozpocznij sezon');
    await g.page.click('.lh .go');
    const done = [];
    for (let i = 0; i < 4; i++) {
      await g.page.click('.nx .go');
      await built(g.page);
      done.push(
        await g.page.evaluate(() => {
          const p = window.pitwall;
          const { view, stage } = p;
          p.view = null;
          for (let n = 0; n < 60 * 3000 && !p.results; n++) p.update(1 / 60);
          p.view = view;
          p.update(1 / 60);
          p.publish();
          return p.results ? (p.getSnapshot().stage ?? stage)?.id : 'bez końca';
        }),
      );
      await g.page.click('#results .go');
      if (i === 1) {
        await g.page.reload();
        await g.page.waitForFunction(() => window.pitwall?.view, null, { polling: 100, timeout: 90000 });
        await g.page.evaluate(() => (location.hash = '#weekend'));
        await g.page.waitForSelector('.nx .go');
      }
    }
    check('runda sezonu przechodzi przez cały weekend', done.join() === 'sprint-lap,sprint,quali,race', done.join());
    const [both] = (await season()).rounds;
    const got = (id) => [both.result, both.sprint].map((r) => r?.find((x) => x.id === id)?.points ?? 0);
    const added = both.result.map((r) => got(r.id)[0] + got(r.id)[1]).sort((a, b) => b - a);
    await g.page.evaluate(() => window.pitwall.go('sezon'));
    const table = await g.page.$$eval('#standings tbody tr', (rows) =>
      rows.map((r) => Number(r.cells[r.cells.length - 1].innerText)),
    );
    // sprint daje 8, 7, 6, 5, 4, 3, 2, 1, a kto odpadł, nie ma swoich punktów
    const fromSprint = both.sprint?.reduce((n, r) => n + r.points, 0);
    check(
      'klasyfikacja dodaje sprint i wyścig, każde raz',
      table.join() === added.join() && fromSprint >= 30 && fromSprint <= 36,
      `${table.join()}, w tym za sprint ${fromSprint}`,
    );
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    await g.browser.close();
    rmSync(folder, { recursive: true, force: true });
  },

  /** Dziesięć razy menu, garaż, wyścig i menu: nic nie może przybywać, a po wyjściu z garażu nic się nie rysuje. */
  async powroty() {
    const g = await open({ width: 860, height: 390 });
    const { page } = g;
    await page.click('h1');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const measure = async () => {
      // uwaga: waitForSelector zwraca uchwyt, który sam trzyma cały ekran w pamięci, więc tu go nie używamy
      await page.waitForFunction(() => !!document.querySelector('.glowne'), null, { polling: 20 });
      await page.waitForTimeout(300);
      await cdp.send('HeapProfiler.collectGarbage');
      await cdp.send('HeapProfiler.collectGarbage');
      const { metrics } = await cdp.send('Performance.getMetrics');
      const of = (name) => metrics.find((m) => m.name === name).value;
      const own = await page.evaluate(() => {
        const p = window.pitwall;
        const loops = window.rafQueue.splice(0).filter((fn) => fn === p.frame);
        loops.forEach((fn) => fn(performance.now()));
        const { geometries, textures } = p.view.renderer.info.memory;
        return { loops: loops.length, geometries, textures, voices: p.sound.mixer?.voices.size ?? 0 };
      });
      return {
        ...own,
        listeners: of('JSEventListeners'),
        nodes: of('Nodes'),
        audio: of('AudioHandlers'),
        heap: Math.round(of('JSHeapUsedSize') / 1e5) / 10,
      };
    };
    const seen = [];
    let idle = 0;
    for (let i = 0; i < 10; i++) {
      await tab(page, 'garaz');
      await g.frames(4);
      await page.click('.nx a');
      await page.waitForFunction(() => !!document.querySelector('.glowne'), null, { polling: 20 });
      idle += await page.evaluate(() => {
        const p = window.pitwall;
        const { renderer } = p.view;
        const { render } = renderer;
        let n = 0;
        renderer.render = () => void n++;
        for (let k = 0; k < 20; k++) p.update(1 / 60);
        renderer.render = render;
        return n;
      });
      await race(page);
      // pętle silnika Safety Cara liczą się po jednej na klatkę; tu od razu, żeby słychać go było od pierwszego wyścigu
      // i żeby porównywać ze sobą wyścigi w tym samym stanie
      await page.evaluate(() => {
        const { mixer } = window.pitwall.sound;
        while (mixer && !mixer.prepareSafety());
      });
      await g.driveTo(200);
      await page.keyboard.press('Escape');
      await page.click('text=Wróć do menu');
      await page.click('text=Na pewno wyjdź');
      seen.push(await measure());
    }
    const [early, late] = [seen[2], seen[9]];
    check('po wyjściu z garażu menu nic nie rysuje', idle === 0, `${idle} klatek`);
    check(
      'działa jedna pętla gry',
      seen.every((x) => x.loops === 1),
      seen.map((x) => x.loops).join(),
    );
    check(
      'nie przybywa siatek ani tekstur',
      late.geometries <= early.geometries + 2 && late.textures <= early.textures + 2,
      `${JSON.stringify(early)} / ${JSON.stringify(late)}`,
    );
    check(
      'nie przybywa nasłuchów, elementów strony ani dźwięków',
      late.listeners <= early.listeners + 5 && late.nodes <= early.nodes * 1.1 && late.audio <= early.audio + 5,
      seen.map((x) => `${x.listeners}/${x.nodes}/${x.audio}`).join(', '),
    );
    check('pamięć nie rośnie', late.heap < early.heap * 1.15 + 3, seen.map((x) => x.heap).join(', ') + ' MB');
    await page.evaluate(() => window.pitwall.start({ laps: 3 }));
    await built(page);
    await g.driveTo(700);
    await page.keyboard.press('3');
    const orders = (await g.state()).zapis.commands.length;
    check('jeden klawisz to nadal jedno polecenie', orders === 1, String(orders));
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    await g.browser.close();
  },

  async sterowanie() {
    const g = await open({ width: 1366, height: 768 });
    const { page } = g;
    await race(page, '[data-laps="10"]');
    check('wybór 10 okrążeń działa', (await g.state()).zapis.config.laps === 10);
    await g.driveTo(1000);
    const others = (t) => [t.fer, t.lem, t.var].join();
    const tempos = async () => Object.fromEntries((await g.state()).auta.map((a) => [a.kierowca, a.tempo]));
    const before3 = others(await tempos());
    await page.click('#tower li button:not(.me, .exp) >> nth=0');
    await page.keyboard.press('3');
    await g.frames(3);
    let t = await tempos();
    check(
      'oglądam rywala, naciskam Atakuj: zmienia się tylko #17',
      t.prz === 'attack' && others(t) === before3,
      JSON.stringify(t),
    );
    const { zapis } = await g.state();
    check(
      'zapisane jest jedno polecenie, dla mojego auta',
      zapis.commands.length === 1 && zapis.commands[0].driverId === 'prz',
      JSON.stringify(zapis.commands),
    );
    await page.click('#watching .primary');
    check('Wróć do mnie działa od razu', (await page.evaluate(() => window.pitwall.getSnapshot().follow)) === 'prz');
    await page.click('#tower li button:not(.me, .exp) >> nth=0');
    await page.keyboard.press('m');
    await page.keyboard.press('m');
    const back = await page.evaluate(() => [window.pitwall.getSnapshot().follow, window.pitwall.getSnapshot().shot]);
    check('po oglądaniu rywala dwukrotne M wraca do mojego auta', back.join() === 'prz,own', back.join());
    await page.click('#c-save');
    await g.frames(2);
    t = await tempos();
    check(
      'przycisk Oszczędzaj działa myszą i jest podświetlony',
      t.prz === 'save' && (await page.getAttribute('#c-save', 'aria-pressed')) === 'true',
    );
    const before = await g.state();
    await page.keyboard.press('m');
    await page.keyboard.press('F2');
    await page.click('[aria-label="Szybkie ustawienia"]');
    await g.frames(10);
    const after = await g.state();
    check(
      'zmiana widoku, menu i F2 nie zatrzymują czasu',
      after.zapis.step - before.zapis.step >= 59,
      `${after.zapis.step - before.zapis.step} kroków w 1 s`,
    );
    const diag = await page.innerText('#diag');
    check(
      'F2 pokazuje wymagane dane',
      ['FPS', 'Klatka', 'Krok symulacji', 'Prędkość', 'Dystans', 'Okrążenie', 'Tempo'].every((k) => diag.includes(k)),
    );
    // otwarte menu leży nad oknem F2, więc najpierw trzeba je zamknąć
    await page.click('[aria-label="Szybkie ustawienia"]');
    await page.click('#diag .copy');
    await page.waitForTimeout(300);
    check(
      'przycisk kopiowania diagnostyki odpowiada',
      /Skopiowano/.test(await page.innerText('#diag')) || !!(await page.$('#diag textarea')),
    );
    // okno F2: nie leży na środku ani na poleceniach, daje się przesunąć myszą i pamięta miejsce
    const boxOf = (sel) =>
      page.$eval(sel, (e) => {
        const { left, top, right, bottom } = e.getBoundingClientRect();
        return { left, top, right, bottom };
      });
    const at = await boxOf('#diag');
    const { innerWidth: w, innerHeight: h } = await page.evaluate(() => ({ innerWidth, innerHeight }));
    const cmds = await boxOf('#cmds');
    check(
      'okno F2 zostawia wolny środek ekranu i przyciski',
      at.left > w * 0.62 && at.bottom <= cmds.top && at.right <= w,
      `${Math.round(at.left)}..${Math.round(at.right)} × ${Math.round(at.top)}..${Math.round(at.bottom)}, okno ${w}×${h}`,
    );
    const drag = async (x, y) => {
      const from = await boxOf('#diag header');
      await page.mouse.move(from.left + 60, from.top + 12);
      await page.mouse.down();
      await page.mouse.move(x + 60, y + 12, { steps: 4 });
      await page.mouse.up();
      const { left, top } = await boxOf('#diag');
      return [Math.round(left), Math.round(top)];
    };
    const moved = await drag(200, 230);
    check('okno F2 przesuwa się za myszą', Math.abs(moved[0] - 200) < 3 && Math.abs(moved[1] - 230) < 3, moved.join());
    await page.keyboard.press('F2');
    await page.keyboard.press('F2');
    const again = await boxOf('#diag');
    check('okno F2 pamięta swoje miejsce', Math.abs(again.left - 200) < 3 && Math.abs(again.top - 230) < 3);
    const far = await drag(5000, 5000);
    check('okna F2 nie da się zgubić poza ekranem', far[0] < w - 40 && far[1] < h - 40, far.join());
    await page.dblclick('#diag header', { position: { x: 20, y: 14 } });
    const home = await boxOf('#diag');
    check('dwuklik przywraca okno na miejsce', Math.abs(home.left - at.left) < 2 && Math.abs(home.top - at.top) < 2);
    await g.shot('okno-f2');
    await page.keyboard.press('F2');
    const hidden = [];
    for (const how of ['F1', 'h']) {
      await page.keyboard.press(how);
      hidden.push(!(await page.$('#hud')));
      await page.keyboard.press(how);
      hidden.push(!!(await page.$('#hud')));
    }
    await page.click('[aria-label="Ukryj panele"]');
    hidden.push(!(await page.$('#hud')));
    await page.click('.showhud');
    hidden.push(!!(await page.$('#hud')));
    check('panele chowa i przywraca F1, H oraz ikona oka', hidden.every(Boolean), hidden.join());
    const zoom = () => page.evaluate(() => window.pitwall.view.rig.zoom[window.pitwall.view.rig.shot]);
    const z = [];
    await page.keyboard.press('m');
    for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 200);
    await page.waitForTimeout(200);
    z.push(await zoom());
    for (let i = 0; i < 80; i++) await page.mouse.wheel(0, -200);
    await page.waitForTimeout(200);
    z.push(await zoom());
    await page.keyboard.press('-');
    z.push(await zoom());
    check(
      'zbliżenie kółkiem i klawiszami mieści się w granicach',
      z[0] === 7 && z[1] === 0.55 && z[2] > z[1],
      z.map((v) => v.toFixed(2)).join(', '),
    );
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    await g.browser.close();
  },

  /** Walka o pozycję: polecenie obrony, komunikaty, oba ustawienia startowe i kamera po mecie bez klikania. */
  async walka() {
    const g = await open({ width: 1366, height: 768 });
    const { page } = g;
    await race(page);
    const slots = async () => (await g.state()).zapis.config.grid.map((c) => c.slot).join();
    check(
      'domyślny jest ciasny start',
      (await slots()) === Array.from({ length: CARS }, (_, i) => i).join(),
      await slots(),
    );
    await g.driveTo(900);
    const waiting = (await page.innerText('#c-defend')).replace(/\s+/g, ' ');
    let pressed = false;
    // próbujemy na kolejnych prostych, aż ktoś będzie dość blisko z tyłu; w 3 wyścigach na 48 nikt tak nie podjeżdża,
    // więc wtedy szukamy w następnym
    for (let m = 900, races = 1; !pressed; m += 60) {
      if (m >= 5793 * 2.5) {
        if (++races > 4) break;
        await page.evaluate(() => window.pitwall.restart());
        m = 900;
      }
      // okazja bywa dopiero po dwóch okrążeniach, więc szukamy jej bez rysowania, a rysujemy dopiero na miejscu
      m = await page.evaluate(
        ([from, last]) => {
          const game = window.pitwall;
          const { view } = game;
          game.view = null;
          let at = from;
          for (; at < last; at += 60) {
            while (game.session.race.car('prz').distance < at) game.update(1 / 60);
            game.publish();
            if (game.getSnapshot().defence.blocked === null) break;
          }
          game.view = view;
          return at;
        },
        [m, 5793 * 2.5],
      );
      await g.driveTo(m);
      if (!(await page.evaluate(() => window.pitwall.getSnapshot().defence.blocked === null))) continue;
      await page.keyboard.press('q');
      await g.frames(1);
      // prośba może czekać na miejsce, a tu chodzi o obronę, która już trwa
      pressed =
        (await page.getAttribute('#c-defend', 'aria-pressed')) === 'true' &&
        /(jeszcze|broni) \d+ s/.test(await page.innerText('#c-defend'));
    }
    const message = (await words(page, '#battle')).trim();
    const text = (await page.innerText('#c-defend')).replace(/\s+/g, ' ');
    check(
      'klawisz Q włącza obronę, przycisk pokazuje czas, a na ekranie jest komunikat',
      pressed && /(jeszcze|broni) \d+ s/.test(text) && /Bronisz|Trzymasz|na swojej linii/.test(message),
      `${waiting} / ${text} / ${message}`,
    );
    await g.shot('obrona-1366x768');
    const commands = (await g.state()).zapis.commands;
    check(
      'polecenie obrony dotyczy tylko mojego auta',
      commands.every((c) => c.type === 'defend' && c.driverId === 'prz'),
      JSON.stringify(commands),
    );
    // Q wtedy, gdy przepis nie pozwala: przycisk podaje powód i nic się nie włącza
    await page.evaluate(() => window.pitwall.restart());
    await g.frames(2);
    const blocked = await page.evaluate(() => window.pitwall.getSnapshot().defence.blocked);
    await page.keyboard.press('q');
    await g.frames(1);
    check(
      'gdy obrona jest niedozwolona, przycisk podaje powód',
      !!blocked && (await page.getAttribute('#c-defend', 'aria-pressed')) === 'false',
      String(blocked),
    );
    // cały wyścig: komunikaty o ataku i zmianie pozycji pojawiają się na ekranie
    const seen = await page.evaluate(() => {
      const p = window.pitwall;
      const view = p.view;
      p.view = null;
      p.restart();
      p.setTempo('attack');
      const texts = new Set();
      while (p.session.race.car('prz').finishTime === null) {
        p.update(1 / 60);
        // panele odświeżają się kilka razy na sekundę, tutaj co pół sekundy wyścigu
        if (p.session.race.step % 30 === 0) p.publish();
        const m = p.getSnapshot().message;
        if (m) texts.add(m.text);
      }
      // po mecie nikt niczego nie klika
      let wait = 0;
      while (p.follow === 'prz' && wait < 300) (p.update(1 / 60), wait++);
      const racing = p.session.race.cars.filter((c) => c.finishTime === null).length;
      p.view = view;
      p.update(1 / 60);
      p.publish();
      return { texts: [...texts], wait: wait / 60, racing, follow: p.follow };
    });
    check(
      'komunikaty o walce pojawiają się w wyścigu',
      seen.texts.some((t) => /Atak na|atakuje/.test(t)) && seen.texts.length > 3,
      seen.texts.join(' | '),
    );
    check(
      'po mecie kamera sama przechodzi na walczących po około 0,6 s',
      !seen.racing || (seen.follow !== 'prz' && seen.wait < 0.8),
      `${seen.wait.toFixed(2)} s, jedzie jeszcze ${seen.racing}`,
    );
    await g.shot('meta-1366x768');
    await g.finishRace();
    await g.shot('wyniki-1366x768');
    await page.evaluate(() => window.pitwall.toStartScreen());
    await g.frames(1);
    await race(page, '[data-layout=spread]');
    check(
      'luźny start daje większe odstępy',
      (await slots()) === Array.from({ length: CARS }, (_, i) => i * 3).join(),
      await slots(),
    );
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    await g.browser.close();
  },

  /** Ciągła jazda przez całe okrążenie: numery aut nie mogą się nałożyć w żadnej klatce. */
  /**
   * Etap 2B na ekranie: DRS, żółta flaga, oddawanie pozycji, karta sędziów i kary w wynikach. Kłopoty są wywołane
   * wprost w symulacji, żeby każdy panel dało się obejrzeć w kilka sekund.
   */
  async skutki() {
    await Promise.all(
      [
        [1366, 768],
        [860, 390],
        [390, 844],
      ].map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        const text = async (id) => (await words(page, id)).replace(/\s+/g, ' ').trim();
        const inRace = (body) => page.evaluate(`{ const p = window.pitwall, r = p.session.race; ${body} }`);
        const tidy = async (what) => {
          const r = await inspect(page);
          const bad = [...r.overlaps, ...r.outside, ...r.cut];
          check(`${name}: ${what}, panele się nie zasłaniają i nic nie jest ucięte`, !bad.length, bad.join('; '));
          await g.shot(`2b-${what.split(' ')[0]}-${width}x${height}`);
        };
        await race(page);
        await page.mouse.click(5, height / 2);
        await g.driveTo(300);
        check(`${name}: na 1. okrążeniu DRS jest zablokowany`, /DRS od 2\. okr\.$/i.test(await text('#drs')));

        // obrót rywala: flaga, komunikat i mapa
        await inRace(
          'r.collide({ striker: 2, struck: 3, rear: true, closing: 12, level: 3, from: 1 }, r.facts(), r.time)',
        );
        await inRace(
          "for (const x of [...r.cars]) if (x.driverId === 'var') r.lose(r.cars.indexOf(x), 'spin', 'contact', 1, 9, r.time)",
        );
        await g.frames(4, 1 / 20);
        const flag = await text('#yellow');
        check(`${name}: obrót auta zapala żółtą flagę na ekranie`, /Żółta flaga/i.test(flag), flag);
        check(`${name}: kontakt ma komunikat`, /Kontakt z VAR/.test(await text('#battle')), await text('#battle'));
        await tidy('flaga i komunikat o kontakcie');

        // pozycja do oddania: ostrzeżenie o ryzyku, klawisz W i przycisk
        await inRace(
          "r.officials.state.incidents.push({ id: r.officials.state.incidents.length, kind: 'advantage', step: r.step, time: r.time, lap: 1, corner: 'Rettifilo', sector: 1, flagSector: 0, yellow: false, cars: [], gap: null, side: null, closing: null, level: 0, facts: null, noted: true, ruling: null })",
        );
        await inRace(
          "r.officials.state.duties[2] = [{ rivalId: 'lem', until: r.time + 25, why: 'cut', incident: r.officials.state.incidents.length - 1, keep: false, refused: false }]; r.car('lem').distance = r.car('prz').distance - 30; p.publish()",
        );
        const owed = await text('#case');
        check(`${name}: karta mówi, komu oddać pozycję`, owed.includes(`Oddajesz pozycję: ${RIVAL}`), owed);
        await tidy('oddanie pozycji');
        await page.keyboard.press('w');
        await g.frames(2, 1 / 60);
        const kept = await text('#case');
        check(`${name}: W zatrzymuje pozycję i ostrzega o karze`, /Duże ryzyko kary: \+10 s/.test(kept), kept);
        await page.click('#c-keep');
        await g.frames(2, 1 / 60);
        check(`${name}: drugi raz jednak ją oddaje`, /Oddajesz pozycję/.test(await text('#case')));
        await inRace('r.officials.state.duties[2] = []');

        // decyzja sędziów
        await page.evaluate(() => {
          const p = window.pitwall;
          const view = p.view;
          p.view = null;
          for (let i = 0; i < 60 * 15 && !['penalty', 'warning', 'racing'].includes(p.card?.kind); i++)
            p.update(1 / 60);
          p.view = view;
          p.update(1 / 60);
          p.publish();
        });
        const card = await text('#case');
        check(`${name}: karta decyzji ma sekundy, powód i miejsce`, /Kara dla Ciebie: \+\d+ s .+, \S/.test(card), card);
        await tidy('karta decyzji');
        const badge = await text('#tower .me strong');
        check(`${name}: kara jest widoczna w tabeli kolejności`, /^(kara )?\+\d+/.test(badge), badge);

        // DRS w obu trybach
        const zone = await page.evaluate(() => {
          const p = window.pitwall;
          const view = p.view;
          p.view = null;
          p.start({ laps: 3 });
          p.setTempo('normal');
          let n = 0;
          while (!p.session.race.car('prz').drs && n++ < 60 * 200) p.update(1 / 60);
          p.view = view;
          for (let i = 0; i < 25; i++) p.update(1 / 60);
          p.publish();
          return { lap: p.session.race.car('prz').lap, open: p.view.cars.get('prz').model.open };
        });
        const open_ = await text('#drs');
        check(
          `${name}: DRS otwiera się sam najwcześniej na 2. okrążeniu, a klapa na modelu jest podniesiona`,
          zone.lap >= 2 && /DRS aktywny( 0,\d{3} s)?$/i.test(open_) && zone.open > 0.9,
          `okrążenie ${zone.lap}, ${open_}, klapa ${zone.open.toFixed(2)}`,
        );
        await tidy('DRS otwarty');
        await page.evaluate(() => window.pitwall.setDrsMode('manual'));
        await g.frames(2, 1 / 60);
        check(`${name}: w trybie ręcznym jest przycisk DRS`, await page.isVisible('#c-drs'));
        await tidy('przycisk DRS');
        await inRace('window.before = r.log.length');
        await page.keyboard.press('d');
        await g.frames(1, 1 / 60);
        const sent = await page.evaluate(() => window.pitwall.session.race.log.slice(window.before));
        check(
          `${name}: klawisz D wysyła polecenie DRS`,
          sent.length === 1 && sent[0].drs === 'press',
          JSON.stringify(sent),
        );
        await page.evaluate(() => window.pitwall.setDrsMode('auto'));

        // wyniki z karą i powodem
        await inRace(
          'r.collide({ striker: 2, struck: 1, rear: true, closing: 12, level: 3, from: 1 }, r.facts(), r.time)',
        );
        await g.finishRace();
        const table = await text('#results table');
        const why = await text('.verdicts');
        check(
          `${name}: wyniki mają kontakty i kary, a pod tabelą powód i przepis`,
          /Kary/i.test(table) && /\+\d+ s/.test(table) && /KARA-\d+, art\./.test(why),
          why,
        );
        await g.shot(`2b-wyniki-${width}x${height}`);
        const sum = await page.evaluate(() => {
          const rows = window.pitwall.getSnapshot().rows;
          return rows.every((x, i) => !i || x.finishTime >= rows[i - 1].finishTime);
        });
        check(`${name}: kolejność w wynikach zgadza się z czasem po karach`, sum);

        // wyścig bez DRS i ze słabym odbiciem, wybrany na ekranie startowym
        await page.evaluate(() => window.pitwall.toStartScreen());
        await g.frames(1);
        await tab(page, 'gp');
        await page.click('.gpo summary');
        await page.selectOption('#pick-drs', 'off');
        await page.selectOption('#pick-contacts', 'light');
        await page.click('.choose');
        await page.click('.go');
        await g.frames(1);
        const config = (await g.state()).zapis.config;
        /** Oznaczenia DRS są osobną grupą, reszta tablic zostaje bez zmian. */
        const signs = () =>
          page.evaluate(() => {
            const { drs, group } = window.pitwall.view.trackside;
            const marks = Object.values(drs).reduce((sum, part) => sum + part.children.length, 0);
            return { drs: marks, all: group.children.length };
          });
        const without = await signs();
        check(
          `${name}: wybór zasad działa`,
          config.drs === 'off' && config.contacts === 'light' && /wyłączony/i.test(await text('#drs')),
          await text('#drs'),
        );
        await tidy('Wyłączony DRS');
        await page.evaluate(() => window.pitwall.start({ drs: 'on' }));
        const withDrs = await signs();
        check(
          `${name}: bez DRS na torze zostają same tablice odległości`,
          without.drs === 0 && withDrs.drs > 0 && without.all > 0 && without.all === withDrs.all,
          `${JSON.stringify(without)} / ${JSON.stringify(withDrs)}`,
        );
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  async podpisy() {
    const g = await open({ width: 860, height: 390 });
    await race(g.page);
    for (const [name, zoom] of [
      ['bolid', 1],
      ['bolid, oddalony', 4],
      ['cały tor', 1],
    ]) {
      const r = await g.page.evaluate(
        ([name, zoom]) => {
          const p = window.pitwall;
          p.view.renderer.render = () => {};
          p.restart();
          p.setTempo('attack');
          p.view.rig.setShot(name === 'cały tor' ? 'full' : 'own');
          p.view.rig.zoom.own = zoom;
          const far = document.querySelector('#tags').classList;
          const tags = [...document.querySelectorAll('.tag')];
          let frames = 0;
          let bad = 0;
          let worst = 0;
          while (p.session.race.car('prz').distance < 5793) {
            p.update(1 / 30);
            if (++frames % 3 || frames < 60) continue;
            const b = tags
              .filter((e) => !e.hidden)
              .map((e) => (far.contains('far') ? e.querySelector('b') : e).getBoundingClientRect());
            b.forEach((x, i) =>
              b.slice(i + 1).forEach((y) => {
                const d = Math.min(x.right - y.left, y.right - x.left, x.bottom - y.top, y.bottom - x.top);
                if (d > 0.5) bad++;
                worst = Math.max(worst, d);
              }),
            );
          }
          return { frames, bad, worst };
        },
        [name, zoom],
      );
      check(
        `${name}: numery aut nie nakładają się przez całe okrążenie`,
        r.bad === 0,
        `${r.frames} klatek, nałożeń ${r.bad}, największe ${r.worst.toFixed(1)} px`,
      );
    }
    await g.browser.close();
  },

  async restarty() {
    const g = await open({ width: 860, height: 390 });
    const { page } = g;
    // każdy wyścig losuje ziarno, od którego zależą też blokady kół: tu wszystkie trzy mają mieć to samo
    await page.evaluate(() => (Math.random = () => 0.5));
    await race(page);
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const fresh = await g.state();
      await g.driveTo(1500);
      await page.keyboard.press('3');
      await g.frames(1);
      const mid = await g.state();
      await g.driveTo(5793 * 3);
      await g.finishRace();
      const table = (await page.innerText('#results table')).split('\n').length;
      const end = await g.state();
      const tags = await page.evaluate(() => document.querySelectorAll('.tag').length);
      runs.push({
        clean:
          fresh.zapis.step === 0 &&
          !fresh.zapis.commands.length &&
          fresh.auta.every((a) => !a.czasy.length && a.meta === null && a.tempo === 'normal' && a.predkoscKmh === 0),
        commands: mid.zapis.commands.length,
        times: JSON.stringify(end.auta.map((a) => a.meta)),
        table,
        tags,
      });
      await page.click('#results .go');
    }
    check(
      'każdy z trzech restartów zaczyna od czystego stanu',
      runs.every((r) => r.clean),
    );
    check(
      'jedno naciśnięcie klawisza to jedno polecenie, także po restartach',
      runs.every((r) => r.commands === 1),
      runs.map((r) => r.commands).join(),
    );
    check(
      'trzy wyścigi z tym samym poleceniem mają identyczne czasy',
      new Set(runs.map((r) => r.times)).size === 1,
      runs[0].times,
    );
    check(
      'nie przybywa aut ani podpisów',
      // po jednym na auto i zawsze jeden, zwykle ukryty podpis Safety Cara
      runs.every((r) => r.tags === CARS + 1),
      runs.map((r) => r.tags).join(),
    );
    // wykonujemy kilka klatek tak jak przeglądarka: druga pętla dałaby dwa wywołania na klatkę
    const loops = await page.evaluate(() => {
      const g = window.pitwall;
      const perFrame = [];
      for (let i = 0; i < 6; i++) {
        const queue = window.rafQueue.splice(0).filter((fn) => fn === g.frame);
        perFrame.push(queue.length);
        queue.forEach((fn) => fn(performance.now() + i * 16));
      }
      return perFrame;
    });
    check(
      'po restartach działa dokładnie jedna pętla rysowania',
      loops.every((n) => n === 1),
      `pętli w kolejnych klatkach: ${loops.join(', ')}`,
    );
    const rate = await page.evaluate(() => {
      const g = window.pitwall;
      g.setRate(4);
      const badge = !!g.getSnapshot() && g.getSnapshot().rate;
      g.restart();
      const from = g.session.race.step;
      for (let i = 0; i < 60; i++) g.update(1 / 60);
      return [badge, g.session.race.step - from];
    });
    check(
      'restart przywraca zwykły czas po przyspieszeniu ×4',
      rate[0] === 4 && rate[1] === 60,
      `${rate[1]} kroków w 1 s`,
    );
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    await g.browser.close();
  },

  async wyscig() {
    await Promise.all(
      [3, 5, 10].map(async (laps) => {
        const g = await open({ width: 860, height: 390 });
        const { page } = g;
        const table = () => page.$$eval('#results tbody tr', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
        await race(page, `[data-laps="${laps}"]`, '[data-layout=spread]');
        let early, bar, racing;
        for (let race = 0; race < 6; race++) {
          // gracz jedzie normalnie i staje, gdy trzeba
          if (laps === 10) {
            await g.driveTo(5793 * 4.3);
            await page.keyboard.press('b');
          }
          await g.driveTo(5793 * laps - 60);
          early = await page.$('#results, #watching');
          await g.driveTo(5793 * laps);
          bar = (await page.innerText('#watching')).replace(/\s+/g, ' ');
          racing = (await g.state()).auta.filter((a) => a.meta === null).length;
          if (racing > 0) break;
          // gracz był ostatni: nie ma kogo oglądać, tabela otwiera się sama, a dalsze próby potrzebują nowego wyścigu
          const soon = await g.finishRace();
          const whole = await table();
          // ostatni na mecie jest P4, chyba że ktoś przed nim ma karę czasową: wtedy spada za niego w tabeli.
          // Kto minął metę mniej niż pół sekundy po graczu, też nie zostawia czasu na oglądanie
          const place = +(await page.innerText('#results tbody tr.me td:first-child'));
          const gap = (row) => +(/\+(\d+,\d+) s/.exec(row)?.[1] ?? '0').replace(',', '.');
          const lower = whole.slice(place);
          check(
            `${laps} okrążeń: gdy gracz mija metę ostatni, pełna tabela otwiera się sama`,
            !early &&
              bar.includes(`Meta: P${place}`) &&
              lower.every((r) => /\+\d+ s/.test(r) || gap(r) - gap(whole[place - 1]) < 0.5) &&
              /Wszyscy na mecie/.test(bar) &&
              soon < 3 &&
              whole.length === CARS &&
              !whole.some((r) => /jedzie/.test(r)),
            `${bar}, po ${soon.toFixed(1)} s, niżej: ${lower.join(' | ') || 'nikt'}`,
          );
          await page.click('#results .go');
        }
        check(
          `${laps} okrążeń: zaraz po mecie jest pasek z wynikiem i informacją, kto jedzie, a tabela czeka`,
          !early &&
            /Meta: P\d/.test(bar) &&
            racing > 0 &&
            /Na torze jeszcze: \S/.test(bar) &&
            !(await page.$('#results')),
          bar,
        );
        await page.click('#watching .primary');
        const partial = await table();
        check(
          `${laps} okrążeń: tabelę można otworzyć od razu, a jadący kierowca ma napis „jedzie”`,
          partial.length === CARS &&
            partial.filter((r) => /jedzie/.test(r)).length === racing &&
            /jedzie/.test(partial.at(-1)),
          partial.at(-1),
        );
        await page.click('text=Obserwuj końcówkę');
        const last = (await g.state()).auta.filter((a) => a.meta === null).map((a) => a.kierowca);
        const watched = (await g.state(), await page.evaluate(() => window.pitwall.getSnapshot().follow));
        const waited = await g.finishRace();
        const final = await g.state();
        const rows = await table();
        const places = rows.map((r) => /^\d+/.exec(r)?.[0]).join('');
        check(
          `${laps} okrążeń: kamera pokazuje ostatniego kierowcę, a po nim tabela otwiera się sama`,
          // dziesięć aut mija metę dłużej niż pięć
          last.includes(watched) && waited < 30,
          `po ${waited.toFixed(1)} s`,
        );
        check(
          `${laps} okrążeń: wszyscy na mecie, każdy na innym miejscu, każdy dokładnie ${laps} okrążeń`,
          rows.length === CARS &&
            places === '12345678910' &&
            !rows.some((r) => /jedzie/.test(r)) &&
            final.auta.every((a) => a.meta !== null && a.czasy.length === laps) &&
            new Set(final.auta.map((a) => a.meta)).size === CARS,
          rows.join(' | '),
        );
        await page.evaluate(() => {
          const p = window.pitwall;
          const view = p.view;
          p.view = null;
          for (let i = 0; i < 60; i++) p.update(1);
          p.view = view;
          p.update(0);
          p.publish();
        });
        const later = await g.state();
        check(
          `${laps} okrążeń: wyniki nie zmieniają się przez kolejną minutę, a symulacja się zatrzymuje`,
          JSON.stringify(await table()) === JSON.stringify(rows) &&
            JSON.stringify(later.auta.map((a) => [a.meta, a.czasy])) ===
              JSON.stringify(final.auta.map((a) => [a.meta, a.czasy])) &&
            later.auta.every((a) => a.predkoscKmh === 0) &&
            (await page.evaluate(() => window.pitwall.session.race.over)),
        );
        check(`${laps} okrążeń: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  async zegar() {
    const g = await open({ width: 640, height: 360, manual: false });
    await g.page.evaluate(() => {
      const p = window.pitwall;
      const { update, view } = p;
      const seen = (window.startowe = { times: [], dist: [] });
      p.update = function (seconds) {
        try {
          update.call(this, seconds);
        } finally {
          if (p.screen === 'race' && !p.building) {
            seen.times.push(seconds);
            seen.dist.push(view.rig.state.dist);
          }
        }
      };
    });
    await race(g.page);
    await g.page.waitForFunction(() => window.startowe.times.length >= 6, null, { polling: 100, timeout: 60000 });
    const first = await g.page.evaluate(() => {
      delete window.pitwall.update;
      return window.startowe;
    });
    check(
      'po wczytaniu toru czas nie cofa się, a kamera nie skacze na bolid',
      first.times.every((t) => t >= 0) && first.dist.every((d) => d > 40),
      `klatki ${first.times
        .slice(0, 4)
        .map((t) => (t * 1000).toFixed(0))} ms, kamera ${first.dist.slice(0, 4).map((d) => d.toFixed(0))} m`,
    );
    check('dźwięk nie przerywa klatek po starcie', g.errors.length === 0, g.errors[0]);
    const read = () => g.page.evaluate(() => [performance.now(), window.pitwall.session.race.step]);
    const [t0, s0] = await read();
    await g.page.waitForTimeout(20000);
    const [t1, s1] = await read();
    const rate = (s1 - s0) / ((t1 - t0) / 1000);
    // jedna zła liczba w obliczeniach kamery albo bolidu zostaje do końca wyścigu i auta znikają z obrazu
    const broken = await g.page.evaluate(() => {
      const { view } = window.pitwall;
      let all = 0;
      let bad = 0;
      view.scene.traverse((o) => {
        all++;
        if (!o.matrixWorld.elements.every(Number.isFinite)) bad++;
      });
      const lens = [view.camera.matrixWorld, view.camera.projectionMatrix].every((m) =>
        m.elements.every(Number.isFinite),
      );
      return { all, bad, lens };
    });
    check(
      'po 20 sekundach wyścigu położenia bolidów, toru i kamery są poprawnymi liczbami',
      broken.all > 50 && broken.bad === 0 && broken.lens,
      `${broken.all} elementów, złych ${broken.bad}`,
    );
    const fps = await g.page.evaluate(() => window.pitwall.getSnapshot().fps);
    check(
      'wyścig biegnie w czasie rzeczywistym mimo wolnego obrazu',
      Math.abs(rate - 60) < 3,
      `${rate.toFixed(1)} kroku/s przy ${fps.toFixed(1)} FPS (grafika liczona przez procesor)`,
    );
    const saving = await g.page.evaluate(() => {
      const p = window.pitwall;
      const { view } = p;
      const now = () =>
        `${view.fluency.decor ? 'ozdoby' : 'bez ozdób'}, ${view.fluency.blur ? 'rozmycie' : 'bez rozmycia'}, skala ${view.fluency.scale.toFixed(2)}`;
      p.setQuality('medium');
      view.fluency.reset();
      view.streak = 1;
      p.frames = [];
      const feed = (ms, n) => {
        for (let k = 0; k < n; k++) p.measure(ms);
        return now();
      };
      return [
        ...[feed(900, 4), feed(7, 400), feed(30, 130), feed(30, 130), feed(30, 130)],
        ...[feed(7, 900), feed(7, 900), feed(7, 900)],
      ];
    });
    check(
      'długie klatki przy wczytywaniu nie pogarszają obrazu, brak płynności najpierw zabiera ozdoby, potem rozmycie, a na końcu ostrość, i wszystko wraca',
      saving.join(' / ') ===
        [
          'ozdoby, rozmycie, skala 1.00',
          'ozdoby, rozmycie, skala 1.00',
          'bez ozdób, rozmycie, skala 1.00',
          'bez ozdób, bez rozmycia, skala 1.00',
          'bez ozdób, bez rozmycia, skala 0.82',
          'bez ozdób, bez rozmycia, skala 1.00',
          'bez ozdób, rozmycie, skala 1.00',
          'ozdoby, rozmycie, skala 1.00',
        ].join(' / '),
      saving.join(' / '),
    );
    const gap = await g.page.evaluate(() => {
      const p = window.pitwall;
      const view = p.view;
      p.view = null;
      p.start({ laps: 10 });
      const slices = [];
      let longest = 0;
      while (p.session.race.step < 36000 && slices.length < 40) {
        const from = p.session.race.step;
        const t = performance.now();
        p.update(slices.length ? 0 : 600);
        longest = Math.max(longest, performance.now() - t);
        slices.push(p.session.race.step - from);
      }
      p.view = view;
      return { frames: slices.length, most: Math.max(...slices), step: p.session.race.step, longest };
    });
    check(
      'po 10 minutach w ukrytej karcie wyścig nadrabia czas w porcjach',
      gap.step === 36000 && gap.most === 1800,
      `${gap.frames} klatek, najdłuższa ${gap.longest.toFixed(0)} ms`,
    );
    const hashes = await g.page.evaluate(() =>
      [30, 60, 120].map((fps) => {
        const p = window.pitwall;
        const view = p.view;
        p.view = null;
        // to samo ziarno w każdym z trzech wyścigów
        const { random } = Math;
        Math.random = () => 0.5;
        p.restart();
        Math.random = random;
        while (p.session.race.step < 7200) p.update(1 / fps);
        const h = JSON.parse(p.diagnosticsText()).zapis;
        p.view = view;
        return `${h.step}:${h.hash}`;
      }),
    );
    check(
      '30, 60 i 120 klatek na sekundę: ten sam stan po 7200 krokach',
      new Set(hashes).size === 1,
      hashes.join(', '),
    );
    await g.browser.close();
  },

  async radio() {
    for (const [name, width, height] of [
      ['komputer', 1366, 768],
      ['telefon', 390, 844],
      ['telefon-poziomo', 844, 390],
    ]) {
      const g = await open({ width, height });
      const { page } = g;
      const line = () => page.evaluate(() => document.querySelector('#radio')?.innerText.replace(/\s+/g, ' ') ?? '');
      const spoken = () => page.evaluate(() => window.said.splice(0));
      await page.mouse.click(5, 5);
      await page.evaluate(() => {
        const { sound } = window.pitwall;
        window.said = [];
        const say = sound.mixer.say.bind(sound.mixer);
        sound.mixer.say = (clip) => (window.said.push(clip.duration), say(clip));
        window.pitwall.start({ laps: 3 });
      });
      await built(page);
      await g.frames(4);
      await page.waitForTimeout(150);
      check(`${name}: inżynier sprawdza radio, a jego słowa widać pod światłami`, /jak mnie/i.test(await line()));
      check(`${name}: nagranie naprawdę gra`, (await spoken()).length === 1);
      const early = await inspect(page);
      check(`${name}: napis radia niczego nie zasłania przed startem`, !early.overlaps.length, early.overlaps.join());
      await g.shot(`radio-start-${name}`);

      // rewanż w połowie zdania: stare zdanie znika, a próba radia się nie powtarza
      await page.evaluate(() => window.pitwall.restart());
      await g.frames(3);
      check(`${name}: po rewanżu nie ma drugiej próby radia`, !/jak mnie/i.test(await line()), await line());

      await g.driveTo(900);
      await page.evaluate(() => {
        const { radio } = window.pitwall;
        radio.reset();
        const f = { ...window.pitwall.radioNow(), yellow: true };
        radio.update({ ...f, yellow: false }, 0.02);
        radio.update(f, 0.02);
        radio.update(f, 0.02);
        window.pitwall.publish();
      });
      await page.waitForTimeout(50);
      check(
        `${name}: żółta flaga od razu daje ostrzeżenie`,
        (await line()).includes('zakaz wyprzedzania'),
        await line(),
      );
      // najdłuższe zdania muszą się zmieścić tak samo jak krótkie
      const longest = Object.values(LINES).reduce((a, b) => (b.text.length > a.length ? b.text : a), '');
      await page.evaluate((text) => {
        window.pitwall.radio.caption = { who: 'engineer', text };
        window.pitwall.publish();
      }, longest);
      await page.waitForTimeout(50);
      const race = await inspect(page);
      check(`${name}: w wyścigu napis radia niczego nie zasłania`, !race.overlaps.length, race.overlaps.join());
      check(`${name}: napis mieści się na ekranie`, !race.outside.length, race.outside.join());
      await g.shot(`radio-wyscig-${name}`);

      await page.evaluate(() => window.pitwall.setSound({ profile: 'v10', on: true }));
      await page.click('#cams button[aria-label="Szybkie ustawienia"]');
      await page.locator('#menu select').nth(0).selectOption('v6');
      await page.locator('#menu select').nth(1).selectOption('full');
      await g.frames(3, 0.05);
      // własny silnik ma najwyżej sześć najbliższych aut (FULL_VOICES), resztę słychać razem
      const chosen = await page.evaluate(() => {
        const { sound, radio } = window.pitwall;
        const saved = JSON.parse(localStorage.getItem('pitwall-dzwiek'));
        return [saved.profile, saved.talk, radio.mode, sound.mixer.profile.turbo, sound.mixer.voices.size].join();
      });
      check(`${name}: wybór silnika i rozmów działa od razu i się zapisuje`, chosen === 'v6,full,full,1,6', chosen);
      check(`${name}: menu ma siedem suwaków`, (await page.locator('#menu input[type=range]').count()) === 7);
      await g.shot(`radio-menu-${name}`);

      if (name === 'komputer') {
        // bez internetu: każda kwestia jest w grze, dekoduje się i trwa tyle, ile mówi katalog
        await page.context().setOffline(true);
        const bad = await page.evaluate(async (lines) => {
          const { sound } = window.pitwall;
          const wrong = [];
          let done = () => undefined;
          sound.mixer.say = (clip) => done(clip.duration);
          for (const [id, { seconds }] of Object.entries(lines)) {
            const heard = await new Promise((ready) => {
              done = ready;
              setTimeout(() => ready(0), 3000);
              sound.say(id);
            });
            if (Math.abs(heard - seconds) > 0.15) wrong.push(`${id} ${heard.toFixed(2)} zamiast ${seconds}`);
          }
          return wrong;
        }, LINES);
        check(`bez internetu gra wszystkie ${Object.keys(LINES).length} kwestii`, !bad.length, bad.slice(0, 5).join());
        await page.context().setOffline(false);
        await page.locator('#menu select').nth(1).selectOption('captions');
        const silent = await page.evaluate(() => {
          const { radio, sound } = window.pitwall;
          let played = 0;
          sound.mixer.say = () => played++;
          radio.reset();
          const f = { ...window.pitwall.radioNow(), yellow: true, finished: false };
          radio.update({ ...f, yellow: false }, 0.02);
          radio.update(f, 0.02);
          radio.update(f, 0.02);
          return new Promise((done) => setTimeout(() => done([radio.mode, played, !!radio.caption].join()), 200));
        });
        check('„Same napisy”: napis jest, a głosu nie ma', silent === 'captions,0,true', silent);
      }
      await page.evaluate(() => window.pitwall.toStartScreen());
      await g.frames(1);
      check(`${name}: po wyjściu z wyścigu radio milknie`, (await line()) === '');
      check(`${name}: brak błędów w konsoli`, g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
      await g.browser.close();
    }
  },

  async dzwiek() {
    const g = await open({ width: 1366, height: 768 });
    const { page } = g;
    const audio = () =>
      page.evaluate(async () => {
        const { sound } = window.pitwall;
        if (!sound.ctx) return { state: 'brak', level: 0, recordings: false };
        const meter = (window.meter ??= sound.ctx.createAnalyser());
        meter.fftSize = 8192;
        sound.mixer.master.connect(meter);
        await new Promise((done) => setTimeout(done, 700));
        const data = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(data);
        const level = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
        return { state: sound.ctx.state, level, recordings: !!sound.surroundings };
      });
    const play = async (n) => {
      for (let i = 0; i < n; i++) {
        await g.frames(1, 1 / 60);
        await page.waitForTimeout(15);
      }
    };
    // porównujemy silniki, więc inżynier w tej próbie milczy i pokazuje same napisy
    await page.evaluate(() => window.pitwall.setSound({ talk: 'captions' }));
    // gość w pokoju wchodzi do wyścigu bez własnego kliknięcia, dlatego podpowiedź jest właśnie tam
    await page.evaluate(() => window.pitwall.start({ laps: 3 }));
    await built(page);
    await g.frames(1);
    check('przed pierwszym kliknięciem gra mówi, jak włączyć dźwięk', await page.isVisible('#soundhint'));
    check('przed kliknięciem dźwięk nie próbuje grać', (await audio()).state === 'brak');
    await page.mouse.click(5, 5);
    await page.waitForFunction(() => window.pitwall.sound.surroundings, null, { polling: 100, timeout: 10000 });
    await play(20);
    const menu = await audio();
    check(
      'po kliknięciu słychać otoczenie i silniki, a nagrania się wczytały',
      menu.level > 0.002,
      JSON.stringify(menu),
    );
    check('podpowiedź znika', !(await page.isVisible('#soundhint')));
    await page.evaluate(() => window.pitwall.toStartScreen());
    await play(10);
    await g.shot('dzwiek-start');

    await page.evaluate(() => window.pitwall.start({ laps: 3 }));
    await built(page);
    await g.driveTo(700);
    await play(30);
    const race = await audio();
    check('w wyścigu słychać silnik głośniej niż na ekranie startowym', race.level > menu.level, race.level.toFixed(3));
    await page.keyboard.press('g');
    await play(5);
    const muted = await audio();
    check('klawisz G wycisza wszystko', muted.level < 0.0005, muted.level.toFixed(5));
    await page.keyboard.press('g');
    await play(5);
    check('drugi raz G przywraca dźwięk', (await audio()).level > 0.002);

    // ten sam wyścig i te same polecenia, raz z dźwiękiem, raz bez niego
    const run = (on) =>
      page.evaluate((on) => {
        const g = window.pitwall;
        g.setSound({ on });
        const { random } = Math;
        Math.random = () => 0.5;
        g.start({ laps: 3 });
        Math.random = random;
        const view = g.view;
        g.view = null;
        const orders = { 900: 'attack', 2400: 'save', 4000: 'defend', 5200: 'normal', 7000: 'defend' };
        while (g.session.race.step < 9000) {
          const order = orders[g.session.race.step];
          if (order === 'defend') g.defend();
          else if (order) g.setTempo(order);
          g.update(1 / 60);
        }
        g.view = view;
        const { race } = g.session;
        return JSON.stringify([race.step, race.cars, race.events]);
      }, on);
    const [loud, silent] = [await run(true), await run(false)];
    check('dźwięk nie zmienia wyścigu', loud === silent, `${loud.length} znaków stanu`);
    await page.evaluate(() => window.pitwall.setSound({ on: true }));

    await page.evaluate(() => window.pitwall.setSound({ volume: 0.25, engines: 0.4 }));
    await page.waitForTimeout(3000);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#start'), null, { polling: 200, timeout: 90000 });
    const kept = await page.evaluate(() => window.pitwall.sound.settings);
    const stored = await page.evaluate(() => localStorage.getItem('pitwall-dzwiek'));
    check(
      'ustawienia głośności zostają po odświeżeniu',
      kept.volume === 0.25 && kept.engines === 0.4 && kept.on,
      `w grze ${kept.volume}, w pamięci przeglądarki ${stored?.slice(0, 40)}`,
    );
    await tab(page, 'ustawienia');
    const input = page.locator('#s-volume');
    await input.focus();
    await page.keyboard.press('ArrowRight');
    const moved = await page.evaluate(() => window.pitwall.sound.settings.volume);
    check('suwak w ustawieniach zmienia głośność', Math.abs(moved - 0.3) < 0.001, String(moved));
    check('brak błędów w konsoli', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
    await g.browser.close();
  },

  /** Wybór wyglądu bolidu: menu, własny obrazek, zapis, lekki model z daleka i powrót po utracie karty graficznej. */
  async wyglad() {
    await Promise.all(
      sizesOf('1366x768,390x844').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('pitwall-wyglad')));
        const view = (body) => page.evaluate(`(() => { const p = window.pitwall, v = p.view; ${body} })()`);
        await small(page);
        await tab(page, 'garaz');
        await g.frames(20);
        const alone = await view(
          "return [[...v.cars.values()].filter((c) => c.model.g.parent === v.studio.scene).length, v.cars.get('prz').model.g.visible, document.querySelector('#tags').className, v.detail]",
        );
        check(
          `${name}: menu wyglądu pokazuje sam mój bolid z bliska`,
          alone.join() === '1,true,off,race',
          alone.join(),
        );
        const wide = await page.evaluate(() => {
          const e = document.querySelector('#start');
          return e.scrollWidth > e.clientWidth + 1;
        });
        check(`${name}: menu wyglądu mieści się na szerokość`, !wide);
        await g.shot(`wyglad-menu-${width}x${height}`);

        await page.click('.pat button >> nth=3');
        await page.fill('.sw input >> nth=0', '#1144cc');
        await page.fill('.sw input >> nth=3', '#00ff88');
        await page.click('.sponsors summary');
        await page.click('#sponsor-boki');
        await page.fill('#sponsor-boki', '');
        // litery są też skrótami gry: M, H, G, Q i cyfry
        await page.keyboard.type('Hamulce MG 123 i za długie');
        await g.frames(25);
        const typed = await page.evaluate(() => {
          const s = window.pitwall.getSnapshot();
          return [
            document.querySelector('#sponsor-boki').value,
            s.shot,
            !!document.querySelector('.showhud'),
            s.people.prz.look.c1,
          ];
        });
        check(
          `${name}: wzór, kolory i napis działają, a pisanie nie uruchamia skrótów`,
          typed[0] === 'Hamulce MG 123 i' && typed[1] === 'own' && !typed[2] && typed[3] === '#1144cc',
          typed.join(' | '),
        );
        const side = await view('return v.showroom.now.turn');
        check(`${name}: kamera sama staje przy wybranym miejscu`, Math.cos(side - 1.45) > 0.998, side.toFixed(2));
        await g.shot(`wyglad-napis-${width}x${height}`);

        // obrazek z przezroczystym tłem, większy niż wolno wysłać, więc gra musi go zmniejszyć
        const picture = await page.evaluate(() => {
          const c = document.createElement('canvas');
          [c.width, c.height] = [1600, 900];
          const x = c.getContext('2d');
          x.fillStyle = '#ffcc00';
          x.beginPath();
          x.arc(800, 450, 300, 0, 7);
          x.fill();
          x.fillStyle = '#c00000';
          x.fillRect(560, 400, 480, 100);
          return c.toDataURL('image/png').split(',')[1];
        });
        const file = { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(picture, 'base64') };
        await page.setInputFiles('[data-place=pokrywa] input[type=file]', file);
        await page.waitForSelector('[data-place=pokrywa] img');
        await page.waitForTimeout(300);
        await g.frames(25);
        const size = await page.$eval('[data-place=pokrywa] img', (i) => [i.naturalWidth, i.naturalHeight]);
        check(
          `${name}: obrazek z pliku trafia na bolid, przycięty do treści i zmniejszony`,
          size.every((v) => v > 90 && v <= 512) && Math.abs(size[0] - size[1]) < 4,
          size.join('×'),
        );
        await g.shot(`wyglad-obrazek-${width}x${height}`);
        // wklejenie i upuszczenie
        const give = (place, event, kind, body) =>
          page.evaluate(
            ([place, event, kind, body]) => {
              const data = new DataTransfer();
              data.items.add(new File([Uint8Array.from(atob(body), (c) => c.charCodeAt(0))], 'a', { type: kind }));
              const e =
                event === 'paste'
                  ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
                  : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true });
              document.querySelector(`[data-place=${place}] label`).dispatchEvent(e);
            },
            [place, event, kind, body],
          );
        await give('tyl', 'paste', 'image/png', picture);
        await page.waitForSelector('[data-place=tyl] img');
        await give('nos', 'drop', 'image/png', picture);
        await page.waitForSelector('[data-place=nos] img');
        await give('przod', 'drop', 'text/plain', btoa('to nie jest obrazek'));
        await page.waitForSelector('[data-place=przod] em');
        const problem = await page.innerText('[data-place=przod] em');
        check(
          `${name}: wklejanie i upuszczanie działa, a zły plik daje komunikat`,
          /nie da się wczytać/.test(problem),
          problem,
        );
        await page.click('[data-place=nos] button:nth-of-type(2)');
        check(`${name}: przed zapisem wygląd jest tylko w garażu`, (await saved()) === null);
        await page.click('.keep');
        const kept = await saved();
        check(
          `${name}: wygląd jest zapisany w przeglądarce`,
          Object.keys(kept.sponsors).sort().join() === 'boki,plytkiTyl,pokrywa,tyl' && kept.p === 'waves',
          Object.keys(kept.sponsors).join(),
        );

        if (width > 800) {
          const before = await view('return v.showroom.want.turn');
          await page.mouse.move(300, 400);
          await page.mouse.down();
          await page.mouse.move(400, 400, { steps: 4 });
          await page.mouse.up();
          await page.mouse.move(500, 400);
          const after = await view('return v.showroom.want.turn');
          check(
            `${name}: przeciągnięcie obraca bolid tylko z wciśniętym przyciskiem`,
            Math.abs(after - before - 0.8) < 0.01,
            (after - before).toFixed(2),
          );
          const dist = () => view('return v.showroom.want.dist');
          const from = await dist();
          await page.mouse.wheel(0, 300);
          await page.waitForTimeout(200);
          check(`${name}: kółko oddala bolid`, (await dist()) > from);
        }

        const errors = g.errors.filter((e) => !/CONTEXT_LOST|Context Lost/i.test(e));
        check(`${name}: bez błędów w konsoli`, !errors.length, errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Bolid w wyścigu: zapisany wygląd, utrata karty graficznej, lekki model z daleka i powrót do barw drużyny. */
  async model() {
    await Promise.all(
      sizesOf('1366x768,390x844').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('pitwall-wyglad')));
        const view = (body) => page.evaluate(`(() => { const p = window.pitwall, v = p.view; ${body} })()`);
        await small(page);
        await view(
          `const x = document.createElement('canvas'); x.width = 200; x.height = 100; x.getContext('2d').fillRect(9, 9, 150, 60);
           const { look } = p.getSnapshot().people.prz;
           p.setLook({ ...look, p: 'split', c1: '#1144cc', c2: '#ffffff', sponsors: { pokrywa: { image: x.toDataURL() } } })`,
        );
        await tab(page, 'garaz');
        await page.waitForTimeout(300);
        // utrata karty graficznej, na przykład po uśpieniu laptopa
        const row = () =>
          view(`p.update(1 / 60);
            const gl = v.renderer.getContext(), k = v.renderer.getPixelRatio(), f = v.free;
            const n = Math.floor(f.w * k), b = new Uint8Array(4 * n);
            gl.readPixels(f.x * k, (v.size.h - f.y - f.h * 0.5) * k, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
            return [...b]`);
        await g.frames(20);
        const painted = await row();
        await view(
          "window.lost = v.renderer.getContext().getExtension('WEBGL_lose_context'); window.lost.loseContext()",
        );
        await page.waitForTimeout(300);
        await view('window.lost.restoreContext()');
        await page.waitForTimeout(500);
        await g.frames(2);
        const again = await row();
        const off = painted.reduce((sum, v, i) => sum + Math.abs(v - again[i]), 0) / painted.length;
        const blue = again.filter((v, i) => i % 4 === 2 && v > again[i - 2] + 50).length;
        check(
          `${name}: po utracie karty graficznej bolid wygląda tak samo`,
          off < 3 && blue > 2,
          `średnia różnica ${off.toFixed(2)} z 255, niebieskich punktów ${blue}`,
        );
        await g.shot(`wyglad-po-utracie-${width}x${height}`);

        await page.click('.nx a');
        await race(page);
        await g.frames(3);
        check(
          `${name}: po wyjściu z garażu w wyścigu są wszystkie bolidy i podpisy`,
          await view(
            "return !p.getSnapshot().showroom && [...v.cars.values()].every((c) => c.model.g.visible) && !document.querySelector('#tags').classList.contains('off')",
          ),
        );
        // osobna karta bez skryptów testu: Chromium gubi zapis pliku z dysku, gdy skrypt testu dotknie go przy wczytaniu
        const clean = await g.browser.newPage({ viewport: { width: 320, height: 240 } });
        const ready = () => clean.waitForFunction(() => window.pitwall?.view, null, { polling: 200, timeout: 90000 });
        await clean.goto(PAGE);
        await ready();
        await clean.evaluate((look) => window.pitwall.setLook(look), await saved());
        await clean.waitForTimeout(500);
        await clean.reload();
        await ready();
        const back = await clean.evaluate(() => window.pitwall.getSnapshot().people);
        await clean.close();
        check(
          `${name}: po odświeżeniu strony wygląd zostaje, a rywale mają swoje barwy`,
          back.prz.look.c1 === '#1144cc' && !!back.prz.look.sponsors.pokrywa?.image && back.lem.look.c1 !== '#1144cc',
        );
        await g.driveTo(700);
        // duży HUD ma godło w barwach zespołu, a mały pasek w tym kolorze
        const color = await page.$eval('#tower .me', (me) => {
          const style = getComputedStyle(me.querySelector('.emb') ?? me.querySelector('i'));
          return style.getPropertyValue('--tc') || style.backgroundColor;
        });
        check(`${name}: tabela kolejności ma mój kolor`, ['#1144cc', 'rgb(17, 68, 204)'].includes(color), color);
        await g.shot(`wyglad-jazda-${width}x${height}`);

        // lekki model z daleka, pełny z bliska, bez mrugania na granicy
        const details = await view(
          'const draw = v.renderer.render; v.renderer.render = () => {}; delete v.fluency.scale; v.resize(innerWidth, innerHeight); const out = []; for (const z of [0.55, 1.2, 2, 3, 4.5, 6, 6, 4.5, 3, 2, 1.2, 0.55]) { v.rig.zoom.own = z; for (let i = 0; i < 6; i++) p.update(0.2); out.push(v.detail); } v.renderer.render = draw; return out',
        );
        const changes = details.filter((d, i) => i && d !== details[i - 1]).length;
        check(
          `${name}: z bliska pełny model, z daleka lekki`,
          details[0] === 'race' && details[6] === 'far' && details.at(-1) === 'race' && changes === 2,
          details.join(),
        );
        const drawn = async (zoom) => {
          await view(
            `v.rig.zoom.own = ${zoom}; const draw = v.renderer.render; v.renderer.render = () => {}; for (let i = 0; i < 12; i++) p.update(0.2); v.renderer.render = draw; p.update(0.01)`,
          );
          return view('return v.stats');
        };
        const [near, far] = [await drawn(0.55), await drawn(6)];
        check(
          `${name}: koszt rysowania mieści się w limicie`,
          near.calls < 160 && far.triangles < near.triangles,
          `z bliska ${near.calls} wywołań i ${near.triangles} trójkątów, z daleka ${far.calls} i ${far.triangles}`,
        );

        await page.evaluate(() => window.pitwall.toStartScreen());
        await g.frames(1);
        await tab(page, 'garaz');
        await page.click('#factory');
        await page.click('.keep');
        check(
          `${name}: przywrócenie barw drużyny czyści zapis`,
          (await saved()) === null && (await page.isDisabled('#factory')),
        );
        await page.evaluate(() => window.pitwall.start({ laps: 3 }));
        await built(page);
        await g.frames(2);
        check(`${name}: start wyścigu zamyka garaż`, await page.evaluate(() => !window.pitwall.getSnapshot().showroom));
        const errors = g.errors.filter((e) => !/CONTEXT_LOST|Context Lost/i.test(e));
        check(`${name}: bez błędów w konsoli`, !errors.length, errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Tor z danych prawdziwego miejsca: budowanie, przełączanie i przejazd z autem widocznym na całym okrążeniu. */
  async monako(
    id = 'monaco',
    title = 'Monako',
    minutes = 6,
    places = [150, 480, 720, 900, 1120, 1250, 1420, 1650, 1760, 2080, 2360, 2560, 2700, 2900, 3150],
  ) {
    await Promise.all(
      sizesOf('1366x768,390x844').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        await small(page);
        const view = (body) => page.evaluate(`(() => { const p = window.pitwall, v = p.view; ${body} })()`);
        const built = () =>
          page.waitForFunction(() => !window.pitwall.building, null, { polling: 100, timeout: 90000 });
        const memory = () => view('return { ...v.renderer.info.memory }');

        // ---- wybór toru w menu
        await tab(page, 'gp');
        await page.click(`[data-track=${id}]`);
        const chosen = [
          await page.getAttribute(`[data-track=${id}]`, 'aria-pressed'),
          await page.innerText('[data-laps="5"]'),
        ];
        await g.shot(`${title.toLowerCase()}-wybor-${width}x${height}`);
        await page.click('.choose');
        const label = page.waitForFunction(() => document.querySelector('#loading, #building')?.innerText, null, {
          polling: 20,
          timeout: 20000,
        });
        await page.click('.go');
        check(`${name}: podczas budowania widać nazwę toru`, new RegExp(title).test(await (await label).jsonValue()));
        await built();
        await g.frames(2);
        const room = await view(`
          const drawn = v.path.BD, { walls } = p.track ?? p.session.race.track;
          const spare = walls.flatMap((side, k) => Array.from(side, (w, i) => drawn[k][i] - w));
          return [Math.min(...spare), walls[0].length === drawn[0].length];
        `);
        check(
          `${name}: bariery w symulacji nie stoją dalej niż narysowane`,
          room[1] && room[0] >= 1.05,
          `najmniejszy zapas od środka auta ${room[0].toFixed(2)} m`,
        );
        check(
          `${name}: ${title}: tor jest wybrany i stoi na ekranie`,
          chosen[0] === 'true' && (await view('return v.trackId')) === id,
        );
        check(
          `${name}: długość wyścigu jest liczona dla tego toru`,
          new RegExp(`ok\\. ${minutes} minut`).test(chosen[1]),
        );
        await g.shot(`${title.toLowerCase()}-start-${width}x${height}`);
        const visit = async (...ids) => {
          for (const one of ids) {
            await page.evaluate((track) => window.pitwall.start({ track }), one);
            await built();
            await g.frames(1);
          }
        };
        // Safety Car zostaje w scenie na stałe i trafia do karty dopiero wtedy, gdy kamera pierwszy raz go obejmie
        await visit('monza', id);
        const first = await memory();
        await visit('monza', id, 'monza', id);
        const again = await memory();
        check(
          `${name}: przełączanie torów nie zostawia śmieci w karcie graficznej`,
          again.geometries <= first.geometries + 2 && again.textures <= first.textures + 2,
          `siatki ${first.geometries}/${again.geometries}, tekstury ${first.textures}/${again.textures}`,
        );

        // ---- przejazd: bolid widać wszędzie, także w tunelu i między budynkami
        /** Ile punktów obrazu zmienia ukrycie mojego bolidu. Zero oznacza, że coś go zasłania. */
        const seen = () =>
          view(`const gl = v.renderer.getContext(), [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
            const read = () => { v.renderer.render(v.scene, v.camera); const b = new Uint8Array(4 * w * h); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
            const car = v.cars.get('prz').model.g, a = read();
            car.visible = false; const b = read(); car.visible = true;
            let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++;
            return n`);
        const least = { n: Infinity, at: 0 };
        const problems = [];
        let most = { calls: 0, triangles: 0 };
        for (const m of places) {
          await g.driveTo(m);
          await page.evaluate(() => {
            window.pitwall.snapCamera = true;
            window.pitwall.update(1 / 60);
          });
          const stats = await view('return v.stats');
          if (stats.triangles > most.triangles) most = stats;
          const n = await seen();
          if (n < least.n) Object.assign(least, { n, at: m });
          const r = await inspect(page);
          if (r.overlaps.length || r.outside.length || r.cut.length || r.tagHits.length || r.covered.length)
            problems.push(`${m} m: ${JSON.stringify([r.overlaps, r.outside, r.cut, r.tagHits, r.covered])}`);
          if ([1250, 1760, 2560].includes(m)) await g.shot(`${title.toLowerCase()}-${m}-${width}x${height}`);
        }
        check(
          `${name}: bolid widać w 15 miejscach toru`,
          least.n > 150,
          `najmniej ${least.n} punktów na ${least.at} m`,
        );
        check(`${name}: panele i podpisy nie nachodzą na siebie ani na bolid`, !problems.length, problems.join('; '));
        check(
          `${name}: obraz jest dość lekki`,
          most.calls < 130 && most.triangles < 500000,
          `najwięcej ${most.calls} poleceń, ${most.triangles} trójkątów`,
        );
        check(`${name}: panele podają nazwę toru`, (await view('return p.getSnapshot().track.name')) === title);

        // ---- cały tor
        await page.keyboard.press('m');
        await g.frames(25);
        const outside = await view(`const { size, free } = v; let out = 0;
          for (let s = 0; s < v.track.length; s += 25) { const q = v.toScreen(v.path.at(s)); if (q.x < free.x || q.y < free.y || q.x > free.x + free.w || q.y > free.y + free.h) out++; }
          return out`);
        check(`${name}: w widoku z góry mieści się cały tor`, outside === 0, `poza kadrem ${outside}`);
        await g.shot(`${title.toLowerCase()}-caly-${width}x${height}`);
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Aleja na słuch: każdy klucz raz, właściwe słowa we właściwej chwili i napisy, które niczego nie zasłaniają. */
  async postoj() {
    for (const [width, height] of sizesOf('1366x768,390x844,844x390')) {
      const g = await open({ width, height });
      const { page } = g;
      const name = `${width}×${height}`;
      await page.mouse.click(5, 5);
      await page.waitForFunction(() => window.pitwall.sound.ctx?.state === 'running', null, { polling: 50 });
      await page.evaluate(() => {
        const p = window.pitwall;
        const { sound, view } = p;
        window.guns = 0;
        window.least = 0.3;
        const knock = sound.mixer.knock.bind(sound.mixer);
        sound.mixer.knock = (k) => {
          if (k.sound === 'gun' && k.length > 0.2 && k.level > window.least) window.guns++;
          knock(k);
        };
        const draw = view.renderer.render;
        /** Jedzie bez obrazu, ale z dźwiękiem, i zapisuje napisy, aż zajdzie warunek. every: kroków na klatkę. */
        window.ride = (until, every = 1) => {
          const done = new Function('c', 's', `return ${until}`);
          const said = new Set();
          view.renderer.render = () => undefined;
          for (let n = 0; n < 9000 / every; n++) {
            const car = p.session.race.car('prz');
            if (done(car, car.pit?.stop ?? null)) break;
            p.update(every / 60);
            if (p.radio.caption) said.add(p.radio.caption.text);
          }
          view.renderer.render = draw;
          p.update(1 / 60);
          p.publish();
          return [...said].join(' ');
        };
      });
      const ride = (until, every) => page.evaluate(([u, e]) => window.ride(u, e), [until, every]);
      const guns = () => page.evaluate(() => window.guns);
      const start = async (id) => {
        await direct(page, id);
        await page.evaluate(() => {
          window.guns = 0;
          window.pitwall.update(1 / 60);
          window.pitwall.box('M');
        });
      };
      const clear = async (where) => {
        await page.waitForTimeout(60);
        const { overlaps } = await inspect(page);
        const wrong = overlaps.filter((o) => o.includes('radio'));
        check(`${name}: napis radia niczego nie zasłania (${where})`, !wrong.length, wrong.join());
        await g.shot(`postoj-${where}-${width}`);
      };

      await start('kolo');
      await ride('window.pitwall.radio.caption');
      await clear('wezwanie');
      const call = await ride('c.pit');
      check(`${name}: inżynier wzywa, a kierowca potwierdza`, /Zakładamy pośrednie.*Zjeżdżam/.test(call), call);
      await ride('window.pitwall.radio.caption?.text.startsWith("Problem")');
      await clear('kolo');
      const wheel = await ride('c.pits.length');
      check(
        `${name}: kłopot z kołem słychać dziewiątym kluczem i w radiu`,
        (await guns()) === 9 && !wheel.includes('auto w alei') && wheel.includes('Jedź'),
        `${await guns()} ${wheel}`,
      );
      if (width !== 1366) {
        await g.browser.close();
        continue;
      }
      // rywal też zmienia koła na swoim stanowisku, tylko ciszej
      await page.evaluate(() => (window.least = 0.6));
      await start('ruch');
      const hold = await ride('c.pits.length', 2);
      check(
        'czekanie na rywala brzmi inaczej: osiem kluczy i inne słowa, także przy 30 klatkach',
        (await guns()) === 8 && hold.includes('auto w alei') && !hold.includes('kołem'),
        `${await guns()} ${hold}`,
      );
      await page.evaluate(() => (window.least = 0.3));
      await start('czysty');
      await ride('s && window.pitwall.session.race.step > s.at + 60');
      await page.keyboard.press('f');
      await ride('c.pits.length');
      check('zmiana kamery w połowie postoju nie powtarza kluczy', (await guns()) === 8, `${await guns()}`);
      await start('czysty');
      await ride('s && window.pitwall.session.race.step > s.at + 60');
      await page.evaluate(() => {
        window.guns = 0;
        window.pitwall.restart();
      });
      const again = await ride('window.pitwall.session.race.car("prz").distance > 0 && c.speed > 0');
      check('rewanż w połowie postoju niczego nie dogrywa', (await guns()) === 0 && !again.includes('Jedź'), again);
      await g.browser.close();
    }
  },
  /** Boost: jeden przycisk i klawisz E, powód niedostępności, zapas, który nie wraca od klikania, i czysty rewanż. */
  async boost() {
    for (const [width, height] of sizesOf('1366x768,390x844,844x390')) {
      const g = await open({ width, height });
      const { page } = g;
      const name = `${width}×${height}`;
      const push = () => (width === 1366 ? page.keyboard.press('e') : page.click('#c-boost'));
      const text = () => page.innerText('#c-boost small');
      const facts = () =>
        page.evaluate(() => {
          const c = window.pitwall.session.race.car('prz');
          return { energy: c.energy, boosts: c.boosts, active: c.boost > 0, lap: c.lap };
        });
      /** Jedzie bez obrazu, aż zajdzie warunek na aucie gracza (c) i ocenie Boosta (v). */
      const ride = (until) =>
        page.evaluate((until) => {
          const p = window.pitwall;
          const done = new Function('c', 'v', `return ${until}`);
          const view = p.view;
          p.view = null;
          let n = 0;
          while (!done(p.session.race.car('prz'), p.session.race.boostAdvice('prz')) && n++ < 20000) p.update(1 / 60);
          p.view = view;
          p.update(1 / 60);
          p.publish();
          return n < 20000;
        }, until);
      const clean = async (where) => {
        await page.waitForTimeout(60);
        const { overlaps, outside, cut } = await inspect(page);
        check(
          `${name}: ${where}, nic się nie nakłada i nie jest ucięte`,
          !overlaps.length && !outside.length && !cut.length,
          [...overlaps, ...outside, ...cut].join('; '),
        );
      };
      await race(page);
      await g.frames(3);
      check(
        `${name}: przed startem przycisk mówi, dlaczego czeka`,
        /^(czekaj na start|po starcie)$/.test(await text()),
        await text(),
      );
      await push();
      await ride('c.speed > 20');
      check(`${name}: naciśnięcie przed startem nie rusza samo później`, (await facts()).boosts === 0);
      await ride('v.allowed && c.speed > 40');
      check(
        `${name}: na prostej jest gotowy i liczy impulsy`,
        /^gotowy(, \d raz| ×\d)/.test(await text()),
        await text(),
      );
      const before = await facts();
      await push();
      await g.frames(2, 1 / 60);
      const on = await facts();
      check(
        `${name}: jedno naciśnięcie uruchamia jeden impuls`,
        on.active && on.boosts === 1 && (await text()) === 'działa',
        await text(),
      );
      await clean('w czasie impulsu');
      await g.shot(`boost-${width}`);
      await push();
      await g.frames(2, 1 / 60);
      check(`${name}: drugie naciśnięcie w czasie impulsu nic nie zmienia`, (await facts()).boosts === 1);
      await ride('c.boost === 0');
      const spent = before.energy - (await facts()).energy;
      check(`${name}: impuls kosztuje najwyżej ćwierć baterii`, spent > 0.03 && spent < 0.26, spent.toFixed(3));
      await ride('!v.allowed && /zakręt|hamowanie/.test(v.reason)');
      await push();
      await g.frames(2, 1 / 60);
      check(
        `${name}: przed zakrętem odmawia i podaje powód`,
        (await facts()).boosts === 1 && /zakrę|ham/.test(await text()),
        await text(),
      );
      await clean('z powodem odmowy');
      // klikanie bez przerwy przez pół okrążenia
      const spam = await page.evaluate(() => {
        const p = window.pitwall;
        const car = p.session.race.car('prz');
        const view = p.view;
        p.view = null;
        let least = 1;
        for (let k = 0; k < 60 * 45; k++) {
          if (k % 6 === 0) p.boost();
          p.update(1 / 60);
          least = Math.min(least, car.energy);
        }
        p.view = view;
        p.publish();
        return { least, boosts: car.boosts };
      });
      check(
        `${name}: ciągłe klikanie nie daje więcej, niż jest w baterii`,
        spam.least >= 0 && spam.least < 0.3 && spam.boosts < 12,
        `najmniej ${spam.least.toFixed(2)}, impulsy ${spam.boosts}`,
      );
      await page.evaluate(() => window.pitwall.restart());
      await g.frames(3);
      const again = await facts();
      check(`${name}: nowy wyścig zaczyna z pełną baterią`, again.energy === 1 && again.boosts === 0);
      check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
      await g.browser.close();
    }
  },
  /** Uszkodzenia: ikona i zdanie, wybór skrzydła przy oponach, wymiana, części nie do naprawy i nowy wyścig. */
  async szkody() {
    for (const [width, height] of sizesOf('1366x768,390x844,844x390')) {
      const g = await open({ width, height });
      const { page } = g;
      const name = `${width}×${height}`;
      const phone = width !== 1366;
      // telefon w poziomie nie ma miejsca na dopiski: stronę pokazuje tam sylwetka auta, a wybór znak ✓ albo –
      const low = height < 500;
      const text = async (css) => (await words(page, css)).replace(/\s+/g, ' ').trim();
      const drawn = (half) =>
        page.evaluate(
          (half) =>
            [...document.querySelectorAll('#damage path:not(.body)')].filter(
              (e) => e.getAttribute('class') !== 'none' && (e.getBBox().x < 10 ? 'lewa' : 'prawa') === half,
            ).length,
          half,
        );
      const tidy = async (where) => {
        await page.waitForTimeout(60);
        const { overlaps, outside, cut } = await inspect(page);
        // otwarta lista opon świadomie leży na własnym panelu, tak samo jak w próbie boksów
        const seen = overlaps.filter((x) => !(where.startsWith('lista') && x === 'board/pit'));
        const bad = [...seen, ...outside, ...cut];
        check(`${name}: ${where}, panele się nie zasłaniają i nic nie jest ucięte`, !bad.length, bad.join('; '));
        await g.shot(`szkody-${where.split(' ')[0]}-${width}`);
      };
      const start = async (id) => {
        await direct(page, id);
        await g.frames(4, 1 / 60);
      };
      const box = () => (phone ? page.click('#c-box') : page.keyboard.press('b'));
      /** Jedzie bez obrazu do końca postoju. Zapisuje, w której chwili skrzydło w symulacji i na modelu jest nowe. */
      const stop = () =>
        page.evaluate(() => {
          const p = window.pitwall;
          const car = p.session.race.car('prz');
          const { renderer } = p.view;
          const draw = renderer.render;
          renderer.render = () => undefined;
          const said = new Set();
          let [stood, late] = [0, 0];
          for (let k = 0; k < 60 * 240 && !car.pits.length; k++) {
            p.update(1 / 60);
            if (car.pit && car.speed === 0) stood++;
            if (car.pit && car.speed > 0 && car.pit.stop && car.damage.wing[1] > 0 && car.pit.wing) late++;
            if (p.radio.caption) said.add(p.radio.caption.text);
          }
          renderer.render = draw;
          p.update(1 / 60);
          p.publish();
          return {
            stood: stood / 60,
            late,
            wing: car.damage.wing[1],
            arm: car.damage.arm[0],
            floor: car.damage.floor[0],
            stops: car.pits.length,
            said: [...said].join(' '),
          };
        });

      await start('skrzydlo');
      const icon = await text('#damage');
      check(
        `${name}: widać, co jest uszkodzone, z której strony i ile to kosztuje`,
        /Przednie skrzydło/.test(icon) &&
          (low || /prawa strona/.test(icon)) &&
          (await drawn('prawa')) === 1 &&
          /s\/okr/.test(icon),
        icon,
      );
      check(
        `${name}: rada przy BOX podaje cenę wymiany`,
        /skrzydło/i.test(await text('#mid, #pit')) && /\+\d+,\d s/.test(await text('#mid, #pit')),
        await text('#mid, #pit'),
      );
      await tidy('ikona i rada');
      await page.click('#pit .more');
      check(
        `${name}: wymiana jest domyślnie zaznaczona`,
        (await page.getAttribute('#c-wing', 'aria-pressed')) === 'true',
        await text('#c-wing'),
      );
      await tidy('lista opon ze skrzydłem');
      await page.click('#c-wing');
      await g.frames(1, 1 / 60);
      check(
        `${name}: jedno dotknięcie zostawia stare skrzydło`,
        (await page.getAttribute('#c-wing', 'aria-pressed')) === 'false' &&
          (low ? /–/ : /zostaje stare|skrzydło nie$/).test(await text('#c-wing')),
        await text('#c-wing'),
      );
      await page.click('#pit .more');
      await box();
      const kept = await stop();
      check(
        `${name}: bez wymiany postój jest zwykły, a szkoda zostaje`,
        kept.stops === 1 && kept.wing === 0.8 && (await text('#damage')).includes('Przednie'),
        JSON.stringify(kept),
      );

      await start('skrzydlo');
      await box();
      const fixed = await stop();
      check(
        `${name}: nowe skrzydło, dłuższy postój i znika ikona`,
        fixed.wing === 0 && fixed.stood > kept.stood + 2 && fixed.late === 0 && !(await text('#damage')),
        JSON.stringify(fixed),
      );
      const sum = await text('#mid, #pit');
      check(`${name}: podsumowanie postoju wymienia skrzydło`, /skrzydło/i.test(sum), sum);
      await tidy('podsumowanie');

      await start('zawieszenie');
      const side = await text('#damage');
      check(
        `${name}: uszkodzony bok nazywa część i stronę`,
        (low || /lewa strona/.test(side)) && (await drawn('lewa')) === 3 && (await drawn('prawa')) === 0,
        side,
      );
      check(
        `${name}: gra mówi, że tego w boksie nie naprawią, i nie proponuje skrzydła`,
        /nie naprawią/.test(await text('#mid, #pit')) && !(await page.$('#c-wing')),
        await text('#mid, #pit'),
      );
      await tidy('bok');
      await box();
      const arm = await stop();
      check(
        `${name}: zmiana opon nie naprawia zawieszenia ani podłogi`,
        arm.arm === 0.45 && arm.floor === 0.75 && arm.stops === 1,
        JSON.stringify(arm),
      );

      // prawdziwe uderzenie w barierę: komunikat, radio, a potem nowy wyścig z całym autem
      await start('przejazd');
      const hit = await page.evaluate(() => {
        const p = window.pitwall;
        const { race } = p.session;
        const said = new Set();
        let message = '';
        const i = race.cars.findIndex((c) => c.driverId === 'prz');
        race.harm(
          [],
          race.cars.map((_, k) => (k === i ? 6 : 0)),
          race.time,
        );
        race.events.push(...race.found.splice(0));
        // cztery sekundy bez rysowania, bo sprawdzany jest komunikat i radio, a nie obraz
        const { renderer } = p.view;
        const draw = renderer.render;
        renderer.render = () => undefined;
        for (let k = 0; k < 240; k++) {
          p.update(1 / 60);
          if (p.radio.caption) said.add(p.radio.caption.text);
          p.publish();
          message = p.getSnapshot().message?.text ?? message;
        }
        renderer.render = draw;
        return { events: race.events.filter((e) => e.kind === 'damage').length, message, said: [...said].join(' ') };
      });
      await g.frames(1, 1 / 60);
      check(
        `${name}: po uderzeniu jest zdarzenie i ikona`,
        hit.events > 0 && !!(await text('#damage')),
        `${JSON.stringify(hit)} ${await text('#damage')}`,
      );
      await direct(page, 'przejazd');
      await g.frames(2, 1 / 60);
      check(`${name}: nowy wyścig zaczyna się całym autem`, !(await text('#damage')));
      check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
      await g.browser.close();
    }
  },
  /** Kary odbywane w alei: karta KARA, przejazd bez zatrzymania i Stop & Go bez obsługi. */
  async kary() {
    for (const [width, height] of sizesOf('1366x768,390x844,844x390')) {
      const g = await open({ width, height });
      const { page } = g;
      const name = `${width}×${height}`;
      for (const [id, title] of [
        ['przejazd', 'przejazd karny'],
        ['stop-go', 'stop & go'],
      ]) {
        await direct(page, id);
        await g.frames(4, 1 / 60);
        const card = (await page.innerText('#mid, #pit')).replace(/\s+/g, ' ');
        check(
          `${name}: karta mówi KARA i jaka (${id})`,
          /KARA/i.test(card) && card.toLowerCase().includes(title),
          card,
        );
        check(
          `${name}: karta mówi, że opon nikt nie zmieni i co grozi (${id})`,
          /bez zmiany opon/i.test(card) && /inaczej \+\d0 s/.test(card),
        );
        await page.waitForTimeout(60);
        const { overlaps, outside, cut } = await inspect(page);
        check(
          `${name}: układ z karą (${id})`,
          !overlaps.length && !outside.length && !cut.length,
          [...overlaps, ...outside, ...cut].join('; '),
        );
        await g.shot(`kara-${id}-${width}`);
        if (width === 1366) await page.keyboard.press('b');
        else await page.click('#c-box');
        const served = await page.evaluate(() => {
          const p = window.pitwall;
          const { race } = p.session;
          const car = race.car('prz');
          const wear = () => car.tyres.compound;
          const [tyres, view] = [wear(), p.view];
          p.view = null;
          let stood = 0;
          for (let k = 0; k < 60 * 240 && !car.pits.length; k++) {
            p.update(1 / 60);
            if (car.pit && car.speed === 0) stood++;
          }
          p.view = view;
          p.update(1 / 60);
          p.publish();
          return {
            stood: stood / 60,
            same: tyres === wear(),
            left: car.pass,
            penalty: car.passPenalty,
            stops: car.pits.length,
          };
        });
        check(
          `${name}: ${id} odbyty, kara znika, opony zostają`,
          served.stops === 1 &&
            served.same &&
            !served.left &&
            served.penalty === 0 &&
            (id === 'przejazd' ? served.stood === 0 : Math.abs(served.stood - 10) < 0.6),
          JSON.stringify(served),
        );
      }
      check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
      await g.browser.close();
    }
  },
  /** Postój na próbach: przyciski, klawisze, tablica przy stanowisku, film, wynik i podgląd rywala w alei. */
  /** Minimapa: mała i powiększona, warstwy, żółta flaga, meta w Monako i rewanż na drugim torze. */
  async minimapa() {
    await Promise.all(
      sizesOf('1920x1080,1366x768,844x390,390x844').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const phone = Math.min(width, height) < 500;
        const g = await open({ width, height });
        const { page } = g;
        await small(page);
        const run = (body) => page.evaluate(`(() => { const p = window.pitwall, r = p.session.race; ${body} })()`);
        const text = async (id = '#mini') => (await words(page, id)).replace(/\s+/g, ' ').trim();
        const seen = (css) =>
          page.evaluate(
            (css) => [...document.querySelectorAll(`#mini ${css}`)].filter((e) => e.getClientRects().length).length,
            css,
          );
        const problems = [];
        const look = async (where, large = false) => {
          const r = await inspect(page);
          // powiększona mapa na telefonie leży na obrazie, a komunikat może na nią wejść
          const allowed = large && phone ? ['mini/battle', 'mini/radio', 'mini/yellow'] : [];
          r.overlaps = r.overlaps.filter((x) => x.includes('mini') && !allowed.includes(x));
          for (const k of ['overlaps', 'outside']) if (r[k].length) problems.push(`${where} ${k}: ${r[k].join('; ')}`);
          const cut = await page.evaluate(() =>
            [...document.querySelectorAll('#mini :is(.tip, .top, dd, .legend, .layers button)')]
              .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
              .map((e) => e.textContent),
          );
          if (cut.length) problems.push(`${where} ucięte: ${cut.join('; ')}`);
          await g.shot(`minimapa-${where}-${width}x${height}`);
        };

        await race(page);
        await g.frames(2, 1 / 60);
        await look('start');
        check(
          `${name}: na starcie jest własny grot, a rywale ${phone ? 'dopiero po dotknięciu' : 'od razu'}`,
          (await seen(':is(.trackmap, .tmap) .me')) === 1 && (await seen('.rival')) === (phone ? 0 : CARS - 1),
        );
        await g.driveTo(5793 + 1700);
        await look('jazda');
        check(
          `${name}: na Monzy są dwie strefy DRS${phone ? ', na telefonie po dotknięciu' : ''}`,
          (await seen('.zone')) === (phone ? 0 : 2),
        );

        // ---- powiększenie nie zatrzymuje wyścigu
        const step = await run('return r.step');
        await page.click('#mini .face');
        await g.frames(10);
        await look('duza', true);
        check(
          `${name}: po dotknięciu widać rywali, strefy, numery i czasy sektorów, a wyścig trwa`,
          (await run('return r.step')) > step + 40 &&
            (await seen('.rival')) === CARS - 1 &&
            (await seen('.zone')) === 2 &&
            (await seen('.number')) > 0 &&
            /S1 \d+,\d{3}/.test(await text('#mini dl')),
          await text('#mini dl'),
        );
        const layer = (label) => page.click(`#mini .layers button:has-text("${label}")`);
        await layer('DRS');
        await layer('Boksy');
        check(`${name}: warstwy znikają`, (await seen('.zone')) + (await seen('.lane')) === 0);
        await layer('DRS');
        await layer('Boksy');
        check(`${name}: i wracają`, (await seen('.zone')) === 2 && (await seen('.lane')) === 1);
        await page.click('#mini .face');
        check(`${name}: drugie dotknięcie wraca do małej mapy`, (await seen('.more')) === 0);
        await page.click('#mini .face');
        await page.keyboard.press('Escape');
        check(`${name}: Esc też`, (await seen('.more')) === 0);
        await page.keyboard.press('m');
        await g.frames(3);
        const hidden = !(await page.$('#mini'));
        await page.keyboard.press('m');
        await g.frames(3);
        check(`${name}: M nadal przełącza na cały tor i z powrotem`, hidden && !!(await page.$('#mini')));

        // ---- żółta flaga na odcinku DRS: pojawia się, gasi strefę i znika
        await run(`
          const { activation } = r.drs.zones[0];
          r.officials.state.yellow[r.officials.sectorOf(activation + 60)] = r.time + 2;
          p.publish()`);
        await look('flaga');
        check(
          `${name}: flaga jest na mapie i w napisie, a strefa DRS przygasa`,
          (await seen('.flag')) === 1 &&
            /Żółta · S2(?!,)/.test(await text()) &&
            (await page.$$('#mini .zone.shut')).length === 1,
          await text(),
        );
        await g.frames(24);
        check(`${name}: po dwóch sekundach flaga znika`, !(await seen('.flag')) && !/Żółta/.test(await text()));

        // ---- rewanż w Monako: jedna strefa, przez metę
        await run('p.toStartScreen()');
        await race(page, '[data-track=monaco]');
        await g.frames(2, 1 / 60);
        await page.click('#mini .face');
        const fresh = await text('#mini dl');
        check(
          `${name}: rewanż w Monako ma nową mapę, jedną strefę i puste czasy`,
          /MONAKO/i.test(await text()) && (await seen('.zone')) === 1 && !/\d,\d/.test(fresh),
          fresh,
        );
        const path = await page.getAttribute('#mini .zone path', 'd');
        check(`${name}: strefa w Monako to dwa kawałki po obu stronach mety`, path.match(/M/g).length === 2);
        const L = await run('return r.track.length');
        const place = async () =>
          /translate\(([-\d.]+) ([-\d.]+)\)/
            .exec(await page.getAttribute('#mini :is(.trackmap, .tmap) .me', 'transform'))
            .slice(1)
            .map(Number);
        await g.driveTo(L - 40);
        const before = await place();
        await g.driveTo(L + 40);
        const after = await place();
        const jump = Math.hypot(after[0] - before[0], after[1] - before[1]);
        // mapa rośnie z oknem, więc próg wynika z jej skali: tyle powinno mieć 80 m drogi na mapie
        const scale = await page.$eval('#mini :is(.trackmap, .tmap) .edge', (e) => e.getTotalLength());
        const expected = (80 * scale) / L;
        check(
          `${name}: przejazd przez metę jest płynny`,
          jump > 0.6 * expected && jump < 1.1 * expected,
          `${jump.toFixed(1)} px na 80 m, z długości toru wychodzi ${expected.toFixed(1)}`,
        );
        await look('monako', true);

        // ---- wyścig bez DRS
        await run("p.start({ drs: 'off' })");
        await g.frames(2, 1 / 60);
        check(
          `${name}: bez DRS nie ma stref ani ich warstwy`,
          (await seen('.zone')) === 0 && !/DRS/.test(await text('#mini .layers')),
        );
        check(`${name}: mapa mieści się i nie zachodzi na inne panele`, !problems.length, problems.join(' || '));
        check(`${name}: bez błędów strony`, !g.errors.length, g.errors.join(' | '));
        await g.browser.close();
      }),
    );
  },
  async opona() {
    await Promise.all(
      sizesOf('1366x768,390x844').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        await race(page);
        await g.driveTo(5793 * 1.3);
        /** Zabiera oponie resztę kondycji i jedzie, aż zajdzie warunek (c: auto gracza). */
        const until = async (ready) => {
          const reached = await page.evaluate((ready) => {
            const p = window.pitwall;
            const { view } = p;
            const done = new Function('c', `return ${ready}`);
            const car = () => p.session.race.car('prz');
            p.view = null;
            let n = 0;
            while (!done(car()) && n++ < 60 * 120) p.update(1 / 60);
            p.view = view;
            p.update(1 / 60);
            p.publish();
            return n < 60 * 120;
          }, ready);
          await page.waitForTimeout(150);
          return reached;
        };
        await page.evaluate(() => {
          const car = window.pitwall.session.race.car('prz');
          car.tyres = { ...car.tyres, wear: 1e-9 };
        });
        check(`${name}: opona pęka przy zerze`, await until('c.burst'));
        const text = async (id) => (await words(page, id)).replace(/\s+/g, ' ').trim();
        check(`${name}: gra mówi o pękniętej oponie`, /pękła opona/i.test(await text('body')));
        check(
          `${name}: opony pokazują zero i pęknięcie`,
          /0%.*pęknięta/.test(await text('#tyres')),
          await text('#tyres'),
        );
        check(`${name}: auto samo ma zlecony boks`, await until('c.box'), await text('#pit'));
        await page.evaluate(() => {
          const { race } = window.pitwall.session;
          const car = race.car('prz');
          car.trouble = null;
          car.speed = 0;
          car.out = { at: race.time, corner: 'Curva Grande', cleared: false };
        });
        await g.frames(20);
        const seen = await inspect(page);
        check(
          `${name}: panele mieszczą się i nie nachodzą na siebie`,
          !seen.overlaps.length && !seen.outside.length && !seen.cut.length,
          JSON.stringify([seen.overlaps, seen.outside, seen.cut]),
        );
        check(
          `${name}: tabela i tabliczka mówią o końcu jazdy`,
          /odpada/.test(await text('#tower')) && /rozbite/i.test(await text('#root')),
        );
        check(
          `${name}: polecenia są wyłączone`,
          await page.evaluate(() => [...document.querySelectorAll('#cmds button')].every((b) => b.disabled)),
        );
        await g.shot(`opona-${width}x${height}`);
        await page.evaluate(() => window.pitwall.update(8));
        for (let i = 0; i < 10; i++) await g.frames(6);
        check(
          `${name}: po wypadku kamera pokazuje tych, którzy jadą`,
          await page.evaluate(() => window.pitwall.follow !== 'prz' && window.pitwall.watching),
        );
        check(`${name}: wyścig kończy się bez rozbitego auta`, Number.isFinite(await g.finishRace()));
        const results = await text('body');
        check(`${name}: wyniki: wypadek i „nie ukończył”`, /Wypadek/.test(results) && /nie ukończył/.test(results));
        await g.shot(`opona-wyniki-${width}x${height}`);
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join(' | '));
        await g.browser.close();
      }),
    );
  },
  async boksy() {
    await Promise.all(
      sizesOf('1366x768,390x844,860x390').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        await small(page);
        // duży HUD ma tablicę postoju i rady obok kafelka boksów, a prosty wszystko w jednym panelu
        const text = async (id = '#mid, #pit') => (await words(page, id)).replace(/\s+/g, ' ').trim();
        /** Jedzie bez rysowania, aż zajdzie warunek; w warunku: p gra, r wyścig, c auto gracza. */
        const until = (ready) =>
          page.evaluate((ready) => {
            const p = window.pitwall;
            const view = p.view;
            const done = new Function('p', 'r', 'c', `return ${ready}`);
            p.view = null;
            let n = 0;
            while (!done(p, p.session.race, p.session.race.car('prz')) && n++ < 60 * 120) p.update(1 / 60);
            p.view = view;
            p.snapCamera = true;
            for (let i = 0; i < 2; i++) p.update(1 / 60);
            p.publish();
            return n < 60 * 120;
          }, ready);
        const problems = [];
        const look = async (where) => {
          const r = await inspect(page);
          // na telefonie w pionie otwarta lista opon celowo zakrywa na chwilę licznik
          if (where === 'opony') r.overlaps = r.overlaps.filter((x) => x !== 'board/pit');
          for (const k of ['overlaps', 'outside', 'cut'])
            if (r[k].length) problems.push(`${where} ${k}: ${r[k].join('; ')}`);
          await g.shot(`boksy-${where}-${width}x${height}`);
        };
        const start = async (id) => {
          await direct(page, id);
          await g.frames(2, 1 / 60);
        };

        // ---- zwykły ekran startowy ma próby, a próba oddaje sterowanie przed zjazdem
        await trial(page, 'ruch');
        await g.frames(2, 1 / 60);
        // duży HUD trzyma prognozę w panelu strategii, prosty od razu na przycisku
        const full = !!(await page.$('.vc'));
        if (full) await page.click('#pit .more');
        await g.frames(1, 1 / 60);
        const idle = await text();
        check(
          `${name}: BOX pokazuje opony, okrążenie i prognozę straty`,
          (full ? /Boksy po .*Potwierdź zjazd, okr\. \d/ : /BOX/).test(idle) && /\d+,\d s/.test(idle),
          idle,
        );
        if (full) await page.click('#pit .more');
        await g.frames(1, 1 / 60);
        await look('przed');

        // ---- wezwanie, zmiana opon, odwołanie i ponowne wezwanie
        await page.keyboard.press('b');
        await g.frames(2, 1 / 60);
        const order = () => page.evaluate(() => window.pitwall.session.race.car('prz').box);
        const first = await order();
        await look('wezwanie');
        await page.click('#pit .change >> nth=0');
        await g.frames(1, 1 / 60);
        await look('opony');
        // zatwierdzić da się tylko inny plan, więc gdy zalecane są miękkie, test wybiera twarde
        const swap = full && first?.compound === 'S' ? 'H' : 'S';
        await page.click(`#pit .choice button:has-text("${full ? { S: 'Miękkie', H: 'Twarde' }[swap] : swap}")`);
        if (full) await page.click('#strategy .yes');
        await g.frames(2, 1 / 60);
        const changed = await order();
        await page.click('#pit .change >> nth=1');
        await g.frames(2, 1 / 60);
        const cancelled = await order();
        // drugie kliknięcie z podwójnego kafelek celowo pomija, więc następne musi być osobne
        if (full) await page.waitForTimeout(400);
        await page.click('#c-box');
        await g.frames(2, 1 / 60);
        check(
          `${name}: klawisz B wzywa, Zmień zmienia opony, Odwołaj odwołuje, przycisk wzywa znowu`,
          !!first && changed?.compound === swap && cancelled === null && !!(await order()),
          JSON.stringify([first, changed, cancelled, await order()]),
        );

        // ---- w alei
        await until("c.pit && c.pit.limiter && c.pit.phase === 'in'");
        await look('wjazd');
        await until("c.pit && c.pit.phase === 'stop' && r.step > c.pit.stop.at + 60");
        await look('zmiana');
        const crew = await page.evaluate(() => window.pitwall.view.stats);
        check(
          `${name}: siedemnastu mechaników nie obciąża obrazu`,
          crew.calls < 180 && crew.triangles < 700000,
          `${crew.calls} poleceń, ${crew.triangles} trójkątów`,
        );
        await until('c.pit && c.pit.holdFor');
        const hold = await text();
        check(`${name}: gdy nadjeżdża rywal, tablica mówi „Czekaj”`, /Czekaj/i.test(hold), hold);
        await look('czekaj');
        await until('c.pit && c.pit.stop && c.pit.stop.release');
        const go = await text();
        check(`${name}: po zielonym świetle mówi „Jedź”`, /Jedź/i.test(go), go);

        // ---- film: jest włączony od początku, a F wraca na górę w każdej chwili
        // rywal też zmienia koła na swoim stanowisku, tylko ciszej
        await page.evaluate(() => (window.least = 0.6));
        await start('ruch');
        await page.keyboard.press('b');
        await until("c.pit && c.pit.phase === 'stop' && r.step > c.pit.stop.at + 40");
        const height3 = () =>
          page.evaluate(() => {
            const { view } = window.pitwall;
            return view.camera.position.distanceTo(view.cars.get('prz').model.g.position);
          });
        const near = await height3();
        await look('film');
        await page.keyboard.press('f');
        await g.frames(2, 1 / 60);
        const top = await height3();
        check(
          `${name}: film zjeżdża do stanowiska, a F od razu wraca na górę`,
          near < 14 && top > near * 2,
          `${near.toFixed(0)} m / ${top.toFixed(0)} m`,
        );

        // ---- podgląd rywala w alei: moje przyciski zostają moje
        await start('kolejka');
        await until("r.car('lem').pit && r.car('lem').pit.phase === 'stop'");
        await page.click(`#tower button:is(:has-text("${RIVAL}"), [title="Obserwuj: ${RIVAL}"])`);
        await g.frames(8);
        const other = await text('#watching');
        check(
          `${name}: przy oglądaniu rywala w boksie widać jego postój, a BOX zostaje mój`,
          other.includes(RIVAL) && /W boksie: .*postój \d,\d s/.test(other),
          other,
        );
        await look('rywal');

        // ---- wynik postoju i tabela na mecie
        await start('kara');
        await page.keyboard.press('b');
        await until("c.pit && c.pit.phase === 'stop'");
        check(`${name}: kara jest odliczana przed zmianą opon`, /kar/i.test(await text()), await text());
        await until('c.pits.length');
        const sum = await text();
        check(
          `${name}: po powrocie widać postój, przejazd i stratę`,
          /Postój/i.test(sum) && /Przejazd/i.test(sum) && /Strata/i.test(sum),
          sum,
        );
        await look('wynik');
        await g.finishRace();
        await g.shot(`boksy-tabela-${width}x${height}`);
        const table = await text('#results');
        check(
          `${name}: tabela wyników ma boksy, a odbyta kara nie jest liczona drugi raz`,
          /Boks/i.test(table) && !/\+5 s/.test(table),
          table.slice(0, 200),
        );
        check(`${name}: panele się nie zasłaniają i nic nie jest ucięte`, !problems.length, problems.join(' || '));
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  async wypadek() {
    await Promise.all(
      sizesOf('1366x768,390x844,860x390').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        await small(page);
        const text = async (id) => (await words(page, id)).replace(/\s+/g, ' ').trim();
        /** Jedzie bez rysowania, aż zajdzie warunek; w warunku: p gra, r wyścig, k stan neutralizacji. */
        const until = async (ready) => {
          const reached = await page.evaluate((ready) => {
            const p = window.pitwall;
            const { view } = p;
            const done = new Function('p', 'r', 'k', `return ${ready}`);
            p.view = null;
            let n = 0;
            const { race } = p.session;
            while (!done(p, race, race.control.state) && n++ < 60 * 400) p.update(1 / 60);
            p.view = view;
            p.snapCamera = true;
            for (let i = 0; i < 2; i++) p.update(1 / 60);
            p.publish();
            return n < 60 * 400;
          }, ready);
          await page.waitForTimeout(120);
          return reached;
        };
        // zakaz widać na każdym ekranie, także na telefonie w pionie i bez radia
        const banned = (words) => /zakaz wyprzedzania/i.test(words);
        const problems = [];
        const look = async (where) => {
          const r = await inspect(page);
          for (const k of ['overlaps', 'outside', 'cut'])
            if (r[k].length) problems.push(`${where} ${k}: ${r[k].join('; ')}`);
          await g.shot(`wypadek-${where}-${width}x${height}`);
        };
        const start = async (id) => {
          await direct(page, id);
          await page.waitForFunction(() => !window.pitwall.building, null, { polling: 100, timeout: 90000 });
          await g.frames(2, 1 / 60);
        };

        // ---- VSC na Monzy
        await trial(page, 'vsc');
        await g.frames(2, 1 / 60);
        check(`${name}: przed wypadkiem nie ma żadnego paska`, !(await text('#control')) && !(await text('#yellow')));
        await until('k.hazards.length');
        check(`${name}: od razu po pęknięciu widać żółtą flagę`, /żółta flaga/i.test(await text('body')));
        await look('zolta');
        check(`${name}: gra sama ogłasza VSC`, await until("k.phase === 'vsc'"));
        await g.frames(20);
        const vsc = await text('#control');
        check(`${name}: pasek mówi o VSC i zakazie wyprzedzania`, /VSC/.test(vsc) && banned(vsc), vsc);
        check(`${name}: mapa ma żółtą obwódkę`, (await page.locator('.edge.neutral').count()) > 0);
        await look('vsc');
        await until("k.phase === 'vsc-ending'");
        const ending = await text('#control');
        await until("k.phase === 'none'");
        const green = await text('#control');
        check(
          `${name}: zapowiedź końca VSC, potem zielona flaga`,
          /koni|koń/i.test(ending) && /zielona/i.test(green),
          `${ending} / ${green}`,
        );
        await look('zielona');
        await g.frames(60);
        check(`${name}: zielony pasek sam znika`, !(await text('#control')));

        // ---- Safety Car w Monako
        await start('safety-car');
        check(
          `${name}: Safety Car czeka zaparkowany, bez podpisu i bez wiersza w tabeli`,
          (await page.evaluate(() => window.pitwall.view.safetyCar.g.visible)) &&
            !(await page.locator('#tower .safety').count()) &&
            !(await page.locator('.tag.safety:visible').count()),
        );
        check(`${name}: gra sama wysyła Safety Car`, await until("k.phase === 'sc'"));
        await until('k.safetyCar && !k.safetyCar.pit');
        await g.frames(10);
        const sc = await text('#control');
        check(`${name}: pasek mówi o Safety Carze`, /safety car/i.test(sc) && banned(sc), sc);
        check(
          `${name}: tabela i mapa pokazują Safety Car`,
          (await page.locator('#tower .safety').count()) === 1 &&
            (await page.locator(':is(.trackmap, .tmap) .safety').count()) > 0,
        );
        await look('sc');
        await page.evaluate(() => window.pitwall.watch('#sc'));
        await until('p.session.race.cars.every((c) => c.out || c.pit || k.safetyCar.distance - c.distance < 250)');
        await g.frames(20);
        await look('za-sc');
        const stats = await page.evaluate(() => window.pitwall.view.stats);
        check(
          `${name}: można oglądać Safety Car`,
          /Safety Car/.test(await text('#watching')) && (await page.evaluate(() => window.pitwall.follow)) === '#sc',
          await text('#watching'),
        );
        check(
          `${name}: obraz z Safety Carem jest lekki`,
          stats.calls < 180 && stats.triangles < 700000,
          `${stats.calls} poleceń, ${stats.triangles} trójkątów`,
        );
        check(`${name}: Safety Car zjeżdża`, await until("k.phase === 'sc-in'"));
        await look('zjezdza');
        check(`${name}: restart i zielona flaga`, await until("k.phase === 'none'"));
        await until('k.safetyCar.pit');
        await until("k.safetyCar.pit.phase === 'stop'");
        await g.frames(3);
        check(
          `${name}: po zjeździe kamera wraca do mojego auta`,
          (await page.evaluate(() => window.pitwall.follow)) === 'prz',
        );
        check(`${name}: wyścig kończy się normalnie`, Number.isFinite(await g.finishRace(500)));
        check(`${name}: panele się nie zasłaniają i nic nie jest ucięte`, !problems.length, problems.join(' || '));
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Auto zabrane przez służby znika z ekranu w całości: bolid, podpis, pierścień i kamera. */
  async wraki() {
    await Promise.all(
      sizesOf('1366x768,390x844').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        await small(page);
        await trial(page, 'vsc');
        await g.frames(2, 1 / 60);
        const until = (ready) =>
          page.evaluate((ready) => {
            const p = window.pitwall;
            const { view } = p;
            const done = new Function('cars', `return ${ready}`);
            p.view = null;
            let n = 0;
            while (!done(p.session.race.cars) && n++ < 60 * 200) p.update(1 / 60);
            p.view = view;
            p.snapCamera = true;
            return n < 60 * 200;
          }, ready);
        const seen = (id) =>
          page.evaluate((id) => {
            const p = window.pitwall;
            for (let i = 0; i < 3; i++) p.update(1 / 60);
            p.publish();
            return { ...p.view.onScreen(id), kamera: p.follow, pierscien: p.view.ring.visible };
          }, id);
        check(`${name}: rywal rozbija auto`, await until('cars.some((c) => c.out && c.speed === 0)'));
        const id = await page.evaluate(() => window.pitwall.session.race.cars.find((c) => c.out).driverId);
        await page.evaluate((id) => window.pitwall.watch(id), id);
        const before = await seen(id);
        check(`${name}: wrak widać razem z podpisem`, before.bryla && before.podpis, JSON.stringify(before));
        await g.shot(`wraki-stoi-${width}x${height}`);
        // praca służb: ludzie i wóz albo parawan przy aucie, a potem wszystko wraca za bandę i znika
        const work = (left) =>
          until(`(() => { const { hazards } = window.pitwall.session.race.control.state;
            const h = hazards.find((x) => x.clearAt !== null); return h && h.clearAt - window.pitwall.session.race.time < ${left}; })()`);
        const crew = () => page.evaluate(() => window.pitwall.view.services);
        await work(5.7);
        await seen(id);
        const busy = await crew();
        check(
          `${name}: przy wraku pracują porządkowi`,
          busy.ludzie >= 2 && busy.wozy + busy.parawany === 1 && (busy.parawany || busy.wPowietrzu === 1),
          JSON.stringify(busy),
        );
        await g.shot(`wraki-sluzby-${width}x${height}`);
        check(`${name}: służby zabierają auto`, await until('cars.some((c) => c.out?.cleared)'));
        const after = await seen(id);
        check(`${name}: znika bolid i podpis`, !after.bryla && !after.podpis, JSON.stringify(after));
        check(`${name}: kamera wraca do mojego auta`, after.kamera === 'prz' && after.pierscien, after.kamera);
        await g.shot(`wraki-zabrany-${width}x${height}`);
        await page.evaluate(() => {
          const p = window.pitwall;
          const { view } = p;
          p.view = null;
          for (let i = 0; i < 60 * 10; i++) p.update(1 / 60);
          p.view = view;
        });
        await seen(id);
        const quiet = await crew();
        check(
          `${name}: po pracy przy torze nie zostaje nikt i nic`,
          Object.values(quiet).every((n) => n === 0),
          JSON.stringify(quiet),
        );
        await page.evaluate(() => window.pitwall.setShot('full'));
        check(`${name}: na widoku całego toru też go nie ma`, !(await seen(id)).podpis);
        await page.evaluate(() => window.pitwall.reportBug());
        const [w] = await page.evaluate(() => window.pitwall.caught.facts.wraki);
        check(
          `${name}: zgłoszenie F8 ma oś czasu wraku`,
          w?.auto === id && w.zabrany > w.praca && w.praca >= w.decyzjaO && w.bryla === false && w.podpis === false,
          JSON.stringify(w),
        );
        // powtórka: chwila z pracą służb, a po cofnięciu przed zabranie auto znów stoi na torze
        await page.evaluate(() => window.pitwall.closeReport());
        await g.finishRace(600);
        await page.evaluate(() => {
          const p = window.pitwall;
          if (p.podium) p.closePodium();
          p.openReplay();
          // przeliczenie całego zapisu bez rysowania pustych klatek
          while (!p.replay.tape.prepare(500));
          for (let i = 0; i < 3; i++) p.update(1 / 60);
          p.publish();
        });
        // telefon w pionie nie ma miejsca na listę chwil
        if (width > height) await page.click('.chwile >> text=Służby zabierają bolid');
        else
          await page.evaluate(() => {
            const p = window.pitwall;
            p.openMoment(p.replay.tape.moments.find((m) => m.kind === 'services'));
          });
        const replayed = (seconds) =>
          page.evaluate((seconds) => {
            const p = window.pitwall;
            const m = p.replay.tape.moments.find((m) => m.kind === 'services');
            p.seekReplay(m.step + seconds * 60);
            p.snapCamera = true;
            for (let i = 0; i < 3; i++) p.update(1 / 60);
            p.publish();
            const { bryla } = p.view.onScreen(m.who);
            return { bryla, kamera: p.angle, auto: p.follow === m.who, ...p.view.services };
          }, seconds);
        const during = await replayed(-5.7);
        await g.shot(`wraki-powtorka-${width}x${height}`);
        const [later, again] = [await replayed(20), await replayed(-5.7)];
        check(
          `${name}: powtórka pokazuje pracę służb z kamery przy torze`,
          during.bryla && during.ludzie >= 2 && during.kamera === 'side' && during.auto,
          JSON.stringify(during),
        );
        check(`${name}: w powtórce po zabraniu nic nie zostaje`, !later.bryla && !later.ludzie, JSON.stringify(later));
        check(`${name}: po cofnięciu wrak i służby wracają`, again.bryla && again.ludzie === during.ludzie);
        check(`${name}: jest napis Powtórka`, /powtórka/i.test(await page.innerText('#powtorka .znak')));
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Baner DRS: tekst naprawdę widoczny na ekranie, na każdym rozmiarze okna. */
  async baner() {
    await banners(sizesOf('1280x720,1366x768,1920x1080,2560x1440,844x390,390x844'), async (x) => {
      const { name, touch, g, page, banner, look, until } = x;
      await race(page);
      await page.evaluate(() => {
        const p = window.pitwall;
        p.setDrsMode('manual');
        p.start({ laps: 8 });
        p.setTempo('attack');
      });
      await g.frames(2, 1 / 60);
      check(`${name}: zaczyna się 2. okrążenie`, await until("r.car('prz').lap === 2"));
      await g.frames(3, 1 / 60);
      const open = await banner();
      check(`${name}: na 2. okrążeniu plansza mówi „DRS dostępny”`, /^DRS dostępny/i.test(open), open);
      await look('drs-dostepny');
      check(
        `${name}: auto dostaje zgodę na DRS`,
        (await until("drs.status === 'outside' && r.car('prz').lap > 1")) &&
          (await until("drs.status === 'ready' && !drs.now")),
      );
      check(`${name}: przed strefą skrzydło nie jest jeszcze gotowe`, !/gotowe/i.test(await banner()), await banner());
      check(`${name}: auto wjeżdża w strefę`, await until('drs.now'));
      const call = await banner();
      const wanted = /^Strefa DRS\s+skrzydło gotowe$/i;
      check(`${name}: planszę „Strefa DRS” widać na ekranie`, wanted.test(call), call);
      const marked = await page.evaluate(() => {
        const s = getComputedStyle(document.querySelector('#c-drs'));
        const b = getComputedStyle(document.querySelector('#c-drs'), '::before');
        return s.outlineWidth !== '0px' && s.outlineStyle !== 'none' ? s.outlineWidth : b.boxShadow;
      });
      check(`${name}: przycisk DRS jest podświetlony`, /px/.test(marked), marked);
      await look('dostepny');
      // próba kontrolna: bez banera to samo sprawdzenie musi wypaść źle
      await page.addStyleTag({ content: '#notice { display: none !important; }' }).then(async (tag) => {
        check(`${name}: próba kontrolna wykrywa brak banera`, !wanted.test(await banner()));
        await tag.evaluate((e) => e.remove());
      });
      // rywal na ekranie, a plansza nadal dotyczy mojego auta
      await page.evaluate(() => (window.pitwall.watch('lem'), window.pitwall.publish()));
      check(
        `${name}: przy oglądaniu rywala mówi, o czyim aucie`,
        /^Twój bolid: Strefa DRS/i.test(await banner()),
        await banner(),
      );
      await look('ogladanie');
      await page.evaluate(() => (window.pitwall.backToMe(), window.pitwall.publish()));
      if (touch) await page.tap('#c-drs');
      else await page.keyboard.press('d');
      await g.frames(2, 1 / 60);
      check(`${name}: po naciśnięciu skrzydło jest aktywne`, /^DRS aktywny/i.test(await banner()), await banner());
      await look('aktywny');
      // zbieg: strefa, żółta flaga i zamówiony zjazd
      await until("drs.now && r.car('prz').lap > 1");
      await page.evaluate(() => {
        const p = window.pitwall;
        const r = p.session.race;
        r.officials.state.yellow[r.officials.sectorOf(r.car('prz').distance)] = r.time + 5;
        p.update(1 / 60);
        p.publish();
      });
      const flag = (await words(page, '#yellow')).replace(/\s+/g, ' ');
      check(
        `${name}: żółta flaga ma nazwę zakrętu i zabiera planszę DRS`,
        /flaga .+, zakaz wyprzedzania/i.test(flag),
        flag,
      );
      check(`${name}: pod żółtą flagą nie ma planszy o DRS`, !/DRS/.test(await banner()), await banner());
      await look('zolta');
    });
  },

  /** Wypadek, neutralizacja i służby naraz, a potem powrót do gry. */
  async 'baner-wypadek'() {
    await banners(sizesOf('1280x720,1366x768,1920x1080,2560x1440,844x390,390x844'), async (x) => {
      const { name, g, page, banner, look, until } = x;
      await trial(page, 'vsc');
      await g.frames(2, 1 / 60);
      await until('r.events.some((e) => e.kind === "retired")');
      const crash = await banner();
      check(`${name}: wypadek ma miejsce i nazwisko`, /^Wypadek: \S+/i.test(crash), crash);
      await look('wypadek');
      await until('r.control.state.hazards.some((h) => h.clearAt !== null)');
      check(`${name}: widać, że pracują służby`, /^Służby usuwają bolid/i.test(await banner()), await banner());
      await look('sluzby');
      await until('r.cars.some((c) => c.out?.cleared)');
      check(`${name}: po pracy służb wrak jest usunięty`, /^Wrak usunięty/i.test(await banner()), await banner());
      await look('usuniety');
      // powrót do gry nie odtwarza dawnych banerów
      await until('!p.notices.current');
      await page.evaluate(() => {
        const p = window.pitwall;
        p.notices.reset();
        p.eventsRead = 0;
        p.update(1 / 60);
        p.publish();
      });
      check(`${name}: po powrocie do gry nie wracają stare powiadomienia`, (await banner()) === '', await banner());
    });
  },

  /** Zmienna pogoda wybrana w menu: prognoza przed startem, mapa i strategia w wyścigu, zjazd po przejściówki i suchy koniec. */
  async zmienna() {
    await Promise.all(
      sizesOf('1366x768,390x844,844x390').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const big = width >= 1100;
        const g = await open({ width, height });
        const { page } = g;
        await small(page);
        const text = async (id) => (await words(page, id)).replace(/\s+/g, ' ').trim();
        const problems = [];
        const look = async (where) => {
          const r = await inspect(page);
          for (const k of ['overlaps', 'outside', 'cut'])
            if (r[k].length) problems.push(`${where} ${k}: ${r[k].join('; ')}`);
          await g.shot(`zmienna-${where}-${width}x${height}`);
        };
        const until = (ready) =>
          page.evaluate((ready) => {
            const p = window.pitwall;
            const { view } = p;
            const done = new Function('p', 'r', 'me', 'sky', `return ${ready}`);
            p.view = null;
            let n = 0;
            const { race } = p.session;
            while (!done(p, race, race.car('prz'), race.conditions) && n++ < 60 * 900) p.update(1 / 60);
            p.view = view;
            p.snapCamera = true;
            for (let i = 0; i < 2; i++) p.update(1 / 60);
            p.publish();
            return n < 60 * 900;
          }, ready);
        await tab(page, 'gp');
        await page.click('[data-track=monza]');
        await page.click('[data-weather=dynamic]');
        await page.fill('#laps-number', '14');
        await page.press('#laps-number', 'Tab');
        await page.click('.gpo summary');
        await page.selectOption('#pick-sky', 'cycle');
        const told = await text('[data-forecast]');
        check(`${name}: przed startem widać prognozę`, /deszcz|ulewa|mżawka|padać/i.test(told), told);
        await page.click('.choose');
        await g.shot(`zmienna-opony-${width}x${height}`);
        await page.click('.go');
        await page.waitForFunction(() => window.pitwall.screen === 'race' && !window.pitwall.building, null, {
          polling: 50,
          timeout: 90000,
        });
        check(`${name}: deszcz nadchodzi i woda zostaje na torze`, await until('sky.rain > 0.3 && sky.water > 0.3'));
        await g.frames(1);
        const now = await page.evaluate(() => {
          const { weather, drs } = window.pitwall.getSnapshot();
          return { ...weather, water: weather.water.length, drs: drs?.text ?? '' };
        });
        check(`${name}: na mokrym DRS jest wyłączony`, now.drsShut, JSON.stringify(now));
        const map = await text(big ? '#map, #mini' : '#mini');
        check(
          `${name}: ekran mówi, jak pada i jaki jest tor`,
          /mżawka|deszcz|ulewa/.test(await text('body')) && /tor (wilgotny|mokry|zalany)/.test(await text('body')),
          map.slice(0, 80),
        );
        await look('deszcz');
        if (big) {
          await page.evaluate(() =>
            [...document.querySelectorAll('#pit button')].find((b) => /Strategia/.test(b.textContent)).click(),
          );
          await g.frames(1);
          const plan = await text('#strategy');
          check(
            `${name}: strategia pokazuje pogodę i przejściówki`,
            /Pogoda/.test(plan) && /Przejściowe/.test(plan) && /Woda na torze/.test(plan),
            plan.slice(0, 160),
          );
          await look('strategia');
          await page.keyboard.press('Escape');
        }
        await page.evaluate(() => {
          const p = window.pitwall;
          p.session.race.car('prz').box ?? p.box('I', p.session.race.car('prz').lap);
        });
        check(
          `${name}: mechanicy zakładają zamówione przejściówki`,
          (await until("me.pits.length > 0 && !me.pit && me.tyres.compound === 'I'")) &&
            (await page.evaluate(() => window.pitwall.session.race.car('prz').pits[0].compound)) === 'I',
        );
        check(
          `${name}: po deszczu linia schnie i DRS wraca`,
          await until('r.time > 500 && !sky.rain && sky.water < 0.06'),
        );
        await until('r.drs.state.enabled');
        await g.frames(1);
        check(`${name}: DRS znów działa`, !(await page.evaluate(() => window.pitwall.getSnapshot().weather.drsShut)));
        await look('schnie');
        check(`${name}: panele się nie nakładają`, !problems.length, problems.join(' | '));
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Trening z programem i wnioskami, kwalifikacje z przerwaną próbą i odprawa przed wyścigiem. */
  async trening() {
    await Promise.all(
      sizesOf('1366x768,844x390').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height, touch: height < 500 });
        const { page } = g;
        const play = playing(page);
        const text = async (selector) => (await page.innerText(selector)).replace(/\s+/g, ' ');
        const enter = async () => {
          await page.click('.pri.go');
          await built(page);
          await small(page);
          await g.frames(2);
        };
        const look = async (shot, where) => {
          await g.frames(3);
          const { overlaps, outside, cut } = await inspect(page);
          const faults = [...overlaps, ...outside, ...cut];
          check(`${name}: ${where}, panele mieszczą się i nie nachodzą na siebie`, !faults.length, faults.join('; '));
          await g.shot(`trening-${shot}-${width}`);
        };
        await small(page);
        await page.evaluate(() => (location.hash = '#gp'));
        await page.waitForSelector('[data-format=race]');
        await page.click('[data-track=monza]');
        await page.click('[data-cars="10"]');
        await page.click('[data-format=full]');
        await page.check('#pick-practice');
        await page.click('.pri.choose');
        await page.waitForSelector('.pri.go');
        await enter();
        check(`${name}: w treningu są trzy programy`, (await page.locator('[data-program]').count()) === 3);
        await page.click('[data-program=race]');
        await page.click('#ses-run [data-tyre=M]');
        await look('garaz', 'garaż');
        await page.click('#ses-go');
        check(`${name}: auto wyjeżdża`, (await play(60, 'out')) < 60);
        await look('wyjazd', 'okrążenie wyjazdowe');
        check(`${name}: przed linią jest przygotowanie`, (await play(200, 'prep')) < 200);
        await look('przygotowanie', 'przygotowanie');
        check(`${name}: próba się zaczyna`, (await play(60, 'timed')) < 60);
        await look('proba', 'próba');
        check(`${name}: trening się kończy`, (await play(900)) < 900);
        await page.waitForSelector('#practice-study');
        check(`${name}: są trzy wnioski`, (await page.locator('#practice-study li').count()) === 3);
        console.log(`     ${await text('#practice-study')}`);
        await g.shot(`trening-wnioski-${width}`);
        await page.click('#results .go');
        await page.waitForSelector('.pri.go');

        await enter();
        await page.click('#ses-go');
        check(`${name}: kwalifikacje, próba się zaczyna`, (await play(260, 'timed')) < 260);
        await look('q1', 'próba w Q1');
        await page.click('#ses-abort');
        check(`${name}: po przerwaniu auto zostaje na torze`, (await play(5, 'abort')) < 5);
        await look('przerwana', 'przerwana próba');
        check(`${name}: i zaczyna następną`, (await play(260, 'timed')) < 260);
        await play(200, 'in');
        await page.click('#ses-auto');
        check(`${name}: kwalifikacje się kończą`, (await play(2400)) < 2400);
        await page.click('#results .go');
        await page.waitForSelector('#race-brief');
        const brief = await text('#race-brief');
        check(`${name}: odprawa ma radę i drugą możliwość`, /Radzi inżynier.*Druga możliwość/.test(brief), brief);
        await page.locator('#race-brief').scrollIntoViewIfNeeded();
        await g.shot(`trening-odprawa-${width}`);
        const chosen = await page.getAttribute('#race-brief [aria-pressed=true]', 'data-tyre');
        const advised = await page.getAttribute('#race-brief .brief', 'data-first');
        check(`${name}: zaznaczone są opony z rady`, chosen === advised, `${chosen} ${advised}`);
        await enter();
        check(
          `${name}: na tych oponach auto rusza`,
          (await page.evaluate(() => window.pitwall.session.race.car('prz').tyres.compound)) === chosen,
        );
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Cały weekend ze sprintem na 5 aut: od wyboru w menu po punkty, z odświeżaniem strony między sesjami. */
  async weekend() {
    const [width, height] = sizesOf('1366x768')[0];
    const g = await open({ width, height });
    const { page } = g;
    const texts = (selector) => page.locator(selector).allInnerTexts();
    const flat = (list) => list.map((t) => t.replace(/\s+/g, ' ').trim());
    const play = playing(page);
    const inRace = async () => {
      await built(page);
      await small(page);
      await g.frames(2);
    };
    const enter = async (label) => {
      await page.click('.pri.go');
      await inRace();
      check(`${label}: sesja się zaczyna`, (await g.state()) !== null);
    };
    const reload = async () => {
      await page.reload();
      await page.waitForFunction(() => window.pitwall?.view, null, { polling: 100 });
    };
    await small(page);
    await page.evaluate(() => (location.hash = '#gp'));
    const first = await page.waitForSelector('[data-format=race]');
    check('szybki wyścig jest wybrany na początku', (await first.getAttribute('aria-pressed')) === 'true');
    check('przy szybkim wyścigu nie ma programu weekendu', (await page.locator('.prog').count()) === 0);
    await page.click('[data-track=spielberg]');
    await page.click('[data-cars="5"]');
    await page.click('[data-format=sprint]');
    const plan = flat(await texts('.prog li'));
    check(
      'menu pokazuje kolejność, czas, dystans i punkty',
      plan.length === 5 &&
        /Sprint 3 okrążenia.*punkty: 8/.test(plan[1]) &&
        /Wyścig 6 okrążeń.*punkty: 25/.test(plan[3]),
      plan.join(' | '),
    );
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll('.format *')]
        .filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map((e) => e.textContent),
    );
    check('wybór przebiegu mieści się w oknie', !wide.length, wide.join('; '));
    await g.shot('weekend-menu');
    await page.click('.pri.choose');
    await page.waitForSelector('.pri.go');
    check('przed weekendem nie wybiera się pola startowego', (await page.locator('[data-place]').count()) === 0);
    await g.shot('weekend-zapowiedz');

    // kwalifikacje do sprintu: jedno okrążenie, każdy osobno
    await enter('kwalifikacje do sprintu');
    check(
      'w sesji jest tabela czasów, a nie kolejność wyścigu',
      (await page.locator('#ses-table li').count()) === 5 && (await page.locator('#tower').count()) === 0,
    );
    await page.click('#ses-run [data-tyre=S]');
    await play(200, 'timed');
    await g.frames(3);
    check('na okrążeniu pomiarowym biegnie czas', /Okrążenie pomiarowe/.test((await texts('#ses-run'))[0]));
    const { overlaps, outside, cut: short } = await inspect(page);
    const faults = [...overlaps, ...outside, ...short];
    check('panele sesji nie nachodzą na siebie i mieszczą się w oknie', !faults.length, faults.join('; '));
    await g.shot('weekend-okrazenie');
    check('sesja sama się kończy', (await play(400)) < 400);
    await page.waitForSelector('#session-table');
    const lap = flat(await texts('#session-table tbody tr'));
    check('każdy ma czas', lap.length === 5 && lap.every((t) => /\d:\d\d,\d{3}/.test(t)), lap.join(' | '));
    await g.shot('weekend-wyniki');
    await page.click('.pri.go');
    const slots = flat(await texts('.slots li'));
    check(
      'pola startowe sprintu: każde jest zajęte raz',
      slots.map((t) => t.split(' ')[0]).join('') === '12345',
      slots.join(' | '),
    );
    await g.shot('weekend-pola');

    // zamknięta gra wraca do tego samego miejsca
    await reload();
    await page.evaluate(() => (location.hash = '#menu'));
    await page.click('text=Kontynuuj weekend');
    await page.waitForSelector('.slots li');
    check('po odświeżeniu te same pola startowe', flat(await texts('.slots li')).join() === slots.join());
    await small(page);
    await enter('sprint');
    // pierwsza sekunda po światłach: kolejność na torze to jeszcze kolejność pól
    const order = await page.evaluate(() =>
      window.pitwall.session.race.cars
        .toSorted((a, b) => b.distance - a.distance)
        .map((c) => window.pitwall.people[c.driverId].name),
    );
    check(
      'sprint rusza z pól z kwalifikacji',
      slots.every((t, i) => t.includes(order[i])),
      order.join(),
    );
    check('sprint ma 3 okrążenia', (await page.evaluate(() => window.pitwall.session.race.config.laps)) === 3);
    check('sprint się kończy', (await g.finishRace(500)) < 500);
    await page.click('.pri.go');
    await page.waitForSelector('#weekend-points');
    const sprint = await page.evaluate(() =>
      window.pitwall.weekend.results.find((r) => r.id === 'sprint').rows.map((r) => r.points),
    );
    check(
      'punkty sprintu: 8, 7, 6, 5, 4 dla kolejnych miejsc na mecie',
      sprint.reduce((a, b) => a + b, 0) <= 30 && sprint[0] === 8,
      sprint.join(),
    );

    // pełne kwalifikacje: Q1 z własnym wyjazdem, zapis w przerwie, potem inżynier
    await enter('kwalifikacje');
    await page.click('#ses-run [data-tyre=M]');
    await page.click('#ses-go');
    await play(60, 'out');
    await g.frames(2);
    check(
      'wyjazd na wybranych oponach',
      (await page.evaluate(() => window.pitwall.session.race.car('prz').tyres.compound)) === 'M',
    );
    await play(200, 'timed');
    await g.frames(3);
    check(
      'kwalifikacje: okrążenie pomiarowe ma tempo i zjazd',
      (await page.locator('#c-attack').count()) === 1 && (await page.locator('#ses-box').count()) === 1,
    );
    await g.shot('weekend-q1');
    check('Q1 się kończy', (await play(900, 'break')) < 900);
    await g.frames(3);
    const cut = await page.evaluate(() => window.pitwall.session.race.session.state.parts?.length ?? 0);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pitwall-weekend') ?? 'null'));
    check('przerwa po Q1 jest zapisana', !!saved, `${cut}`);
    await reload();
    await page.evaluate(() => (location.hash = '#weekend'));
    await page.waitForSelector('.pri.go');
    check('po powrocie zaczyna się od Q2', /od części Q2/.test((await texts('.lead'))[0]), (await texts('.lead'))[0]);
    await small(page);
    await enter('Q2 po wczytaniu');
    await play(30, 'next');
    const part = await page.evaluate(() => window.pitwall.session.race.session.state.part);
    check('trwa Q2', part === 1, String(part));
    if (await page.locator('#ses-auto').count()) await page.click('#ses-auto');
    check('kwalifikacje się kończą', (await play(2400)) < 2400);
    await page.waitForSelector('#session-table');
    await g.shot('weekend-q-wyniki');
    const table = flat(await texts('#session-table tbody tr'));
    check('tabela ma trzy części', (await page.locator('#session-table th').count()) === 6, table.join(' | '));
    await page.click('.pri.go');
    check('pola głównego wyścigu nie biorą się ze sprintu', flat(await texts('.slots li')).length === 5);
    await enter('wyścig');
    check('wyścig ma 6 okrążeń', (await page.evaluate(() => window.pitwall.session.race.config.laps)) === 6);
    check('wyścig się kończy', (await g.finishRace(900)) < 900);
    await page.click('.pri.go');
    await page.waitForFunction(() => /koniec weekendu/.test(document.querySelector('h1')?.textContent ?? ''), null, {
      polling: 100,
    });
    const sums = flat(await texts('#weekend-points tbody tr'));
    const right = sums.every((t) => {
      const [a, b, c] = t.split(' ').slice(-3).map(Number);
      return a + b === c;
    });
    check('punkty weekendu to sprint i wyścig razem', sums.length === 5 && right, sums.join(' | '));
    await g.shot('weekend-koniec');
    await reload();
    await page.evaluate(() => (location.hash = '#weekend'));
    await page.waitForSelector('#weekend-points');
    check(
      'odświeżenie nie dopisuje punktów drugi raz',
      flat(await texts('#weekend-points tbody tr')).join() === sums.join(),
    );
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    await g.browser.close();
  },

  /** Noc i ulewa wybrane w menu prawdziwymi kliknięciami, scenariusz z wypadkiem, a potem dzień i sucho bez śladu deszczu. */
  async pogoda() {
    await Promise.all(
      sizesOf('1366x768,390x844,844x390').map(async ([width, height]) => {
        const name = `${width}×${height}`;
        const g = await open({ width, height });
        const { page } = g;
        await small(page);
        const text = async (id) => (await words(page, id)).replace(/\s+/g, ' ').trim();
        const problems = [];
        const look = async (where) => {
          const r = await inspect(page);
          for (const k of ['overlaps', 'outside', 'cut'])
            if (r[k].length) problems.push(`${where} ${k}: ${r[k].join('; ')}`);
          await g.shot(`pogoda-${where}-${width}x${height}`);
        };
        const until = (ready) =>
          page.evaluate((ready) => {
            const p = window.pitwall;
            const { view } = p;
            const done = new Function('p', 'r', 'crashed', `return ${ready}`);
            const crashed = () => p.session.race.cars.find((c) => c.trouble?.cause === 'crash');
            p.view = null;
            let n = 0;
            while (!done(p, p.session.race, crashed()) && n++ < 60 * 400) p.update(1 / 60);
            p.view = view;
            p.snapCamera = true;
            for (let i = 0; i < 2; i++) p.update(1 / 60);
            p.publish();
            return n < 60 * 400;
          }, ready);
        const built = () =>
          page.waitForFunction(() => !window.pitwall.building, null, { polling: 100, timeout: 90000 });
        const scene = () =>
          page.evaluate(() => {
            const { view, session } = window.pitwall;
            const { race } = session;
            return {
              mood: { ...view.mood },
              tyres: [...new Set(race.cars.map((c) => c.tyres.compound))].join(),
              drs: race.drs.state.enabled,
              marks: view.marks.length,
              drops: view.rain.mesh?.visible ?? null,
              lamps: view.floods.length > 0,
              scenario: race.config.scenario,
            };
          });
        await race(
          page,
          '[data-track=monaco]',
          '[data-timeofday=night]',
          '[data-weather=rain]',
          '[data-scenario=crash]',
        );
        await g.frames(3, 1 / 60);
        const wet = await scene();
        check(
          `${name}: menu włącza noc, ulewę i scenariusz`,
          wet.mood.night && wet.mood.rain && wet.scenario === 'crash' && wet.lamps,
          JSON.stringify(wet),
        );
        check(
          `${name}: wszyscy na W i bez DRS`,
          wet.tyres === 'W' && !wet.drs && !wet.marks,
          `${wet.tyres}, znaków DRS ${wet.marks}`,
        );
        await until("r.car('prz').distance > 500");
        const lamp = await page.evaluate(() => {
          const p = window.pitwall;
          const seen = [];
          for (let i = 0; i < 40; i++) {
            p.update(1 / 20);
            seen.push(p.view.cars.get('prz').model.lights.emissive.r);
          }
          return [
            Math.min(...seen),
            Math.max(...seen),
            seen.filter((x, i) => i && Math.abs(x - seen[i - 1]) > 0.3).length,
          ];
        });
        check(`${name}: czerwone światło mruga`, lamp[1] > lamp[0] + 0.5 && lamp[2] >= 4, lamp.join());
        await g.frames(1);
        await look('noc-ulewa');
        // nie wystarczy, że deszcz jest włączony: liczy się, ile obrazu wyraźnie się od niego zmienia
        const seen = await page.evaluate(() => {
          const { scene, camera, renderer, rain } = window.pitwall.view;
          const gl = renderer.getContext();
          const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
          const picture = (on) => {
            rain.mesh.visible = on;
            renderer.render(scene, camera);
            const rgba = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
            return rgba;
          };
          const dry = picture(false);
          const wet = picture(true);
          let clear = 0;
          for (let i = 1; i < wet.length; i += 4) if (Math.abs(wet[i] - dry[i]) > 25) clear++;
          return (100 * clear) / (w * h);
        });
        check(`${name}: krople deszczu wyraźnie widać`, seen > 0.4, `${seen.toFixed(2)}% obrazu`);
        const sheet = await page.locator('#pit').innerText();
        check(
          `${name}: do wyboru w boksie są tylko deszczowe`,
          /deszczowe/i.test(sheet) && !/miękkie|pośrednie|twarde/i.test(sheet),
          sheet.replace(/\s+/g, ' ').slice(0, 90),
        );
        check(`${name}: w połowie wyścigu bolid gry wypada z trasy`, await until('crashed'));
        const film = await page.evaluate(() => document.querySelector('#tags').classList.contains('off'));
        check(`${name}: kamera pokazuje wypadek`, film);
        await until('crashed.out && r.time > crashed.out.at + 1');
        check(`${name}: komunikat o wypadku`, /Wypadek!/.test(await text('body')));
        check(`${name}: urwane koło leży osobno`, await page.evaluate(() => window.pitwall.view.loose.g.visible));
        await look('wypadek');
        check(`${name}: wyjeżdża Safety Car`, await until('r.control.onTrack'));
        await look('safety-car');
        check(`${name}: wyścig kończy się normalnie`, Number.isFinite(await g.finishRace(500)));
        const results = await text('#results');
        check(`${name}: wyniki mówią o nocy i ulewie`, /noc, ulewa/i.test(results), results.slice(0, 80));
        // ten sam tor w dzień i na sucho
        await page.evaluate(() => window.pitwall.start({ timeOfDay: 'day', weather: 'dry', scenario: 'none' }));
        await built();
        await g.frames(3, 1 / 60);
        const dry = await scene();
        check(
          `${name}: po deszczu nie zostaje nic`,
          !dry.mood.night &&
            !dry.mood.rain &&
            dry.tyres === 'M' &&
            dry.drs &&
            dry.marks > 0 &&
            !dry.drops &&
            !dry.lamps &&
            dry.scenario === 'none',
          JSON.stringify(dry),
        );
        check(
          `${name}: koło z poprzedniego wyścigu zniknęło`,
          !(await page.evaluate(() => window.pitwall.view.loose.g.visible)),
        );
        await look('dzien-sucho');
        check(`${name}: panele się nie zasłaniają i nic nie jest ucięte`, !problems.length, problems.join(' || '));
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  /** Wybór charakterów przed startem, dziennik decyzji własnego kierowcy i pasek poleceń bez nowych przycisków. */
  async kierowca() {
    await Promise.all(
      [
        [1366, 768],
        [1920, 1080],
      ].map(async ([width, height]) => {
        const g = await open({ width, height });
        const { page } = g;
        const name = `kierowca ${width}x${height}`;
        const config = async () => (await g.state()).zapis.config;
        const grid = () => page.locator('.gridc').innerText();
        const rules = async (choice) => {
          // z pól startowych wraca się przyciskiem „Wstecz”
          if (await page.locator('.gridc').count()) await page.click('a[href="#gp"]');
          else await tab(page, 'gp');
          await page.click('.gpo summary');
          const before = await page.inputValue('#pick-characters');
          await page.selectOption('#pick-characters', choice);
          await page.click('.choose');
          await page.waitForSelector('.gridc');
          return before;
        };
        const go = async () => {
          await page.click('.go');
          await page.waitForFunction(() => window.pitwall.screen === 'race' && !window.pitwall.building, null, {
            polling: 50,
            timeout: 90000,
          });
        };
        check(
          `${name}: domyślnie wszyscy są równi`,
          (await rules('equal')) === 'equal' && !/strateg|agresywny/.test(await grid()),
        );
        await rules('varied');
        const seen = await grid();
        check(
          `${name}: charaktery widać przed startem`,
          /strateg/.test(seen) && /agresywny/.test(seen) && /obrony/.test(seen),
          seen.replace(/\s+/g, ' '),
        );
        const cut = await page.evaluate(
          () =>
            [...document.querySelectorAll('.gridc li, .gridc small')].filter((e) => e.scrollWidth > e.clientWidth + 1)
              .length,
        );
        check(`${name}: napisy na liście się mieszczą`, cut === 0, `uciętych ${cut}`);
        await g.shot(`kierowca-menu-${width}`);
        await go();
        const { grid: field } = await config();
        check(
          `${name}: wyścig ma cztery charaktery`,
          new Set(field.map((e) => e.persona)).size === 4,
          field.map((e) => `${e.driverId} ${e.persona}`).join(', '),
        );
        await page.evaluate(() => (window.pitwall.setTempo('attack'), window.pitwall.toggleDiagnostics()));
        await g.driveTo(9000);
        const diary = (await g.state()).decyzjeMojegoKierowcy;
        check(
          `${name}: dziennik ma decyzje własnego kierowcy i tylko jego`,
          diary.length > 0 && diary.every((d) => d.driverId === 'prz' && d.options.length && d.why),
          `${diary.length} decyzji`,
        );
        const window2 = await page.locator('#diag').innerText();
        check(`${name}: okno F2 pokazuje porównanie torów`, /Porównanie/.test(window2) && /%/.test(window2));
        await g.shot(`kierowca-f2-${width}`);
        check(`${name}: wyścig dojeżdża do mety`, Number.isFinite(await g.finishRace(400)));
        // kolejny wyścig z równymi szansami
        await page.evaluate(() => window.pitwall.toStartScreen());
        await g.frames(1);
        check(`${name}: wybór jest zapamiętany`, (await rules('equal')) === 'varied');
        await go();
        check(
          `${name}: po powrocie do równych szans nikt nie ma charakteru`,
          (await config()).grid.every((e) => !e.persona),
        );
        check(`${name}: bez błędów w konsoli`, !g.errors.length, g.errors.join('; '));
        await g.browser.close();
      }),
    );
  },

  async zgloszenie() {
    const { execFileSync } = await import('node:child_process');
    const { readFileSync, writeFileSync } = await import('node:fs');
    const folder = mkdtempSync(join(tmpdir(), 'pitwall-zgloszenie-'));
    const g = await open({ width: 1366, height: 768 });
    const { page } = g;
    const saves = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    // nazwa gracza i ścieżka w komunikacie błędu nie mogą trafić do pliku
    await page.evaluate(() => window.pitwall.setNick('Tajniak77'));
    await race(page);
    await page.evaluate(() => {
      window.pitwall.setTempo('attack');
      console.warn('próba C:\\Users\\Jan Tajny\\Desktop\\gra.html Tajniak77 http://192.0.2.7:8080/?pokoj=SEKRET');
    });
    await g.driveTo(1500);
    await page.evaluate(() => window.pitwall.setTempo('save'));
    await g.driveTo(2600);
    const before = await saves();
    await page.keyboard.press('F8');
    await page.waitForSelector('#zgloszenie textarea');
    const step = await page.evaluate(() => window.pitwall.session.race.step);
    await page.keyboard.type('1 auto wjechało w bandę, kod q b e');
    await g.frames(5);
    check(
      'w grze solo czas stoi, dopóki okno jest otwarte',
      (await page.evaluate(() => window.pitwall.session.race.step)) === step,
    );
    check('pisanie opisu nie wydaje poleceń', (await g.state()).zapis.commands.at(-1).tempo === 'save');
    await g.shot('zgloszenie-okno');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#zgloszenie .pri')]);
    const path = join(folder, file.suggestedFilename());
    await file.saveAs(path);
    check(
      'plik ma nazwę BugReport z datą',
      /^BugReport-\d{4}-\d\d-\d\d-\d{6}\.zip$/.test(file.suggestedFilename()),
      file.suggestedFilename(),
    );
    const list = execFileSync(
      'python3',
      [
        '-I',
        '-c',
        'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip()); print("\\n".join(z.namelist())); z.extractall(sys.argv[2])',
        path,
        folder,
      ],
      { encoding: 'utf8' },
    )
      .trim()
      .split('\n');
    check(
      'paczka jest poprawna i kompletna',
      list.join() === 'None,opis.txt,obraz.png,raport.json,historia.json,wyscig.json,JAK-ODTWORZYC.txt',
      list.join(', '),
    );
    const text = ['opis.txt', 'raport.json', 'historia.json', 'wyscig.json', 'JAK-ODTWORZYC.txt']
      .map((n) => readFileSync(join(folder, n), 'utf8'))
      .join('\n');
    const found = ['Tajniak77', 'Jan Tajny', 'Users', '192.0.2', 'SEKRET', 'file://', '/home/'].filter((w) =>
      text.includes(w),
    );
    check('w pliku nie ma nazwy gracza, folderów ani adresów', !found.length, found.join());
    const facts = JSON.parse(readFileSync(join(folder, 'raport.json'), 'utf8'));
    const past = JSON.parse(readFileSync(join(folder, 'historia.json'), 'utf8'));
    check(
      'raport ma stan aut, sprzęt, płynność i komunikaty',
      facts.auta.length === CARS && !!facts.sprzet.karta && !!facts.obraz && facts.bledy.some((b) => /próba/.test(b)),
    );
    check('obraz ma widok 3D i panele', facts.obrazZPanelami === true);
    const span = (past.at(-1).krok - past[0].krok) / 60;
    check(
      'historia obejmuje ostatnie 20 sekund',
      Math.abs(span - 19.9) < 1.5 && step - past.at(-1).krok < 12,
      `${span.toFixed(1)} s`,
    );
    check('zapisy i ustawienia gracza są nietknięte', (await saves()) === before);
    if (SHOTS) writeFileSync(join(SHOTS, 'zgloszenie-obraz.png'), readFileSync(join(folder, 'obraz.png')));
    if (process.env.ZGLOSZENIE) writeFileSync(process.env.ZGLOSZENIE, readFileSync(path));
    await g.shot('zgloszenie-zapisane');
    await page.click('#zgloszenie button');
    await g.frames(3);
    check(
      'po zamknięciu wyścig jedzie dalej',
      !(await page.$('#zgloszenie')) && (await page.evaluate(() => window.pitwall.session.race.step)) > step,
    );
    await page.keyboard.press('F8');
    await page.waitForSelector('#zgloszenie textarea');
    await page.keyboard.press('Escape');
    check(
      'Esc zamyka okno i nie otwiera pauzy',
      await page
        .waitForFunction(() => !document.querySelector('#zgloszenie, #pauza'), null, { polling: 50, timeout: 3000 })
        .then(
          () => true,
          () => false,
        ),
    );
    // z menu nie ma czego odtwarzać, ale obraz i raport zostają
    await page.evaluate(() => window.pitwall.toStartScreen());
    await page.keyboard.press('F8');
    await page.waitForSelector('#zgloszenie textarea');
    const [other] = await Promise.all([page.waitForEvent('download'), page.click('#zgloszenie .pri')]);
    const second = join(folder, 'menu.zip');
    await other.saveAs(second);
    const names = execFileSync('python3', ['-I', '-m', 'zipfile', '-l', second], { encoding: 'utf8' });
    check('zgłoszenie z menu ma obraz, a nie ma wyścigu', /obraz\.png/.test(names) && !/wyscig\.json/.test(names));
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    await g.browser.close();
    // telefon poziomo: okno mieści się na ekranie
    const small = await open({ width: 844, height: 390, touch: true });
    await race(small.page);
    await small.page.evaluate(() => window.pitwall.reportBug());
    await small.page.waitForSelector('#zgloszenie textarea');
    const box = await small.page.locator('#zgloszenie').boundingBox();
    check(
      'okno mieści się na telefonie',
      box.y >= 0 && box.y + box.height <= 390 && box.x >= 0 && box.x + box.width <= 844,
      JSON.stringify(box),
    );
    await small.shot('zgloszenie-telefon');
    await small.browser.close();
    rmSync(folder, { recursive: true, force: true });
  },

  /** Kamery, reżyser, powtórka, prezentacja i podium, tak jak używa ich gracz. */
  async transmisja() {
    const g = await open({ width: 1280, height: 720 });
    const { page } = g;
    const snap = () => page.evaluate(() => window.pitwall.getSnapshot());
    const step = (n = 1, dt = 1 / 60) => g.frames(n, dt);
    await page.evaluate(() => window.pitwall.setPrefs({ show: true }));
    await tab(page, 'gp');
    await page.click('.choose');
    await page.click('.go');
    await built(page);
    await step(3);
    let s = await snap();
    check('start z menu zaczyna się od prezentacji toru, a wyścig czeka', s.intro?.stage === 'track' && s.step === 0);
    await g.shot('prezentacja');
    await page.click('#oprawa button');
    await step(3);
    s = await snap();
    check('pominięcie od razu zaczyna odliczanie', s.intro === null && s.step > 0 && !(await page.$('#oprawa')));
    await page.evaluate(() => window.pitwall.start({ laps: 1 }));
    await built(page);
    await step(2);
    check('rewanż i ponowny start idą bez prezentacji', (await snap()).intro === null);
    await g.driveTo(700);
    const shown = {};
    for (const [name, angle] of [
      ['Pobocze', 'side'],
      ['Bolid', 'board'],
      ['Z góry', 'air'],
      ['Śmigłowiec', 'heli'],
    ]) {
      await page.click(`#right .kamery >> text=${name}`);
      await step(2);
      shown[angle] = await page.evaluate(() => window.pitwall.view.shown);
      await g.shot(`kamera-${angle}`);
    }
    check(
      'każda kamera daje swój obraz',
      Object.entries(shown).every(([a, b]) => a === b),
      JSON.stringify(shown),
    );
    await page.keyboard.press('v');
    s = await snap();
    check('klawisz V włącza reżysera', s.director);
    await page.click('#tower li:nth-child(2) button');
    s = await snap();
    check('wybór auta przez gracza wyłącza reżysera', !s.director && s.follow === s.rows[1].id);
    await page.keyboard.press('c');
    await page.evaluate(() => window.pitwall.backToMe());
    s = await snap();
    check('powrót do siebie przywraca własny bolid i zwykłą kamerę', s.follow === s.me && s.angle === 'heli');

    // meta: podium, wyniki, powtórka
    await page.evaluate(() => {
      const g = window.pitwall;
      const { view } = g;
      g.view = null;
      for (let i = 0; i < 15600 && g.session.race.phase !== 'finished'; i++) g.update(1 / 60);
      g.view = view;
      for (let i = 0; i < 40 && !g.results; i++) g.update(0.1);
      g.publish();
    });
    s = await snap();
    check('po ostatecznych wynikach jest podium z trójką kierowców', s.podium?.rows.length === 3);
    check(
      'podium zgadza się z tabelą',
      s.podium?.rows.every((r, i) => r.id === s.record.rows[i].id),
    );
    await g.shot('podium');
    await page.keyboard.press('Escape');
    check('Esc przechodzi do wyników', !!(await page.waitForSelector('#results', { timeout: 3000 })));
    const result = () =>
      page.evaluate(() => {
        const { session, history } = window.pitwall;
        const { race } = session;
        return JSON.stringify([race.log, race.cars.map((c) => [c.driverId, c.finishTime, c.penalty]), history]);
      });
    const before = await result();
    const ready = () =>
      page.evaluate(() => {
        const g = window.pitwall;
        for (let i = 0; i < 900 && !g.replay.race; i++) g.update(1 / 60);
        for (let i = 0; i < 2; i++) g.update(1 / 60);
        g.publish();
      });
    await page.click('#obejrzyj');
    await ready();
    s = await snap();
    check(
      'powtórka ma listę chwil ze startem i metą',
      ['start', 'finish'].every((k) => s.replay.moments.some((m) => m.kind === k)),
    );
    await page.click('.chwile li:last-child button');
    await step(2);
    s = await snap();
    const { from, to } = s.replay.moments.at(-1);
    check('kliknięcie chwili przewija kilka sekund przed nią', s.replay.step >= from && s.replay.step < to);
    await g.shot('powtorka');
    await page.keyboard.press('Space');
    const still = (await snap()).replay.step;
    await step(5);
    check('pauza zatrzymuje powtórkę', (await snap()).replay.step === still);
    await page.click('.tempo >> text=0,25×');
    await page.keyboard.press('Space');
    await step(60);
    check('zwolnienie 0,25×', Math.abs((await snap()).replay.step - still - 15) <= 1);
    const bar = await page.locator('#powtorka .pasek').boundingBox();
    await page.mouse.click(bar.x + bar.width / 2, bar.y + bar.height / 2);
    s = await snap();
    check('pasek czasu przewija', Math.abs(s.replay.step / s.replay.last - 0.5) < 0.01);
    // klawisze poleceń nie mogą trafić do wyścigu
    for (const key of ['1', '3', 'q', 'e', 'b', 'd', 'w']) await page.keyboard.press(key);
    await page.keyboard.press('ArrowRight');
    await step(3);
    await page.goBack();
    await page.waitForSelector('#results', { timeout: 3000 });
    check('Wstecz zamyka powtórkę i wraca do wyników', !(await page.$('#powtorka')));
    check('oglądanie nie zmienia wyniku, historii ani poleceń', (await result()) === before);

    // to samo z historii, a potem zapis, którego nie da się odtworzyć
    await page.click('#results >> text=Menu');
    await page.evaluate(() => window.pitwall.go('wyniki'));
    await page.click('.X-wyniki #obejrzyj');
    await built(page);
    await ready();
    s = await snap();
    check('powtórka z historii', s.replay?.ready && s.screen === 'start');
    await page.keyboard.press('Escape');
    check('po zamknięciu wracają wyniki z historii', !!(await page.waitForSelector('.X-wyniki', { timeout: 3000 })));
    // Bez odświeżania strony: testowa przeglądarka czasem pokazuje po nim pustą pamięć (zobacz próbę dźwięku).
    await page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('pitwall-powtorki'));
      localStorage.setItem(
        'pitwall-powtorki',
        JSON.stringify(all.map((r) => ({ ...r, recording: { ...r.recording, model: 1 } }))),
      );
      const g = window.pitwall;
      g.replayAsked = { key: '', why: null };
      g.publish();
    });
    await page.waitForSelector('.X-wyniki #obejrzyj:disabled', { timeout: 5000 });
    check(
      'zapis z innej wersji gry: przycisk nieczynny, obok powód',
      (await page.isDisabled('#obejrzyj')) && /wersj/.test(await page.innerText('.X-wyniki .nx')),
    );
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    await g.browser.close();
    // telefon poziomo: odtwarzacz mieści się na ekranie
    const small = await open({ width: 844, height: 390, touch: true });
    await small.page.evaluate(() => window.pitwall.start({ laps: 1 }));
    await built(small.page);
    await small.page.click('#cams [title="Szybkie ustawienia"]');
    await small.page.click('#right .kamery >> text=Pobocze');
    const picked = await small.page.evaluate(() => window.pitwall.getSnapshot().angle);
    const [bar1, menu] = [
      await small.page.locator('#right .kamery').boundingBox(),
      await small.page.locator('#menu').boundingBox(),
    ];
    check(
      'na telefonie kamery są w szybkich ustawieniach',
      picked === 'side' && bar1.y + bar1.height <= menu.y && menu.y + menu.height <= 391,
      JSON.stringify([bar1, menu]),
    );
    await small.shot('kamery-telefon');
    await small.finishRace(260);
    await small.page.evaluate(() => {
      const g = window.pitwall;
      g.openReplay();
      for (let i = 0; i < 900 && !g.replay.race; i++) g.update(1 / 60);
      g.update(1 / 60);
      g.publish();
    });
    const box = await small.page.locator('#powtorka footer').boundingBox();
    const player = box && box.x >= 0 && box.x + box.width <= 845 && box.y > 180 && box.y + box.height <= 391;
    check('odtwarzacz mieści się na telefonie', player, JSON.stringify(box));
    await small.shot('powtorka-telefon');
    await small.browser.close();
  },

  async 'brak-grafiki'() {
    const g = await open({ width: 1366, height: 768, args: ['--disable-gpu', '--disable-3d-apis'] });
    const text = await g.page.innerText('body');
    check('bez WebGL gra pokazuje zrozumiały komunikat', /nie udostępnia grafiki 3D/.test(text), text.split('\n')[0]);
    await g.browser.close();
  },
};

suites.spielberg = () =>
  suites.monako(
    'spielberg',
    'Spielberg',
    6,
    [60, 260, 330, 460, 900, 1140, 1265, 1400, 1960, 2080, 2270, 2600, 2900, 3650, 3870],
  );

suites.spa = () =>
  suites.monako(
    'spa',
    'Spa-Francorchamps',
    9,
    [120, 240, 500, 900, 1010, 1150, 1700, 2270, 2490, 2900, 3130, 3700, 4320, 4780, 4990, 5750, 6590, 6660],
  );

suites.interlagos = () =>
  suites.monako(
    'interlagos',
    'Interlagos',
    6,
    [60, 200, 320, 425, 610, 800, 920, 1383, 1563, 1983, 2128, 2320, 2470, 2723, 2940, 3230, 3640, 3900, 4200],
  );

suites.poznan = () =>
  suites.monako(
    'poznan',
    'Tor Poznań',
    6,
    [60, 250, 520, 880, 1230, 1480, 1640, 2020, 2230, 2350, 2660, 2830, 3050, 3190, 3450, 3745, 3950],
  );

const chosen = process.argv.slice(2);
for (const name of chosen.length ? chosen : Object.keys(suites)) {
  console.log(`\n== ${name}`);
  await suites[name]();
}
console.log(failed ? `\nNiezaliczone: ${failed}` : '\nWszystko zaliczone');
process.exit(failed ? 1 : 0);
