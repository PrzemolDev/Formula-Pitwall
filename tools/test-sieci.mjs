/**
 * Gra przez sieć w prawdziwych przeglądarkach: zbudowany serwer jako osobny proces, każdy gracz we własnej przeglądarce,
 * a między nimi pośrednik TCP, który opóźnia albo przerywa połączenie. To nadal jeden komputer, a nie prawdziwy WireGuard.
 *
 *   npm run build:plik && npm run build:serwer && node tools/test-sieci.mjs [hud|prezentacja|krotki|caly|monako|weekend|dziesiatka]
 *
 * hud: gospodarz i gość z dużym HUD-em, opóźnieniem 400 ms, odświeżeniem i przerwą (około minuty).
 * prezentacja: widok toru z góry przed startem u gospodarza i gościa, rewanż i pominięcie (około minuty).
 * krotki: pokój, sterowanie, obca strona, odświeżenie, przerwa 10 s i rewanż (około 1,5 minuty).
 * caly: pięć osób jedzie 3 okrążenia w czasie rzeczywistym, potem porównanie wyników i rewanż (około 5 minut).
 * monako: to samo w Monako, które wybiera gospodarz (około 4,5 minuty).
 * laczona: cztery osoby, 5 okrążeń Monzy, w jednym wyścigu Boost, obrona, kontakt, szkoda, neutralizacja, wymiana skrzydła i odświeżenie (około 12 minut).
 * pokoj: menu gry ze znajomymi: zły kod, brak serwera, komplet graczy, odświeżenie i przerwa w pokoju, ustawienia jednej
 * osoby w trakcie wyścigu, następny wyścig na innym torze, wyjście i powrót (około minuty).
 * ulewa: cztery osoby w nocy i w deszczu, odświeżenie w boksie i kolejny wyścig na sucho (około 6 minut).
 * scenariusz: trzy osoby i bolid komputera, który rozbija się w połowie (około 5 minut).
 * weekend: gospodarz i gość jadą weekend ze sprintem w Spielbergu, z odświeżeniem w Q1, przerwą łącza w Q2 i serwerem
 * zamkniętym w połowie, a potem uruchomionym od nowa. Serwer liczy szybciej niż zegar (około 7 minut).
 * dziesiatka: gospodarz i gość jadą pełne GP na dziesięć aut: trening, Q1–Q3, przepuszczanie, odprawa i wyścig (około 7 minut).
 * wypadek: cztery osoby, 5 okrążeń Monako, wypadek na pierwszym, odświeżenie i zerwane łącze za Safety Carem (około 8 minut).
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutFaults } from './uklad-hud.mjs';

const load = () => {
  for (const base of [import.meta.url, '/opt/node22/lib/node_modules/'])
    try {
      return createRequire(base)('playwright');
    } catch {
      // próbujemy następnego miejsca
    }
  throw new Error('Brak pakietu playwright, instrukcja jest w tools/test-przegladarki.mjs.');
};
const { chromium } = load();
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const SHOTS = process.env.SHOTS;
const root = fileURLToPath(new URL('..', import.meta.url));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'BŁĄD'} ${name}${detail ? ` | ${detail}` : ''}`);
};
async function until(what, fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await wait(100);
  }
  check(`w porę: ${what}`, false);
  return false;
}

/** Pośrednik: każda porcja danych czeka delay ms w każdą stronę. freeze() zatrzymuje ruch bez zamykania połączeń. */
async function proxy(port, target, delay) {
  let frozen = false;
  const pairs = new Set();
  const pass = (from, to) => {
    from.on('data', (data) => setTimeout(() => !frozen && !to.destroyed && to.write(data), delay));
    from.on('close', () => setTimeout(() => !frozen && to.destroy(), delay));
    from.on('error', () => undefined);
  };
  const server = createServer((a) => {
    const b = connect(target, '127.0.0.1');
    a.setNoDelay(true);
    b.setNoDelay(true);
    pairs.add([a, b]);
    pass(a, b);
    pass(b, a);
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return {
    freeze: (on) => {
      frozen = on;
      // dane zgubione w przerwie psują stare połączenia, tak jak przy zmianie sieci
      if (!on) for (const [a, b] of pairs) (a.destroy(), b.destroy());
      if (!on) pairs.clear();
    },
    close: () => {
      for (const [a, b] of pairs) (a.destroy(), b.destroy());
      server.close();
    },
  };
}

/** Ten sam wypadek w tym samym kroku na serwerze i u każdego gracza. Dopisany tylko do kopii z tej próby, gra go nie zna. */
const WRECK = { step: 60 * 45, id: 'fer' };
const crash = (step, id) => `const advance = Race.prototype.advance;
Race.prototype.advance = function () {
  if (this.step === ${step}) {
    const car = this.car('${id}');
    const { lateral } = car;
    const trouble = { kind: 'spin', cause: 'burst', since: this.time, side: 1, from: lateral, entry: 0, push: 0, zone: 0, ahead: [], yaw: 1, turning: null };
    Object.assign(car, { trouble, burst: null, box: null, speed: 0, acceleration: 0, lateralSpeed: 0 });
    car.out = { at: this.time, corner: 'próba', hit: 9, cleared: false };
  }
  return advance.call(this);
};`;

/** Zasady pokoju zmienia się na ekranie toru: wejście z pokoju, wybory i powrót. */
const choose = async (p, ...clicks) => {
  await p.page.click('.gpl[href="#gp"]');
  // „#pole=wartość” wpisuje liczbę, reszta to przyciski
  for (const css of clicks) {
    const [, field, value] = /^(#[\w-]+)=(.+)$/.exec(css) ?? [];
    if (field) {
      await p.page.fill(field, value);
      await p.page.press(field, 'Tab');
    } else await p.page.click(css);
    // jak człowiek: liczbę okrążeń wpisuje dopiero, gdy widzi wybrany tor, bo od toru zależy największa liczba
    if (css.startsWith('[data-track=')) await p.page.waitForSelector(`${css}[aria-pressed=true]`);
  }
  await p.page.click('.choose');
};
/** Czy na ekranie toru w pokoju te przyciski są zablokowane. */
const locked = async (p, ...buttons) => {
  await p.page.click('.gpl[href="#gp"]');
  const found = [];
  for (const css of buttons) found.push(await p.page.isDisabled(css));
  await p.page.click('.choose');
  return found.every(Boolean);
};

/** again: folder poprzedniego serwera, żeby uruchomić go od nowa z tymi samymi zapisami. */
async function setup(port, delays, extra = '', again = null) {
  // układ plików taki jak w paczce dla gospodarza; PACZKA: folder „program” rozpakowanej paczki zamiast nowej budowy
  const from = process.env.PACZKA;
  const dir = again ?? mkdtempSync(join(tmpdir(), 'pitwall-'));
  mkdirSync(join(dir, 'program'), { recursive: true });
  writeFileSync(
    join(dir, 'program/serwer.mjs'),
    `${readFileSync(from ? join(from, 'serwer.mjs') : join(root, 'dist-serwer/serwer.mjs'), 'utf8')}\n${extra}`,
  );
  cpSync(from ? join(from, 'gra.html') : join(root, 'dist-plik/index.html'), join(dir, 'program/gra.html'));
  const ports = delays.map((_, i) => port + 1 + i);
  const args = ['--adres', '127.0.0.1', '--port', port, '--bez-przegladarki'];
  args.push('--posrednik', ports.map((p) => `127.0.0.1:${p}`).join());
  const server = spawn(process.execPath, [join(dir, 'program/serwer.mjs'), ...args.map(String)]);
  let output = '';
  server.stdout.on('data', (d) => (output += d));
  server.stderr.on('data', (d) => (output += d));
  await until('start serwera', () => /gospodarz=/.test(output));
  const code = /pokoj=([\w-]+)/.exec(output)[1];
  const key = /gospodarz=([\w-]+)/.exec(output)[1];
  const proxies = await Promise.all(delays.map((d, i) => proxy(ports[i], port, d)));
  const browser = await chromium.launch({ args: GL });
  const open = async (i, { width = 1366, height = 768, touch = false } = {}) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/WebSocket|ERR_/.test(m.text()) && errors.push(m.text()));
    const sent = [];
    page.on('websocket', (ws) => ws.on('framesent', ({ payload }) => sent.push(String(payload))));
    // bez rysowania 3D: kilka przeglądarek bez karty graficznej nie nadążyłoby na jednym komputerze
    await page.addInitScript(() => {
      localStorage.setItem('pitwall-jakosc', 'low');
      const timer = setInterval(() => {
        const renderer = window.pitwall?.view?.renderer;
        if (!renderer) return;
        clearInterval(timer);
        window.draw = renderer.render.bind(renderer);
        renderer.render = (...args) => (window.lastDraw = args);
      }, 5);
      // prezentację przed startem ogląda tylko próba prezentacja, pozostałe pomijają ją tak jak gracz klawiszem
      setInterval(() => {
        const game = window.pitwall;
        if (!window.film && game?.getSnapshot().intro?.live === false) game.skipIntro();
      }, 50);
    });
    const url = `http://127.0.0.1:${i ? ports[i - 1] : port}/?pokoj=${code}${i ? '' : `#gospodarz=${key}`}`;
    await page.goto(url);
    // zaproszony widzi najpierw ekran z linku, a gospodarz od razu swój pokój
    await page.waitForSelector('.join .pri, .osoby', { timeout: 40000 });
    if (i) await page.click('.join .pri');
    await page.waitForSelector('.osoby');
    const g = (fn, arg) => page.evaluate(fn, arg);
    return {
      page,
      errors,
      /** Wszystko, co ten gracz wysłał przez sieć. */
      sent,
      context,
      /** Jeden prawdziwy obraz do pliku. */
      shot: async (name) => {
        if (!SHOTS) return;
        await g(() => {
          const { renderer } = window.pitwall.view;
          renderer.render = window.draw;
          // malowanie bolidu też idzie przez wyłączone rysowanie, więc trzeba je powtórzyć
          for (const { model } of window.pitwall.view.cars.values()) model.restore();
        });
        await wait(1500);
        await page.screenshot({ path: `${SHOTS}/${name}.png` });
        await g(() => void (window.pitwall.view.renderer.render = () => {}));
      },
      car: (id) =>
        g((id) => {
          const c = window.pitwall.session.race.car(id);
          return { tempo: c.tempo, distance: c.distance, finish: c.finishTime, defend: c.defendUntil };
        }, id),
      snapshot: () =>
        g(() => {
          const { me, follow, screen, net, step, results, building } = window.pitwall.getSnapshot();
          return { me, follow, screen, net, step, results, building };
        }),
      /** Kolejność na podium albo null, gdy go nie widać. */
      podium: () =>
        g(
          () =>
            window.pitwall
              .getSnapshot()
              .podium?.rows.map((r) => r.id)
              .join() ?? null,
        ),
      table: () => g(() => document.querySelector('#results tbody')?.innerText.replace(/\s+/g, ' ') ?? ''),
    };
  };
  const stop = async () => {
    await browser.close();
    proxies.forEach((p) => p.close());
    server.kill();
  };
  return { open, stop, proxies, code, port, dir, output: () => output };
}

const suites = {
  /** Duży HUD u gospodarza i gościa z opóźnieniem 400 ms: polecenia są najpierw wysłane, a przyjęte dopiero po odpowiedzi. */
  async hud() {
    const w = await setup(6900, [400]);
    const [host, guest] = [await w.open(0), await w.open(1)];
    await guest.page.click('.go');
    await until('zgoda na start', async () => !(await host.page.isDisabled('.go')));
    await host.page.click('.go');
    for (const p of [host, guest]) await until('wyścig', async () => (await p.snapshot()).screen === 'race');
    const text = async (p, css) => (await p.page.innerText(css).catch(() => '')).replace(/\s+/g, ' ').trim();
    /** Napisy kafelka po kolei, zebrane w stronie, bo stan „wysłano” trwa krócej niż rozmowa z przeglądarką. */
    const record = (p, css) =>
      p.page.evaluate((css) => {
        window.said = [];
        clearInterval(window.saying);
        window.saying = setInterval(() => {
          const now = document.querySelector(css)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
          if (now && window.said.at(-1) !== now) window.said.push(now);
        }, 20);
      }, css);
    const said = (p) => p.page.evaluate(() => window.said);
    const box = (p, id) => p.page.evaluate((id) => window.pitwall.session.race.car(id).box, id);
    await wait(6500);

    await record(guest, '#c-attack');
    await guest.page.click('#c-attack');
    await wait(1200);
    const tempo = await said(guest);
    check(
      'tempo gościa: najpierw „wysłano”, potem działa u obu',
      tempo.some((t) => /wysłano/.test(t)) &&
        (await guest.page.getAttribute('#c-attack', 'aria-pressed')) === 'true' &&
        (await host.car('lem')).tempo === 'attack',
      tempo.join(' | '),
    );

    // szybkie podwójne kliknięcie zamawia jeden zjazd i nie trafia w „Zmień” ani „Odwołaj”
    await record(guest, '#pit');
    await guest.page.dblclick('#c-box');
    await until('zjazd u gościa', async () => /Zjazd/.test(await text(guest, '#pit')));
    await wait(1500);
    const pit = await said(guest);
    const [mine, theirs] = [await box(guest, 'lem'), await box(host, 'lem')];
    check(
      'podwójne kliknięcie „Boksy”: wysłano, potwierdzony, ten sam zjazd u obu',
      pit.some((t) => /wysłano/.test(t)) &&
        /potwierdzony/.test(await text(guest, '#pit')) &&
        !!mine &&
        JSON.stringify(mine) === JSON.stringify(theirs) &&
        !(await guest.page.$('#strategy')),
      `${pit.join(' | ')} ${JSON.stringify([mine, theirs])}`,
    );
    check(
      'zjazd gościa nie jest zjazdem gospodarza',
      (await box(host, 'prz')) === null && /Boksy/.test(await text(host, '#pit')),
    );

    // radio liczy się osobno u każdego: rozmowy i wybór trybu nie wychodzą poza własną grę
    const log = (p) => p.page.evaluate(() => window.pitwall.radio.log.map((l) => l.text));
    await until('inżynier gościa potwierdza zjazd', async () => (await log(guest)).some((t) => /boks/i.test(t)));
    await guest.page.evaluate(() => window.pitwall.setSound({ talk: 'important' }));
    const [ours, others] = [await log(host), await log(guest)];
    check('gospodarz nie słyszy rozmowy gościa o zjeździe', !ours.some((t) => /boks/i.test(t)), ours.join(' | '));
    check(
      'tryb rozmów gościa nie zmienia trybu gospodarza',
      (await host.page.evaluate(() => window.pitwall.radio.mode)) === 'standard',
    );
    const leaked = [...ours, ...others].filter((t) => [...host.sent, ...guest.sent].some((m) => m.includes(t)));
    check('przez sieć nie idzie ani jedno zdanie z radia', !leaked.length && host.sent.length > 0, leaked.join(' | '));

    const faults = [];
    for (const [who, p] of [
      ['gospodarz', host],
      ['gość', guest],
    ])
      for (const key of ['', 'z', 'z']) {
        if (key) await p.page.keyboard.press(key);
        await wait(700);
        // panel radia wjeżdża z boku, a mierzy się jego miejsce docelowe, tak jak w tools/test-przegladarki.mjs
        await p.page.evaluate(() => {
          for (const a of document.getAnimations()) if (a.effect?.getTiming().iterations === 1) a.finish();
        });
        const found = await p.page.evaluate(layoutFaults);
        if (found.length) faults.push(`${who}: ${found.join('; ')}`);
      }
    check('układ u obu osób i w obu trybach bez nachodzenia', !faults.length, faults.join(' || '));

    // odświeżenie strony: tryb, plan i pytanie o zmianę zostają
    await guest.page.keyboard.press('z');
    await guest.page.reload();
    await until('powrót', async () => (await guest.snapshot().catch(() => ({}))).screen === 'race', 30000);
    await wait(1200);
    check(
      'po odświeżeniu zostaje tryb zaawansowany i potwierdzony zjazd',
      !!(await guest.page.$('.vc.adv')) &&
        /Zjazd, okr\. \d+ potwierdzony Zmień Odwołaj/.test(await text(guest, '#pit')),
      await text(guest, '#pit'),
    );
    const back = await log(guest);
    check('po odświeżeniu nie wraca dawna rozmowa', !back.some((t) => /słychać|start/i.test(t)), back.join(' | '));
    await guest.page.click('#pit .change >> nth=1');
    await until(
      'odwołanie u obu',
      async () => !(await box(host, 'lem')) && /^\S+ Boksy/.test(await text(guest, '#pit')),
    );
    check('odwołanie dochodzi do gospodarza', true);

    // przerwa: polecenie wydane bez łącza nie może udawać przyjętego
    w.proxies[0].freeze(true);
    await wait(6500);
    check('bez łącza widać komunikat', /Brak połączenia/.test(await text(guest, '#lost')), await text(guest, '#lost'));
    check(
      'gospodarz widzi, kto jest rozłączony',
      /rozłączony/.test(await text(host, '#tower')),
      await text(host, '#tower'),
    );
    await record(guest, '#c-save');
    await guest.page.click('#c-save');
    await wait(800);
    const dead = await said(guest);
    check('polecenie bez łącza nie jest „przyjęte”', !dead.some((t) => /przyjęte/.test(t)), dead.join(' | '));
    w.proxies[0].freeze(false);
    await until('powrót łącza', async () => (await guest.snapshot()).net.status === 'online', 20000);
    await wait(1200);
    await guest.page.click('#c-normal');
    await wait(1200);
    check('po powrocie polecenia działają', (await host.car('lem')).tempo === 'normal');
    check(
      'bez błędów stron',
      !host.errors.length && !guest.errors.length,
      [...host.errors, ...guest.errors].join(' | '),
    );
    await host.shot('hud-gospodarz');
    await guest.shot('hud-gosc');
    await w.stop();
  },

  /** Prezentacja toru przed startem: widzą ją gospodarz i gość, a światła zapalają się dopiero po niej i u obu naraz. */
  async prezentacja() {
    const w = await setup(7300, [100]);
    const [host, guest] = [await w.open(0), await w.open(1)];
    const all = [host, guest];
    for (const p of all)
      await p.page.evaluate(() => {
        window.film = true;
        window.seen = [];
        setInterval(() => {
          const { intro, held, step, screen, lights } = window.pitwall.getSnapshot();
          const now = screen !== 'race' ? 'pokój' : (intro?.stage ?? (held ? 'czeka' : lights ? 'światła' : 'pola'));
          if (window.seen.at(-1)?.now !== now) window.seen.push({ now, step, at: Date.now() });
        }, 20);
      });
    const seen = (p) => p.page.evaluate(() => window.seen);
    const names = (list) => list.map((x) => x.now).join(', ');
    const begin = async () => {
      await guest.page.click('.go');
      await until('zgoda na start', async () => !(await host.page.isDisabled('.go')));
      await host.page.click('.go');
      for (const p of all) await until('prezentacja', async () => names(await seen(p)).includes('track'), 30000);
    };
    await begin();
    for (const p of all) await until('światła', async () => names(await seen(p)).includes('światła'), 40000);
    const lists = [await seen(host), await seen(guest)];
    for (const [i, who] of ['gospodarz', 'gość'].entries()) {
      const list = lists[i];
      const show = list.filter((x) => x.now === 'track' || x.now === 'grid');
      check(
        `${who} widzi tor z góry, potem pola startowe, a wyścig stoi`,
        show.map((x) => x.now).join() === 'track,grid' && show.every((x) => x.step === 0),
        names(list),
      );
    }
    const lit = lists.map((list) => list.find((x) => x.now === 'światła').at);
    check('światła zapalają się u obu w tej samej chwili', Math.abs(lit[0] - lit[1]) < 700, `${lit[1] - lit[0]} ms`);

    // rewanż rusza bez widoku z góry, a po powrocie do pokoju prezentacja jest znowu; gość pomija ją i czeka
    for (const p of all) await p.page.evaluate(() => void (window.seen = []));
    await host.page.evaluate(() => window.pitwall.client.start());
    for (const p of all) await until('rewanż', async () => names(await seen(p)).includes('światła'));
    check('rewanż rusza bez widoku z góry', !names(await seen(guest)).includes('track'), names(await seen(guest)));
    await host.page.evaluate(() => window.pitwall.client.backToLobby());
    for (const p of all) await p.page.waitForSelector('.osoby');
    for (const p of all) await p.page.evaluate(() => void (window.seen = []));
    await begin();
    await guest.page.keyboard.press('Space');
    await until('czekanie gościa', () => guest.page.isVisible('#czekamy'));
    await wait(500);
    check(
      'gość pominął prezentację i czeka na gospodarza',
      (await guest.snapshot()).step === 0 && names(await seen(host)).includes('track'),
      names(await seen(guest)),
    );
    const faults = await guest.page.evaluate(layoutFaults);
    check('napis o czekaniu nie psuje układu', !faults.length, faults.join('; '));
    await host.page.keyboard.press('Space');
    for (const p of all) await until('start po pominięciu', async () => (await p.snapshot()).step > 0, 5000);
    check('gdy obie osoby pominą prezentację, start jest od razu', !(await guest.page.isVisible('#czekamy')));
    check('bez błędów stron', !all.some((p) => p.errors.length), all.flatMap((p) => p.errors).join(' | '));
    await w.stop();
  },

  async krotki() {
    const w = await setup(6100, [50]);
    const host = await w.open(0);
    const guest = await w.open(1, { width: 860, height: 390, touch: true });
    check(
      'adres gospodarza traci klucz, więc nie da się go przypadkiem wysłać',
      !host.page.url().includes('gospodarz'),
    );
    const invite = await host.page.inputValue('#invite');
    check('gospodarz widzi link bez swojego klucza', invite.endsWith(`?pokoj=${w.code}`), invite.replace(w.code, '…'));
    // adres tunelu nie ma https, więc nowy schowek jest wyłączony: gra musi poradzić sobie bez niego
    const copied = await host.page.evaluate(async () => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined });
      let text = '';
      document.addEventListener('copy', () => (text = document.activeElement.value ?? ''), { once: true });
      document.querySelector('.codeb button').click();
      await new Promise((r) => setTimeout(r, 200));
      return [text, document.querySelector('.codeb button').textContent];
    });
    check('kopiowanie linku działa bez https', copied[0] === invite && copied[1] === 'Skopiowano', copied[1]);
    await host.page.fill('#myname', 'Marta');
    await host.page.press('#myname', 'Enter');
    await guest.page.fill('#myname', 'Olek');
    await guest.page.press('#myname', 'Enter');
    await wait(400);
    const seats = async (p) => (await p.page.innerText('.osoby')).replace(/\s+/g, ' ');
    check('obie osoby widzą te same miejsca', /17 Marta/.test(await seats(guest)), await seats(guest));
    // gość maluje bolid i dodaje własny obrazek, a gospodarz widzi to u siebie
    await guest.page.click('.lookbutton');
    await guest.page.fill('.sw input >> nth=0', '#1144cc');
    await guest.page.click('.sponsors summary');
    await guest.page.fill('#sponsor-boki', 'BAR U ZOSI');
    const picture = await guest.page.evaluate(() => {
      const c = document.createElement('canvas');
      [c.width, c.height] = [300, 100];
      const x = c.getContext('2d');
      x.fillStyle = '#ffcc00';
      x.fillRect(0, 0, 300, 100);
      return c.toDataURL('image/png').split(',')[1];
    });
    const buffer = Buffer.from(picture, 'base64');
    await guest.page.setInputFiles('[data-place=pokrywa] input[type=file]', {
      name: 'logo.png',
      mimeType: 'image/png',
      buffer,
    });
    await guest.page.waitForSelector('[data-place=pokrywa] img');
    await guest.shot('wyglad-telefon');
    await guest.page.click('.go');
    const lookOf = (p, id) =>
      p.page.evaluate((id) => {
        const { sponsors, ...rest } = window.pitwall.view.cars.get(id).model.look;
        return JSON.stringify([rest, Object.entries(sponsors).sort()]);
      }, id);
    await until('wygląd gościa u gospodarza', async () => /u zosi/i.test(await lookOf(host, 'lem')));
    const looks = [await lookOf(host, 'lem'), await lookOf(guest, 'lem'), await lookOf(host, 'prz')];
    check(
      'gospodarz widzi kolory, napis i obrazek gościa, a jego własny bolid się nie zmienia',
      looks[0] === looks[1] && /#1144cc.*data:image\/png/.test(looks[0]) && !/1144cc/.test(looks[2]),
      `${looks[0].length} znaków`,
    );
    check('start czeka na gotowość gościa', await host.page.isDisabled('.go'));
    await host.shot('pokoj-gospodarz');
    await guest.shot('pokoj-telefon');
    check('gość nie może zmienić zasad', await locked(guest, '[data-laps="5"]', '[data-track=monaco]'));
    const button = await guest.page.locator('.go').boundingBox();
    check('na telefonie przycisk gotowości widać bez przewijania', button.y + button.height <= 391, `${button.y}`);
    await guest.page.click('.go');
    await until('zgoda na start', async () => !(await host.page.isDisabled('.go')));
    await host.shot('pokoj-gotowy');
    await host.page.click('.go');
    await until('wyścig u obu', async () => (await guest.snapshot()).screen === 'race');
    await until('wyścig u gospodarza', async () => (await host.snapshot()).screen === 'race');
    const [a, b] = [await host.snapshot(), await guest.snapshot()];
    check(
      'każdy prowadzi swoje auto i kamera jest przy nim',
      a.me === 'prz' && a.follow === 'prz' && b.me === 'lem' && b.follow === 'lem',
    );
    const row = (await guest.page.innerText('#tower .me')).replace(/\s+/g, ' ');
    check('tabela gościa wyróżnia jego auto', row.includes('OLE'), row);
    await wait(6500);
    // jednocześnie: gość dotyka i przytrzymuje, gospodarz naciska klawisz
    const box = await guest.page.locator('#c-attack').boundingBox();
    const touch = await guest.context.newCDPSession(guest.page);
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await Promise.all([
      touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] }),
      host.page.keyboard.press('1'),
    ]);
    await wait(1500);
    const held = await guest.car('lem');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(700);
    const seen = await Promise.all([host.car('lem'), guest.car('lem'), host.car('prz'), guest.car('prz')]);
    check(
      'polecenia wydane naraz działają u obu osób, także przy przytrzymanym palcu',
      held.tempo === 'attack' && seen.map((c) => c.tempo).join() === 'attack,attack,save,save',
      seen.map((c) => c.tempo).join(),
    );
    await host.shot('wyscig-gospodarz');
    // cudze auto: polecenie wysłane z pominięciem przycisków
    await guest.page.evaluate(() => window.pitwall.session.setTempo('', 'prz', 'attack'));
    await wait(700);
    check('nie da się sterować cudzym autem', (await host.car('prz')).tempo === 'save');
    await guest.page.click('#tower li:nth-child(1) button');
    await guest.page.keyboard.press('2');
    await until('polecenie po zmianie kamery', async () => (await host.car('lem')).tempo === 'normal');
    // gospodarz mógł dostać zmianę pierwszy, więc gość ma na nią osobny czas
    await until('ta sama zmiana u gościa', async () => (await guest.car('lem')).tempo === 'normal');
    check('po zmianie kamery polecenia nadal dotyczą #24', (await guest.car('lem')).tempo === 'normal');
    await guest.page.keyboard.press('3');
    await wait(500);
    check(
      'przyspieszanie czasu jest wyłączone',
      await host.page.evaluate(() => (window.pitwall.setRate(8), window.pitwall.getSnapshot().rate === 1)),
    );
    // Host i Origin osobno, wysłane wprost gniazdem TCP: fetch nie pozwala podmienić nagłówka Host
    const ask = (lines) =>
      new Promise((done) => {
        const s = connect(w.port, '127.0.0.1');
        s.on('close', () => done('zamknięte'));
        s.on('error', () => undefined);
        s.on('data', (d) => (done(String(d).split('\r\n')[0].split(' ')[1]), s.destroy()));
        s.write([...lines, '', ''].join('\r\n'));
      });
    const own = `127.0.0.1:${w.port}`;
    const page = (host) => ask(['GET / HTTP/1.1', `Host: ${host}`, 'Connection: close']);
    const socket = (host, origin) =>
      ask([
        'GET /gra HTTP/1.1',
        `Host: ${host}`,
        `Origin: http://${origin}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
      ]);
    const http = [await page(own), await page('zla-strona.pl')];
    check('strona gry: własny adres dostaje 200, obca nazwa 421', http.join() === '200,421', http.join());
    const ws = [await socket(own, own), await socket(own, 'zla-strona.pl'), await socket('zla-strona.pl', own)];
    check(
      'gniazdo gry: własny adres wchodzi, obcy Origin i obcy Host są odrzucane',
      ws.join() === '101,zamknięte,zamknięte',
      ws.join(),
    );
    // odświeżenie strony
    await guest.page.reload();
    await until(
      'powrót po odświeżeniu',
      // dopóki tor się buduje, strona gościa stoi i pokazuje chwilę sprzed budowania
      async () => {
        const { screen, building } = await guest.snapshot().catch(() => ({}));
        return screen === 'race' && building === null;
      },
      30000,
    );
    await wait(1000);
    const again = await guest.snapshot();
    const [mine, theirs] = await Promise.all([guest.car('lem'), host.car('lem')]);
    check(
      'odświeżenie strony wraca do #24 w bieżącej chwili',
      again.me === 'lem' && mine.tempo === 'attack' && Math.abs(mine.distance - theirs.distance) < 60,
      `różnica ${Math.abs(mine.distance - theirs.distance).toFixed(1)} m`,
    );
    // przerwa 10 s
    const before = await host.car('lem');
    w.proxies[0].freeze(true);
    await wait(7500);
    const lost = await guest.page.innerText('#lost').catch(() => '');
    const tower = (await host.page.innerText('#tower')).replace(/\s+/g, ' ');
    await guest.shot('brak-polaczenia');
    await wait(2500);
    w.proxies[0].freeze(false);
    check('w przerwie gość widzi, co się dzieje', /Brak połączenia/.test(lost), lost.replace(/\s+/g, ' '));
    check('w przerwie gospodarz widzi, kto jest rozłączony', /rozłączony/.test(tower), tower);
    await until('powrót po przerwie', async () => (await guest.snapshot()).net.status === 'online');
    await wait(1500);
    const after = await host.car('lem');
    check(
      'auto jechało dalej w ostatnim tempie',
      after.tempo === 'attack' && after.distance - before.distance > 500,
      `${(after.distance - before.distance).toFixed(0)} m`,
    );
    await guest.page.keyboard.press('1');
    await wait(800);
    check('po powrocie sterowanie działa', (await host.car('lem')).tempo === 'save');
    // ukryta karta: przeglądarka wstrzymuje rysowanie
    const frozen = await guest.page.evaluate(async () => {
      const g = window.pitwall;
      cancelAnimationFrame(g.frameId);
      await new Promise((r) => setTimeout(r, 4000));
      const behind = g.getSnapshot().step;
      g.last = performance.now();
      g.frameId = requestAnimationFrame(g.frame);
      await new Promise((r) => setTimeout(r, 1500));
      return g.getSnapshot().step - behind;
    });
    check('po powrocie do ukrytej karty wyścig jest w bieżącej chwili', frozen > 280, `${frozen} kroków`);
    // zgłoszenie błędu od gościa, który odświeżył stronę i miał przerwę: wyścig jedzie dalej, a plik da się odtworzyć
    await guest.page.keyboard.press('F8');
    await guest.page.waitForSelector('#zgloszenie textarea');
    const pressed = (await guest.snapshot()).step;
    const zip = await guest.page.evaluate(async () => {
      const { file } = await window.pitwall.bugReport('próba sieci');
      const bytes = new Uint8Array(await file.arrayBuffer());
      let out = '';
      for (let i = 0; i < bytes.length; i += 30000) out += String.fromCharCode(...bytes.subarray(i, i + 30000));
      return btoa(out);
    });
    const report = join(w.dir, 'BugReport.zip');
    writeFileSync(report, Buffer.from(zip, 'base64'));
    if (process.env.ZGLOSZENIE) writeFileSync(process.env.ZGLOSZENIE, Buffer.from(zip, 'base64'));
    const content = Buffer.from(zip, 'base64').toString('latin1');
    check('zgłoszenie błędu nie zawiera kodu pokoju ani adresu', !content.includes(w.code) && !content.includes(own));
    const { unzip } = await import('./dev/zip.ts');
    const { rerun } = await import('./dev/bug.ts');
    const files = unzip(readFileSync(report));
    const { problems, race } = rerun(
      JSON.parse(files.get('wyscig.json')).recording,
      JSON.parse(files.get('historia.json')),
    );
    check(
      'zgłoszenie z sieci odtwarza się co do kroku',
      !problems.length && Math.abs(race.step - pressed) < 120,
      JSON.stringify(problems[0] ?? race.step),
    );
    await wait(700);
    check('w sieci wyścig jedzie dalej przy otwartym zgłoszeniu', (await guest.snapshot()).step > pressed + 20);
    await guest.page.keyboard.press('Escape');
    // rewanż
    check(
      'gość nie widzi przycisku restartu',
      await guest.page
        .click('#c-pause')
        .then(() => guest.page.innerText('#pauza'))
        .then((t) => /Wyścig trwa/i.test(t) && !/od nowa|Rewanż/.test(t)),
    );
    await host.page.click('#c-pause');
    await host.page.click('text=Rewanż dla wszystkich');
    // dwa szybkie kliknięcia: ma ruszyć tylko jeden nowy wyścig
    await host.page.dblclick('text=Na pewno przerwij i zacznij od nowa');
    await until(
      'rewanż u obu',
      async () => (await guest.snapshot()).net.race === 2 && (await host.snapshot()).net.race === 2,
    );
    await wait(1000);
    check('dwa szybkie kliknięcia rewanżu zaczynają jeden wyścig', (await host.snapshot()).net.race === 2);
    check(
      'rewanż rusza u obu bez nowych linków',
      (await guest.snapshot()).me === 'lem' && (await guest.car('lem')).tempo === 'normal',
    );
    const log = w.output();
    check('serwer nie znalazł różnic w stanie', !/inny stan/.test(log), /.*inny stan.*/.exec(log)?.[0]);
    check(
      'bez błędów w konsoli',
      !host.errors.length && !guest.errors.length,
      [...host.errors, ...guest.errors].join('; '),
    );
    await w.stop();
  },

  async caly(track = 'monza') {
    const w = await setup(6200, [25, 50, 100, 75]);
    const all = [];
    for (let i = 0; i < 5; i++) all.push(await w.open(i, { width: 700, height: 400 }));
    if (track !== 'monza') await choose(all[0], `[data-track=${track}]`);
    const standing = () => Promise.all(all.map((p) => p.page.evaluate(() => window.pitwall.view.trackId)));
    await until('ten sam tor u wszystkich', async () => (await standing()).every((id) => id === track), 40000);
    check('gospodarz wybrał tor, a u wszystkich stoi ten sam', true, track);
    check('gość nie może zmienić toru', await locked(all[1], '[data-track=monza]'));
    for (const p of all.slice(1)) await p.page.click('.go');
    await until('zgoda na start', async () => !(await all[0].page.isDisabled('.go')));
    await all[0].page.click('.go');
    await until('wyścig u wszystkich', async () =>
      (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.screen === 'race'),
    );
    const ids = (await Promise.all(all.map((p) => p.snapshot()))).map((s) => s.me);
    // znaki przy torze i otwarte skrzydła: każda przeglądarka zapisuje, co sama pokazuje
    const signs = await Promise.all(
      all.map((p) =>
        p.page.evaluate(() => {
          const sums = [];
          window.pitwall.view.trackside.group.traverse(({ geometry: g }) => {
            for (const a of g ? [g.attributes.position, g.attributes.uv] : [])
              if (a) sums.push(a.array.reduce((h, x) => (h * 31 + Math.round(x * 1000)) | 0, 7));
          });
          return sums.reduce((h, x) => (h * 31 + x) | 0, 7);
        }),
      ),
    );
    check('tablice i oznaczenia DRS stoją u wszystkich w tych samych miejscach', new Set(signs).size === 1, signs[0]);
    let someOpen = 0;
    const wings = (p) =>
      p.page
        .evaluate(() => {
          const { race } = window.pitwall.session;
          return race.cars.filter((c) => race.drsView(c.driverId).open).length;
        })
        .catch(() => 0);
    check('pięć osób prowadzi pięć różnych aut', ids.join() === 'prz,lem,fer,var,sor', ids.join());
    const keys = ['2', '3', 'q', '1', 'q', '3'];
    let refreshed = false;
    const end = Date.now() + 330000;
    for (let i = 0; Date.now() < end; i++) {
      for (let k = 0; k < 8; k++) {
        await wait(500);
        const open = await wings(all[0]);
        if (open > 0 && open < 10) someOpen++;
      }
      await Promise.all(all.map((p, k) => p.page.keyboard.press(keys[(i + k) % keys.length])));
      const lap =
        (await all[1].car('lem').catch(() => null))?.distance /
        { monza: 5793, monaco: 3299, spielberg: 4299, spa: 6990, interlagos: 4290, poznan: 4078 }[track];
      if (!refreshed && lap > 1.3) {
        refreshed = true;
        await all[1].page.reload();
        await until(
          'powrót na drugim okrążeniu',
          async () => (await all[1].snapshot().catch(() => ({}))).screen === 'race',
          30000,
        );
        check(
          'na drugim okrążeniu #24 odświeża stronę i wraca do swojego auta',
          (await all[1].snapshot()).me === 'lem',
        );
      }
      if ((await all[0].snapshot()).results) break;
    }
    await until('wyniki u wszystkich', async () =>
      (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.results),
    );
    check('DRS otwierały tylko auta ze zgodą, a nie cała stawka', someOpen > 0, `${someOpen} takich chwil`);
    // po ostatecznych wynikach każdy ogląda podium i sam je zamyka, a pod nim czeka tabela
    let steps = [];
    await until('podium u wszystkich', async () => {
      steps = await Promise.all(all.map((p) => p.podium()));
      return steps.every(Boolean);
    });
    check('na podium stoi u wszystkich ta sama trójka', new Set(steps).size === 1, steps[0]);
    for (const p of all) await p.page.click('#oprawa button');
    const tables = await Promise.all(all.map((p) => p.table()));
    check('wszyscy widzą te same pozycje, czasy i wyprzedzenia', !!tables[0] && new Set(tables).size === 1, tables[0]);
    await all[1].shot('wyniki-w-sieci');
    const facts = (p) =>
      p.page.evaluate(() => {
        const { race } = window.pitwall.session;
        return JSON.stringify([race.order().map((c) => [c.driverId, c.finishTime, c.lapTimes]), race.events]);
      });
    const exact = await Promise.all(all.map(facts));
    check(
      'dokładne czasy i cały rejestr walki są identyczne',
      new Set(exact).size === 1,
      `${JSON.parse(exact[0])[1].length} zdarzeń`,
    );
    // każdy ma w swoim profilu dokładnie jeden wpis z tego wyścigu, także osoba, która odświeżała stronę
    const history = await Promise.all(
      all.map((p) =>
        p.page.evaluate(() => {
          const all = JSON.parse(localStorage.getItem('pitwall-historia') ?? '[]');
          return [all.length, all[0]?.me, all[0]?.rows.map((r) => `${r.id} ${r.time}`).join()];
        }),
      ),
    );
    check(
      'wynik jest zapisany raz w profilu każdej osoby',
      history.every(([n, me, rows], i) => n === 1 && me === ids[i] && rows === history[0][2]),
      history.map(([n, me]) => `${me}: ${n}`).join(', '),
    );
    const saved = readdirSync(join(w.dir, 'zapisy'));
    const file = JSON.parse(readFileSync(join(w.dir, 'zapisy', saved[0]), 'utf8'));
    check(
      'gospodarz ma zapis wyścigu',
      saved.length === 1 && file.commands.length > 20,
      `${saved.join()}, ${file.commands.length} poleceń`,
    );
    const restores = (await Promise.all(all.map((p) => p.snapshot()))).map((s) => s.net.restores);
    check('serwer nie znalazł różnic w stanie', !/inny stan/.test(w.output()), `stan pobrany: ${restores.join()} razy`);
    check(
      'gość widzi, że rewanż uruchamia gospodarz',
      /Rewanż uruchamia gospodarz/.test(await all[2].page.innerText('#results')),
    );
    await all[0].page.click('text=Rewanż');
    await until('rewanż', async () =>
      (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.net.race === 2 && s.screen === 'race'),
    );
    check('rewanż rusza u wszystkich', true);
    check(
      'bez błędów w konsoli',
      all.every((p) => !p.errors.length),
      all.flatMap((p) => p.errors).join('; '),
    );
    await w.stop();
  },
};

suites.monako = () => suites.caly('monaco');
suites.spielberg = () => suites.caly('spielberg');
suites.spa = () => suites.caly('spa');
suites.interlagos = () => suites.caly('interlagos');
suites.poznan = () => suites.caly('poznan');

suites.wypadek = async () => {
  const w = await setup(6300, [25, 50, 100], crash(WRECK.step, WRECK.id));
  const all = [];
  for (let i = 0; i < 4; i++)
    all.push(await w.open(i, i === 2 ? { width: 390, height: 844, touch: true } : { width: 700, height: 400 }));
  const [host, , phone] = all;
  await choose(host, '[data-track=monaco]', '[data-laps="5"]');
  await until(
    'ten sam tor u wszystkich',
    async () =>
      (await Promise.all(all.map((p) => p.page.evaluate(() => window.pitwall.view.trackId)))).every(
        (id) => id === 'monaco',
      ),
    40000,
  );
  for (const p of all.slice(1)) await p.page.click('.go');
  await until('zgoda na start', async () => !(await host.page.isDisabled('.go')));
  await host.page.click('.go');
  await until('wyścig u wszystkich', async () =>
    (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.screen === 'race'),
  );
  for (const p of all)
    await p.page.evaluate(
      (code) => new Function('Race', code)(window.pitwall.session.race.constructor),
      crash(WRECK.step, WRECK.id),
    );
  const state = (p) =>
    p.page
      .evaluate(() => {
        const { race } = window.pitwall.session;
        const { state, onTrack } = race.control;
        const words = document.querySelector('#control')?.innerText ?? '';
        return {
          phase: state.phase,
          onTrack,
          words,
          laps: race.config.laps,
          order: race
            .order()
            .map((c) => c.driverId)
            .join(),
        };
      })
      .catch((e) => ({ phase: String(e).slice(0, 160), words: '' }));
  check('gospodarz wybrał 5 okrążeń Monako', (await state(host)).laps === 5, `${(await state(host)).laps} okrążeń`);
  await host.page.keyboard.press('3');
  await until(
    'Safety Car na torze',
    async () => (await state(host)).phase === 'sc' && (await state(host)).onTrack,
    220000,
  );
  const views = await Promise.all(all.map(state));
  check(
    'Safety Car wyjechał u wszystkich',
    views.every((v) => v.phase === 'sc'),
    views.map((v) => v.phase).join(),
  );
  check(
    'na telefonie w pionie, bez dźwięku, widać zakaz wyprzedzania',
    /zakaz wyprzedzania/.test(views[2].words),
    views[2].words.replace(/\s+/g, ' '),
  );
  await phone.shot('siec-telefon-safety-car');
  const before = views[0].order;
  // jeden gracz odświeża stronę, drugi traci łącze na 10 sekund, oba w czasie jazdy za Safety Carem
  w.proxies[1].freeze(true);
  await all[3].page.reload();
  await until(
    'powrót po odświeżeniu',
    async () => (await all[3].snapshot().catch(() => ({}))).screen === 'race',
    30000,
  );
  const back = await state(all[3]);
  check(
    'po odświeżeniu gracz wraca za Safety Car do swojego auta',
    back.phase === 'sc' && (await all[3].snapshot()).me === 'var',
    `${back.phase}, ${back.words.replace(/\s+/g, ' ')}`,
  );
  await wait(6000);
  w.proxies[1].freeze(false);
  await until(
    'powrót po zerwanym łączu',
    async () =>
      (await phone.snapshot()).net?.state === 'online' ||
      !(await phone.page.innerText('body')).includes('Brak połączenia'),
    30000,
  );
  // cztery okna pytamy po kolei, a faza może się zmienić między pytaniami, więc zgodność musi nastąpić w ciągu 8 sekund
  let same = [];
  for (let k = 0; k < 16; k++) {
    same = await Promise.all(all.map(state));
    if (new Set(same.map((s) => s.phase + s.order)).size === 1) break;
    await wait(500);
  }
  check(
    'po powrocie wszyscy widzą tę samą fazę i kolejność',
    new Set(same.map((s) => s.phase + s.order)).size === 1,
    same.map((s) => `${s.phase} ${s.order}`).join(' | '),
  );
  await until('zielona flaga', async () => (await state(host)).phase === 'none', 240000);
  check(
    'za Safety Carem nikt nie zyskał miejsca',
    (await state(host)).order.replace(/,?fer/, '') === before.replace(/,?fer/, ''),
    `${before} i ${(await state(host)).order}`,
  );
  await until(
    'meta u wszystkich',
    async () => (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.results),
    480000,
  );
  const facts = await Promise.all(
    all.map((p) =>
      p.page.evaluate(() => {
        const { race } = window.pitwall.session;
        return JSON.stringify([race.order().map((c) => [c.driverId, c.finishTime, c.lapTimes]), race.events]);
      }),
    ),
  );
  check(
    'wyniki, czasy i cały rejestr są identyczne',
    new Set(facts).size === 1,
    `${JSON.parse(facts[0])[1].length} zdarzeń`,
  );
  check('serwer nie znalazł różnic w stanie', !/inny stan/.test(w.output()));
  await host.page.click('text=Rewanż');
  await until('rewanż', async () =>
    (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.net.race === 2 && s.screen === 'race'),
  );
  check(
    'rewanż rusza u wszystkich bez flagi',
    (await Promise.all(all.map(state))).every((s) => s.phase === 'none' && !s.words),
  );
  check(
    'bez błędów w konsoli',
    all.every((p) => !p.errors.length),
    all.flatMap((p) => p.errors).join('; '),
  );
  await w.stop();
};

/**
 * Jeden kontakt w wybranym kroku: nos auta w tył rywala. Liczą go te same funkcje co w zwykłym wyścigu (szkody, zdarzenia,
 * reakcja aut), wymyślone jest tylko to, że auta się dotknęły. Dopisany tylko do kopii z tej próby.
 */
const contact = (step, striker, struck, closing) => `{
const advance = Race.prototype.advance;
Race.prototype.advance = function () {
  if (this.step === ${step}) {
    const at = (id) => this.cars.findIndex((c) => c.driverId === id);
    const touch = { striker: at('${striker}'), struck: at('${struck}'), rear: true, closing: ${closing}, level: 2, from: 1 };
    const blow = { left: 0.2, kind: 'rear', closing: ${closing} };
    this.batter(this.cars[touch.striker], '${struck}', { place: 'nose', ...blow }, this.time);
    this.batter(this.cars[touch.struck], '${striker}', { place: 'tail', ...blow }, this.time);
    this.collide(touch, this.facts(), this.time);
  }
  return advance.call(this);
};
}`;

/** Wszystko w jednym wyścigu: Boost, atak, obrona, kontakt, szkoda, neutralizacja, wymiana skrzydła, odświeżenie w jej trakcie, meta i rewanż. */
suites.laczona = async () => {
  const HIT = 60 * 60;
  const code = `${contact(HIT, 'lem', 'prz', 8)}\n${`{${crash(60 * 130, 'fer')}}`}`;
  const w = await setup(6400, [25, 50, 100], code);
  const all = [];
  for (let i = 0; i < 4; i++)
    all.push(await w.open(i, i === 1 ? { width: 390, height: 844, touch: true } : { width: 700, height: 400 }));
  const [host, phone] = all;
  await choose(host, '[data-laps="5"]');
  for (const p of all.slice(1)) await p.page.click('.go');
  await until('zgoda na start', async () => !(await host.page.isDisabled('.go')));
  await host.page.click('.go');
  await until('wyścig u wszystkich', async () =>
    (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.screen === 'race'),
  );
  for (const p of all)
    await p.page.evaluate((code) => new Function('Race', code)(window.pitwall.session.race.constructor), code);
  const mine = (await phone.snapshot()).me;
  check('telefon prowadzi #24', mine === 'lem', mine);
  const look = (p) =>
    p.page.evaluate(() => {
      const { race } = window.pitwall.session;
      const c = race.car('lem');
      const words = (css) => (document.querySelector(css)?.innerText ?? '').replace(/\s+/g, ' ');
      return {
        step: race.step,
        damage: JSON.stringify(c.damage),
        wing: Math.max(...c.damage.wing),
        pit: c.pit?.phase ?? null,
        nose: c.pit?.stop ? c.pit.stop.nose : null,
        standing: !!c.pit && c.speed === 0,
        stops: c.pits.length,
        phase: race.control.state.phase,
        icon: words('#damage'),
        card: words('#pit'),
        boosts: race.cars.map((x) => x.boosts).join(),
        lap: c.lap,
        energy: c.energy,
      };
    });
  // atak i Boost u gospodarza, obrona u drugiego gracza: wszystko przez zwykłe klawisze i przyciski
  await host.page.keyboard.press('3');
  await phone.page.click('#c-attack');
  await wait(9000);
  for (let k = 0; k < 12 && (await look(host)).boosts.split(',').every((n) => n === '0'); k++) {
    await host.page.keyboard.press('e');
    await all[2].page.keyboard.press('q');
    await wait(1500);
  }
  await wait(1500);
  const boosted = await Promise.all(all.map(look));
  check(
    'Boost naciśnięty przez gracza działa u wszystkich',
    boosted.every((x) => x.boosts === boosted[0].boosts) && /[1-9]/.test(boosted[0].boosts),
    boosted.map((x) => x.boosts).join(' | '),
  );
  await until('kontakt i złamane skrzydło', async () => (await look(phone)).wing > 0, 90000);
  await wait(1200);
  const hurt = await Promise.all(all.map(look));
  check('ta sama szkoda u wszystkich', new Set(hurt.map((x) => x.damage)).size === 1, hurt[0].damage);
  check(
    'telefon pokazuje uszkodzone skrzydło i radę',
    /skrzydło/i.test(hurt[1].icon),
    `${hurt[1].icon} | ${hurt[1].card}`,
  );
  await phone.shot('laczona-szkoda');
  // gra zaznacza wymianę sama tylko wtedy, gdy się zwraca, a to zależy od chwili zjazdu, więc gracz decyduje tu sam
  const choice = phone.page.locator('#c-wing');
  const chosen = async () =>
    (await choice.count()) > 0 &&
    (await choice.getAttribute('aria-pressed', { timeout: 1000 }).catch(() => '')) === 'true';
  await until(
    'gracz zaznaczył nowe skrzydło',
    async () => {
      if (await chosen()) return true;
      if (await choice.count()) await choice.click({ timeout: 1000 }).catch(() => undefined);
      else await phone.page.click('#pit .more', { timeout: 1000 }).catch(() => undefined);
      await wait(700);
      return chosen();
    },
    60000,
  );
  check('wybór nowego skrzydła przyjęty przez serwer', await chosen());
  await phone.shot('laczona-wybor');
  await phone.page.click('#pit .more', { timeout: 1000 }).catch(() => undefined);
  // zjazd na końcu bieżącego okrążenia albo następnego, jeśli wjazd już minął
  for (let k = 0; k < 60; k++) {
    if (!/BOX, okr|Aleja|KARA/.test((await look(phone)).card))
      await phone.page.click('#c-box', { timeout: 1000 }).catch(() => undefined);
    else break;
    await wait(1500);
  }
  check('wezwanie do boksu przyjęte', /BOX, okr/.test((await look(phone)).card), (await look(phone)).card);
  await until('auto stoi, mechanicy wymieniają skrzydło', async () => (await look(phone)).standing, 220000);
  const work = await look(host);
  check('na stanowisku wymieniane jest skrzydło', work.standing && work.nose !== null, JSON.stringify(work));
  await phone.page.reload();
  await until(
    'powrót w trakcie wymiany skrzydła',
    async () => (await phone.snapshot().catch(() => ({}))).screen === 'race',
    40000,
  );
  await phone.page.evaluate((code) => new Function('Race', code)(window.pitwall.session.race.constructor), code);
  const back = await look(phone);
  check(
    'po odświeżeniu gracz wraca do tego samego postoju albo zaraz po nim',
    (await phone.snapshot()).me === 'lem',
    JSON.stringify(back),
  );
  await until('koniec postoju', async () => (await look(phone)).stops === 1, 90000);
  await wait(1500);
  const after = await Promise.all(all.map(look));
  check(
    'nowe skrzydło u wszystkich',
    after.every((x) => x.wing === 0) && !/przednie skrzydło/i.test(after[1].icon),
    `${after[1].icon} | ${after.map((x) => x.damage).join(' | ')}`,
  );
  const phases = new Set();
  await until(
    'meta u wszystkich',
    async () => {
      phases.add((await look(host)).phase);
      return (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.results);
    },
    900000,
  );
  const facts = await Promise.all(
    all.map((p) =>
      p.page.evaluate(() => {
        const { race } = window.pitwall.session;
        return JSON.stringify([
          race.order().map((c) => [c.driverId, c.finishTime, c.lapTimes, c.damage, c.boosts, c.pits]),
          race.events,
        ]);
      }),
    ),
  );
  const kinds = {};
  for (const e of JSON.parse(facts[0])[1]) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  check('wyniki, szkody, postoje i cały rejestr są identyczne', new Set(facts).size === 1, JSON.stringify(kinds));
  check(
    'po rozbiciu rywala była neutralizacja',
    (kinds.vsc ?? 0) + (kinds.sc ?? 0) > 0 || phases.has('vsc') || phases.has('sc'),
    [...phases].join(),
  );
  check('serwer nie znalazł różnic w stanie', !/inny stan/.test(w.output()));
  await host.page.click('text=Rewanż');
  await until('rewanż', async () =>
    (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.net.race === 2 && s.screen === 'race'),
  );
  const fresh = await Promise.all(all.map(look));
  check(
    'rewanż zaczyna się całymi autami i pełną baterią',
    fresh.every((x) => x.wing === 0 && x.boosts === '0,0,0,0' && x.energy > 0.9 && !x.icon),
    JSON.stringify(fresh[1]),
  );
  check(
    'bez błędów w konsoli',
    all.every((p) => !p.errors.length),
    all.flatMap((p) => p.errors).join('; '),
  );
  await w.stop();
};

/** Wspólny początek: gospodarz wybiera warunki prawdziwymi kliknięciami, reszta daje zgodę i wszyscy ruszają. */
async function under(port, people, clicks) {
  const w = await setup(port, [25, 50, 100].slice(0, people - 1));
  const all = [];
  for (let i = 0; i < people; i++)
    all.push(await w.open(i, i === 2 ? { width: 390, height: 844, touch: true } : { width: 700, height: 400 }));
  const [host] = all;
  await choose(host, ...clicks);
  const shows = (p) =>
    p.page
      .evaluate(() => {
        const { view, session } = window.pitwall;
        const { race } = session;
        const { config } = race;
        return {
          ...{ night: view.mood.night, rain: view.mood.rain, drops: view.rain.mesh.visible, track: view.trackId },
          ...{ time: config.timeOfDay, weather: config.weather, scenario: config.scenario },
          tyres: [...new Set(race.cars.map((c) => c.tyres.compound))].join(),
        };
      })
      .catch(() => null);
  const everywhere = async (name, part, ms = 40000) => {
    let seen = [];
    await until(
      name,
      async () => {
        seen = await Promise.all(all.map(shows));
        return seen.every((s) => s && Object.entries(part).every(([k, v]) => s[k] === v));
      },
      ms,
    ).catch(() => undefined);
    check(
      name,
      seen.every((s) => s && Object.entries(part).every(([k, v]) => s[k] === v)),
      JSON.stringify(seen[1]),
    );
  };
  const go = async () => {
    for (const p of all.slice(1)) await p.page.click('.go');
    await until('zgoda na start', async () => !(await host.page.isDisabled('.go')));
    await host.page.click('.go');
    await until('wyścig u wszystkich', async () =>
      (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.screen === 'race'),
    );
  };
  const same = async (name) => {
    await until(
      'meta u wszystkich',
      async () => (await Promise.all(all.map((p) => p.snapshot()))).every((s) => s.results),
      500000,
    );
    const facts = await Promise.all(
      all.map((p) =>
        p.page.evaluate(() => {
          const { race } = window.pitwall.session;
          return JSON.stringify([
            race.order().map((c) => [c.driverId, c.finishTime, c.lapTimes, c.pits, c.out]),
            race.events,
          ]);
        }),
      ),
    );
    check(name, new Set(facts).size === 1, `${JSON.parse(facts[0])[1].length} zdarzeń`);
    return JSON.parse(facts[0]);
  };
  const end = async () => {
    check('serwer nie znalazł różnic w stanie', !/inny stan/.test(w.output()));
    check(
      'bez błędów w konsoli',
      all.every((p) => !p.errors.length),
      all.flatMap((p) => p.errors).join('; '),
    );
    await w.stop();
  };
  return { w, all, host, everywhere, go, same, end };
}

/** Cztery osoby, noc i ulewa w Monako, odświeżenie strony w boksie, a po wyścigu ten sam pokój w dzień i na sucho. */
suites.ulewa = async () => {
  const n = await under(6500, 4, ['[data-track=monaco]', '[data-timeofday=night]', '[data-weather=rain]']);
  const { all, host } = n;
  await n.everywhere('noc i ulewa u wszystkich już w pokoju', {
    track: 'monaco',
    night: true,
    rain: true,
    drops: true,
  });
  check(
    'gość nie może zmienić pory dnia, pogody ani scenariusza',
    await locked(all[1], '[data-timeofday=day]', '[data-weather=dry]', '[data-scenario=crash]'),
  );
  await n.go();
  await n.everywhere('wszyscy ruszają na W', { time: 'night', weather: 'rain', tyres: 'W', drops: true });
  await wait(9000);
  await all[2].shot('siec-noc-ulewa-telefon');
  // gracz #36 zjeżdża po świeże W i odświeża stronę na stanowisku
  await all[3].page.keyboard.press('b');
  const stop = () =>
    all[3].page.evaluate(() => window.pitwall.session.race.car('var').pit?.phase ?? null).catch(() => null);
  await until('postój', async () => (await stop()) === 'stop', 200000);
  await all[3].page.reload();
  await until(
    'powrót po odświeżeniu w boksie',
    async () => (await all[3].snapshot().catch(() => ({}))).screen === 'race',
    30000,
  );
  await n.everywhere('po odświeżeniu nadal noc, ulewa i W', {
    time: 'night',
    weather: 'rain',
    night: true,
    drops: true,
    tyres: 'W',
  });
  check('po odświeżeniu to samo auto', (await all[3].snapshot()).me === 'var');
  const [order] = await n.same('wyniki, postoje i cały rejestr są identyczne');
  const pits = order.find(([id]) => id === 'var')[3];
  check(
    'postój odbył się raz i z W na W',
    pits.length === 1 && pits[0].compound === 'W',
    JSON.stringify(pits.map((p) => p.compound)),
  );
  await host.page.click('text=Wszyscy do pokoju');
  await until('pokój u wszystkich', async () =>
    (await Promise.all(all.map((p) => p.page.locator('.osoby').count()))).every(Boolean),
  );
  await choose(host, '[data-timeofday=day]', '[data-weather=dry]');
  await n.go();
  await n.everywhere('kolejny wyścig w dzień i na sucho, bez śladu deszczu', {
    time: 'day',
    weather: 'dry',
    night: false,
    rain: false,
    drops: false,
    tyres: 'M',
  });
  await all[2].shot('siec-po-ulewie-telefon');
  await n.end();
};

/** Trzy osoby i jeden bolid komputera: ten sam wypadek u wszystkich, odświeżenie strony tuż po nim i Safety Car. */
suites.scenariusz = async () => {
  const n = await under(6600, 3, ['[data-track=monaco]', '[data-scenario=crash]']);
  const { all } = n;
  await n.go();
  await n.everywhere('scenariusz jest u wszystkich', { scenario: 'crash' });
  const state = (p) =>
    p.page
      .evaluate(() => {
        const { race } = window.pitwall.session;
        const c = race.cars.find((x) => x.trouble?.cause === 'crash');
        return {
          id: c?.driverId ?? null,
          out: JSON.stringify(c?.out && { ...c.out, cleared: null }),
          wheel: window.pitwall.view.loose.g.visible,
          sc: race.control.onTrack,
        };
      })
      .catch(() => ({}));
  await until('wypadek', async () => !!(await state(all[0])).id, 240000);
  await wait(2500);
  await all[1].page.reload();
  await until(
    'powrót po odświeżeniu',
    async () => (await all[1].snapshot().catch(() => ({}))).screen === 'race',
    30000,
  );
  await wait(1500);
  const seen = await Promise.all(all.map(state));
  check(
    'rozbił się bolid komputera, wszędzie tak samo',
    !['prz', 'lem', 'fer'].includes(seen[0].id) &&
      seen.every((s) => s.id === seen[0].id && s.out === seen[0].out && s.wheel),
    JSON.stringify(seen[1]),
  );
  await until('Safety Car na torze', async () => (await Promise.all(all.map(state))).every((s) => s.sc), 200000);
  check('Safety Car wyjechał u wszystkich', true);
  // służby i zabranie auta: każdy patrzy na ten sam wrak na własnym ekranie
  const work = (p) =>
    p.page
      .evaluate((id) => {
        const { session, view } = window.pitwall;
        const { race } = session;
        window.pitwall.watch(id);
        const h = race.control.state.hazards.find((x) => x.driverId === id);
        const { ludzie, wozy, parawany } = view.services;
        const { bryla, podpis } = view.onScreen(id);
        const cleared = race.car(id).out.cleared;
        return { zostalo: h?.clearAt ? h.clearAt - race.time : null, ludzie, wozy, parawany, bryla, podpis, cleared };
      }, seen[0].id)
      .catch(() => ({}));
  const best = all.map(() => null);
  await until(
    'praca służb u wszystkich',
    async () => {
      (await Promise.all(all.map(work))).forEach((s, i) => {
        if (s.zostalo !== null && s.zostalo < 9 && s.zostalo > 2 && s.ludzie >= 2) best[i] ??= s;
      });
      return best.every(Boolean);
    },
    200000,
  );
  check(
    'gospodarz i goście widzą porządkowych i wóz albo parawan przy wraku',
    best.every((s) => s.wozy + s.parawany === 1),
    JSON.stringify(best),
  );
  await until('wrak zabrany', async () => (await Promise.all(all.map(work))).every((s) => s.cleared), 60000);
  await wait(500);
  const gone = await Promise.all(all.map(work));
  check(
    'po zabraniu nikt nie widzi bolidu ani podpisu',
    gone.every((s) => !s.bryla && !s.podpis),
    JSON.stringify(gone[1]),
  );
  const [, events] = await n.same('wyniki i cały rejestr są identyczne');
  check(
    'w rejestrze jest jeden wypadek ze scenariusza',
    events.filter((e) => e.kind === 'retired' && e.reason === 'utrata panowania').length === 1,
  );
  await n.end();
};

/** Wszystko, co pięć osób robi w menu przed wyścigiem, w jego trakcie i między wyścigami. */
suites.pokoj = async () => {
  const w = await setup(6700, [10, 25, 50, 75]);
  const all = [];
  const big = { width: 1920, height: 1080 };
  for (let i = 0; i < 5; i++)
    all.push(await w.open(i, i === 2 ? { width: 390, height: 844, touch: true } : i ? {} : big));
  const [host, a, phone, b, c] = all;
  const names = ['Marta', 'Ola', 'Kuba_88', 'Olek', 'Iga'];
  for (const [i, p] of all.entries()) {
    await p.page.fill('#myname', names[i]);
    await p.page.press('#myname', 'Enter');
  }
  const words = async (p, css = '.ekran') => (await p.page.innerText(css).catch(() => '')).replace(/\s+/g, ' ');
  await until('pięć nazw u każdego', async () =>
    (await Promise.all(all.map((p) => words(p, '.osoby')))).every((t) => names.every((n) => t.includes(n))),
  );
  check('pięć osób widzi się nawzajem w pokoju', true, await words(phone, '.osoby'));

  // osoby, którym się nie uda: gra otwarta z pliku, zaproszenie wpisane w menu
  const other = await host.context.browser().newContext({ viewport: { width: 1366, height: 768 } });
  let guest;
  const file = `file://${join(root, 'dist-plik/index.html')}`;
  const attempt = async (text) => {
    await guest?.close();
    guest = await other.newPage();
    await guest.goto(file);
    await guest.waitForSelector('.code input', { timeout: 40000 });
    await guest.fill('.code input', text);
    await guest.press('.code input', 'Enter');
    await wait(1500);
    return (await guest.innerText('.ekran')).replace(/\s+/g, ' ');
  };
  const wrong = [
    await attempt('X7K92'),
    await attempt(`127.0.0.1:${w.port} zly-kod-1`),
    await attempt(`http://127.0.0.1:${w.port}/?pokoj=${w.code}`),
    await attempt(`127.0.0.1:6999 ${w.code}`),
  ];
  check(
    'sam kod bez znanego adresu: gra mówi, czego brakuje',
    /adresu gospodarza/.test(wrong[0]),
    wrong[0].slice(-220),
  );
  check('zły kod pokoju ma swój komunikat', /Nie można dołączyć/.test(wrong[1]), wrong[1].slice(0, 160));
  check(
    'szósta osoba dowiaduje się, że pokój jest pełny',
    /Pokój jest pełny/.test(wrong[2]) && !/Zapora/.test(wrong[2]),
    wrong[2].slice(0, 160),
  );
  check(
    'brak serwera ma swój komunikat i radę',
    /Brak odpowiedzi/.test(wrong[3]) && /Zapora/.test(wrong[3]),
    wrong[3].slice(0, 160),
  );
  await guest.reload();
  await guest.waitForSelector('text=Wróć do menu', { timeout: 40000 });
  await guest.click('text=Wróć do menu');
  check('z nieudanego połączenia wraca się do menu', /Szybki wyścig/.test(await guest.innerText('.ekran')));
  await other.close();

  // gotowość przetrwa odświeżenie strony, a przerwa w pokoju nie zabiera miejsca
  for (const p of [a, phone, b, c]) await p.page.click('.go');
  await until('zgoda na start', async () => !(await host.page.isDisabled('.go')));
  await host.shot('lobby');
  await phone.shot('lobby-telefon');
  await a.page.reload();
  await until('powrót do pokoju po odświeżeniu', async () => /Ola/.test(await words(a, '.osoby .me')), 30000);
  check(
    'odświeżenie w pokoju wraca prosto na swoje miejsce',
    /Ola.*Ty/.test(await words(a, '.osoby .me')),
    await words(a, '.osoby .me'),
  );
  w.proxies[1].freeze(true);
  await until('gospodarz widzi rozłączoną osobę', async () =>
    /Kuba_88[^A-Z]*Ob?[^]*rozłączony|rozłączony/.test(await words(host, '.osoby')),
  );
  w.proxies[1].freeze(false);
  await until(
    'powrót po przerwie w pokoju',
    async () => !/rozłączony/.test(await words(host, '.osoby')) && /Kuba_88/.test(await words(phone, '.osoby .me')),
    20000,
  );
  for (const p of [a, phone, b, c]) if (/Jestem gotowy/.test(await words(p, '.nx'))) await p.page.click('.go');
  await until('znowu komplet gotowych', async () => !(await host.page.isDisabled('.go')));
  await host.page.click('.go');
  const racing = async (n) =>
    (await Promise.all(all.map((p) => p.snapshot().catch(() => ({}))))).every(
      (s) => s.screen === 'race' && s.net?.race === n,
    );
  await until('wyścig u wszystkich', () => racing(1));

  // jedna osoba otwiera ustawienia i zmienia je, a wyścig jedzie u wszystkich, także jej bolid
  await wait(7000);
  await a.page.click('#c-pause');
  await a.page.click('text=Ustawienia');
  const from = await Promise.all([host, a, b].map((p) => p.snapshot()));
  const mine = await a.car('lem');
  await a.page.selectOption('#gq', 'medium');
  await a.page.focus('#pauza input[type=range] >> nth=1');
  // litera w ustawieniach nie może być poleceniem dla bolidu
  await a.page.keyboard.press('3');
  await wait(2500);
  const to = await Promise.all([host, a, b].map((p) => p.snapshot()));
  const moved = await a.car('lem');
  check(
    'ustawienia jednej osoby nie zatrzymują nikogo',
    to.every((s, i) => s.step - from[i].step > 120),
    to.map((s, i) => s.step - from[i].step).join(),
  );
  check(
    'jej bolid jedzie dalej w tym samym tempie',
    moved.distance > mine.distance + 40 && moved.tempo === mine.tempo,
    `${(moved.distance - mine.distance).toFixed(0)} m, ${moved.tempo}`,
  );
  await a.shot('ustawienia-w-wyscigu');
  await a.page.click('text=Wróć do wyścigu');
  await a.page.keyboard.press('3');
  await until('po powrocie skróty znowu działają', async () => (await host.car('lem')).tempo === 'attack');

  // gospodarz zabiera wszystkich do pokoju i wybiera inny tor
  await host.page.click('#c-pause');
  await host.page.click('text=Wszyscy do pokoju');
  await host.page.click('text=Na pewno przerwij wyścig');
  await until('pokój u wszystkich', async () =>
    (await Promise.all(all.map((p) => p.page.locator('.osoby').count()))).every(Boolean),
  );
  await choose(host, '[data-track=monaco]', '#laps-number=64');
  await until('nowy tor i własną liczbę okrążeń widać u wszystkich', async () =>
    (await Promise.all(all.map((p) => words(p)))).every((t) => /Monako, 64 okrążenia/.test(t)),
  );
  for (const p of [a, phone, b, c]) await p.page.click('.go');
  await until('zgoda na drugi wyścig', async () => !(await host.page.isDisabled('.go')));
  await host.page.click('.go');
  await until('drugi wyścig', () => racing(2), 40000);
  const second = await Promise.all(
    all.map((p) =>
      p.page.evaluate(() => {
        const { view, session } = window.pitwall;
        return `${view.trackId}, ${session.race.config.laps}, ${session.race.car('prz').tempo}`;
      }),
    ),
  );
  check(
    'następny wyścig jest na innym torze i na wybraną liczbę okrążeń, bez śladu poprzedniego',
    second.every((x) => x === 'monaco, 64, normal'),
    second.join(' | '),
  );

  // wyjście z pokoju i powrót z menu
  await b.page.click('#c-pause');
  await b.page.click('text=Opuść pokój');
  await b.page.click('text=Na pewno opuść pokój');
  check(
    'po wyjściu jest menu, a wyścig innych trwa',
    /Szybki wyścig/.test(await words(b)) && (await host.snapshot()).screen === 'race',
  );
  await until('gospodarz widzi, że ktoś wyszedł', async () => /rozłączony/.test(await words(host, '#tower')), 20000);
  await b.page.click('text=Graj ze znajomymi');
  await b.page.click('text=Wróć do ostatniego pokoju');
  await until('powrót do trwającego wyścigu', async () => (await b.snapshot()).screen === 'race', 20000);
  check('powrót z menu oddaje to samo auto', (await b.snapshot()).me === 'var', (await b.snapshot()).me);
  check('serwer nie znalazł różnic w stanie', !/inny stan/.test(w.output()));
  check(
    'bez błędów w konsoli',
    all.every((p) => !p.errors.length),
    all.flatMap((p) => p.errors).join('; '),
  );
  await w.stop();
};

/** Serwer liczy wyścig times razy szybciej, a połączenia i ich limity czasu zostają zwykłe. Tylko w kopii z tej próby. */
const hurry = (times) => `const roomUpdate = Room.prototype.update;
Room.prototype.update = function (now) {
  if (this.running && !this.running.session.race.over) this.rest += (Math.min(1000, now - this.last) / 1000) * ${times - 1};
  return roomUpdate.call(this, now);
};`;

/** Weekend ze sprintem we dwoje: od pokoju po punkty głównego wyścigu. */
suites.weekend = async () => {
  const port = 7000;
  const laps = 6;
  let w = await setup(port, [40], hurry(5));
  let [host, guest] = [await w.open(0), await w.open(1)];
  const pair = () => [host, guest];
  const words = async (p, css = '.ekran') => (await p.page.innerText(css).catch(() => '')).replace(/\s+/g, ' ').trim();
  const both = async (what, fn, ms) => until(what, async () => (await Promise.all(pair().map(fn))).every(Boolean), ms);
  const named = async () => {
    for (const [i, p] of pair().entries()) {
      await p.page.fill('#myname', ['Marta', 'Olek'][i]);
      await p.page.press('#myname', 'Enter');
    }
    await both('nazwy w pokoju', async (p) => {
      const seats = await words(p, '.osoby');
      return seats.includes('Marta') && seats.includes('Olek');
    });
  };
  /** Stan sesji i weekendu u jednej osoby. */
  const look = (p) =>
    p.page.evaluate(() => {
      const s = window.pitwall?.getSnapshot();
      const race = window.pitwall?.session?.race;
      const state = race?.session?.state;
      return {
        screen: s?.screen,
        stage: s?.stage?.id ?? null,
        over: !!s?.results,
        part: state?.part ?? null,
        phase: state?.phase ?? null,
        runner: state ? state.runners[race.cars.findIndex((c) => c.driverId === s.me)] : null,
        me: s?.me,
        done: s?.weekend?.results.map((r) => r.id).join() ?? '',
        results: JSON.stringify(s?.weekend?.results ?? null),
      };
    });
  /** Gospodarz rusza z następną sesją, a gość wcześniej zgłasza gotowość, jeśli pokój tego chce. */
  const go = async (id) => {
    const ready = guest.page.locator('.pri.go:not(.done)');
    if (await ready.count()) await ready.click();
    await until(`zgoda na start: ${id}`, async () => !(await host.page.isDisabled('.pri.go')));
    await host.page.click('.pri.go');
    await both(
      `${id} u obu`,
      async (p) => {
        const { screen, stage } = await look(p);
        return screen === 'race' && stage === id;
      },
      30000,
    );
  };
  /** Czeka na koniec sesji u obu osób i porównuje to, co widzą. */
  const finish = async (id, ms) => {
    await both(`koniec: ${id}`, async (p) => (await look(p)).done.split(',').at(-1) === id, ms);
    const [a, b] = await Promise.all(pair().map(look));
    check(`${id}: gospodarz i gość mają te same czasy, miejsca, kary i punkty`, a.results === b.results, a.done);
    return JSON.parse(a.results).at(-1);
  };
  /** Z wyników do ekranu przed następną sesją: gospodarz prowadzi cały pokój. */
  const onward = async () => {
    await host.page.locator('#results .pri.go').click({ timeout: 60000 });
    await both('pokój wraca do weekendu', async (p) => (await look(p)).screen !== 'race', 20000);
    for (const p of pair()) await p.page.evaluate(() => (location.hash = '#weekend'));
    await both('ekran weekendu', async (p) => (await p.page.locator('.prog').count()) > 0);
  };
  const slots = async (label) => {
    const [a, b] = await Promise.all(pair().map((p) => p.page.locator('.slots li').allInnerTexts()));
    const clean = (list) =>
      list.map((t) =>
        t
          .replace(/\s+/g, ' ')
          .replace(/ ?(Ty|TY)\b/, '')
          .trim(),
      );
    check(
      `${label}: te same pola u obu, każde raz`,
      clean(a).join() === clean(b).join() &&
        clean(a)
          .map((t) => t.split(' ')[0])
          .join('') === '12345',
      clean(a).join(' | '),
    );
  };

  await named();
  await choose(host, '[data-track=spielberg]', '[data-cars="5"]', '[data-format=sprint]', `#laps-number=${laps}`);
  await both('program w pokoju', async (p) => /Sprint/.test(await words(p, '.prog')));
  check('gość widzi program weekendu z punktami', /punkty: 8.*punkty: 25/.test(await words(guest, '.prog')));
  await host.shot('siec-weekend-pokoj');

  await go('sprint-lap');
  await finish('sprint-lap', 120000);
  await onward();
  await slots('sprint');
  await guest.shot('siec-weekend-pola');
  await go('sprint');
  const sprint = await finish('sprint', 150000);
  check('sprint daje punkty 8, 7, 6, 5, 4', sprint.rows.map((r) => r.points).join() === '8,7,6,5,4');
  await onward();

  await go('quali');
  await guest.page.click('#ses-run [data-tyre=S]');
  await guest.page.click('#ses-go');
  await until('gość wyjeżdża u gospodarza', () =>
    host.page.evaluate(() => {
      const { race } = window.pitwall.session;
      return race.session.state.runners[race.cars.findIndex((c) => c.driverId === 'lem')].stage !== 'garage';
    }),
  );
  await guest.page.reload();
  await until('gość wraca do Q1', async () => (await look(guest).catch(() => ({}))).stage === 'quali', 40000);
  const back = await look(guest);
  check('po odświeżeniu ten sam bolid jest na torze', back.me === 'lem' && back.runner.stage !== 'garage');
  for (const p of pair()) if (await p.page.locator('#ses-auto').count()) await p.page.click('#ses-auto');
  await both('Q2', async (p) => (await look(p)).part === 1, 240000);
  await until('Q2 trwa', async () => (await look(host)).phase === 'run');
  // w połowie Q2 gospodarz zamyka serwer i włącza go od nowa
  await w.stop();
  check('serwer nie znalazł różnic w stanie przed zamknięciem', !/inny stan/.test(w.output()));
  const files = readdirSync(join(w.dir, 'zapisy')).filter((f) => f.startsWith('weekend-'));
  check('weekend leży w jednym pliku', files.length === 1, files.join());
  w = await setup(port, [40], hurry(5), w.dir);
  [host, guest] = [await w.open(0), await w.open(1)];
  await named();
  await both('wznowiony weekend w pokoju', async (p) => /Kwalifikacje/.test(await words(p, '.prog')));
  check('nowy serwer mówi o niedokończonym weekendzie', /niedokończony weekend/.test(w.output()));
  await go('quali');
  // wznowienie zaczyna się od przerwy po Q1, a następna jest już Q2
  await until('Q2 po wznowieniu', async () => (await look(host)).phase === 'run', 40000);
  const resumed = await look(host);
  check('kwalifikacje wracają od Q2, a nie od początku', resumed.part === 1, String(resumed.part));
  check('gość ma swój bolid', (await look(guest)).me === 'lem');
  w.proxies[0].freeze(true);
  await wait(13000);
  w.proxies[0].freeze(false);
  await until('gość wraca po przerwie', async () => (await guest.snapshot()).net?.status === 'online', 30000);
  for (const p of pair()) if (await p.page.locator('#ses-auto').count()) await p.page.click('#ses-auto');
  const quali = await finish('quali', 300000);
  check('każdy kierowca jest w klasyfikacji raz', new Set(quali.rows.map((r) => r.driverId)).size === 5);
  await host.shot('siec-weekend-q-wyniki');
  await onward();
  await slots('wyścig');
  await go('race');
  check(
    'wyścig ma zamówiony dystans',
    (await host.page.evaluate(() => window.pitwall.session.race.config.laps)) === laps,
  );
  const race = await finish('race', 300000);
  check('wyścig daje punkty według mety', race.rows[0].points === 25, race.rows.map((r) => r.points).join());
  await onward();
  const tables = await Promise.all(pair().map((p) => p.page.locator('#weekend-points tbody tr').allInnerTexts()));
  const sums = tables.map((t) => t.map((x) => x.replace(/\s+/g, ' ').trim()));
  const total = (id) =>
    [sprint, race].flatMap((r) => r.rows).reduce((n, r) => n + (r.driverId === id ? r.points : 0), 0);
  check(
    'suma punktów to sprint i wyścig, policzone raz',
    [...new Set(race.rows.map((r) => r.driverId))]
      .map(total)
      .sort((a, b) => b - a)
      .join() ===
      sums[0]
        .map((t) => Number(/(\d+)$/.exec(t)?.[1]))
        .sort((a, b) => b - a)
        .join(),
    sums[0].join(' | '),
  );
  await guest.shot('siec-weekend-koniec');
  // następny weekend w tym samym pokoju zaczyna z czystą tabelą
  await go('sprint-lap');
  check('rewanż: nowy weekend bez starych wyników i punktów', (await look(guest)).done === '');
  check('serwer nie znalazł różnic w stanie', !/inny stan/.test(w.output()));
  check(
    'bez błędów w konsoli',
    pair().every((p) => !p.errors.length),
    pair()
      .flatMap((p) => p.errors)
      .join('; '),
  );
  await w.stop();
};

/** Pełne GP na dziesięć aut we dwoje: trening z programem, Q1–Q3, odprawa i krótki wyścig. */
suites.dziesiatka = async () => {
  const w = await setup(7400, [40], hurry(5));
  const pair = [await w.open(0), await w.open(1)];
  const [host, guest] = pair;
  const both = async (what, fn, ms) => until(what, async () => (await Promise.all(pair.map(fn))).every(Boolean), ms);
  const text = async (p, css) => (await p.page.innerText(css).catch(() => '')).replace(/\s+/g, ' ').trim();
  const look = (p) =>
    p.page.evaluate(() => {
      const s = window.pitwall?.getSnapshot();
      const race = window.pitwall?.session?.race;
      const state = race?.session?.state;
      return {
        stage: s?.screen === 'race' ? (s.stage?.id ?? null) : null,
        part: state?.part ?? null,
        runners: state?.runners.map((r, i) => ({ id: race.cars[i].driverId, ...r })) ?? [],
        contacts: race?.events.filter((e) => e.kind === 'contact').length ?? 0,
        results: s?.weekend?.results ?? [],
      };
    });
  const runner = async (p, id) => (await look(p)).runners.find((r) => r.id === id);
  const go = async (id) => {
    const ready = guest.page.locator('.pri.go:not(.done)');
    if (await ready.count()) await ready.click();
    await until(`zgoda na start: ${id}`, async () => !(await host.page.isDisabled('.pri.go')));
    await host.page.click('.pri.go');
    await both(`${id} u obu`, async (p) => (await look(p)).stage === id, 40000);
  };
  /** Kto zjeżdżał z drogi: zbierane u obu osób przez całą sesję. */
  const aside = pair.map(() => new Set());
  let contacts = 0;
  const finish = async (id, ms) => {
    await both(
      `koniec: ${id}`,
      async (p) => {
        const v = await look(p);
        for (const r of v.runners) if (r.way?.side) aside[pair.indexOf(p)].add(`${id} ${r.id}`);
        if (id !== 'race') contacts = Math.max(contacts, v.contacts);
        return v.results.at(-1)?.id === id;
      },
      ms,
    );
    const [a, b] = await Promise.all(pair.map(look));
    check(`${id}: gospodarz i gość mają te same wyniki`, JSON.stringify(a.results) === JSON.stringify(b.results));
    return a.results.at(-1);
  };
  const onward = async () => {
    await host.page.locator('#results .pri.go').click({ timeout: 60000 });
    await both('pokój wraca do weekendu', async (p) => (await look(p)).stage === null, 20000);
    for (const p of pair) await p.page.evaluate(() => (location.hash = '#weekend'));
    await both('ekran weekendu', async (p) => (await p.page.locator('.prog').count()) > 0);
  };

  for (const [i, p] of pair.entries()) {
    await p.page.fill('#myname', ['Marta', 'Olek'][i]);
    await p.page.press('#myname', 'Enter');
  }
  await both('nazwy w pokoju', async (p) => {
    const seats = await text(p, '.osoby');
    return seats.includes('Marta') && seats.includes('Olek');
  });
  await choose(
    host,
    '[data-track=spielberg]',
    '[data-cars="10"]',
    '[data-format=full]',
    '#pick-practice',
    '#laps-number=6',
  );
  await both('trening w programie', async (p) => /Trening/.test(await text(p, '.prog')));

  await go('practice');
  const [first, me] = await Promise.all(pair.map((p) => p.page.evaluate(() => window.pitwall.getSnapshot().me)));
  await guest.page.click('[data-program=quali]');
  await until('program gościa u gospodarza', async () => (await runner(host, me))?.program === 'quali');
  await host.page.click('#ses-go');
  // gość wyjeżdża dopiero podczas próby gospodarza: potem studzi opony i musi go przepuścić
  await until('próba gospodarza', async () => (await runner(host, first)).stage === 'timed', 60000);
  await guest.page.click('#ses-go');
  await until('gość wyjeżdża u gospodarza', async () => (await runner(host, me)).stage !== 'garage');
  await finish('practice', 400000);
  check(
    'gość robi miejsce i widzą to obie osoby',
    aside.every((s) => s.has(`practice ${me}`)),
    aside.map((s) => [...s].join()).join(' | '),
  );
  await onward();
  await both('wnioski z treningu', async (p) => (await p.page.locator('#practice-study').count()) === 1);
  await guest.shot('siec-dziesiatka-trening');

  await go('quali');
  for (const p of pair) await p.page.click('#ses-auto');
  const quali = await finish('quali', 500000);
  check('dziesięć aut jest w klasyfikacji raz', new Set(quali.rows.map((r) => r.driverId)).size === 10);
  check('przepuszczanie bez kontaktów', contacts === 0, String(contacts));
  await onward();
  await both('odprawa z planem', async (p) => /radzi inżynier/i.test(await text(p, '#race-brief')));
  await guest.shot('siec-dziesiatka-odprawa');

  await go('race');
  const race = await finish('race', 400000);
  check('dziesięć aut w wynikach wyścigu', race.rows.length === 10);
  check('serwer nie znalazł różnic w stanie', !/inny stan/.test(w.output()));
  const errors = pair.flatMap((p) => p.errors);
  check('bez błędów w konsoli', !errors.length, errors.join('; '));
  await w.stop();
};

const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : ['krotki', 'caly']) {
  console.log(`— ${name} —`);
  await suites[name]();
}
console.log(failed ? `Nieudane: ${failed}` : 'Wszystko w porządku.');
process.exit(failed ? 1 : 0);
