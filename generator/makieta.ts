/**
 * Makieta do obejrzenia bez instalowania czegokolwiek: jeden plik z mapą wariantów i prawdziwą grą na każdym z nich.
 * Dane wstawia do strony generator/zbuduj-makiete.ts.
 */
import type { TrackPack } from '../src/own-track/pack.ts';
import { uruchom } from './uruchom.tsx';
import './makieta.css';

export interface OpisWariantu {
  readonly klucz: string;
  readonly paczka: string;
  readonly nazwa: string;
  readonly opis: string;
  readonly glowny: boolean;
  readonly kolor: string;
  /** Pary: co i ile. */
  readonly liczby: ReadonlyArray<readonly [string, string]>;
  /** Co tor zmienia w prawdziwym mieście, zdanie po zdaniu. */
  readonly zmiany: readonly string[];
}
export interface OpisMakiety {
  readonly nazwa: string;
  readonly miejsce: string;
  readonly data: string;
  readonly zrodla: string;
  readonly warianty: readonly OpisWariantu[];
}

async function dane(id: string): Promise<string> {
  const tekst = document.getElementById(`dane-${id}`)?.textContent;
  if (!tekst) throw new Error('W tym pliku brakuje danych toru. Pobierz go jeszcze raz.');
  const bajty = Uint8Array.from(atob(tekst.trim()), (c) => c.charCodeAt(0));
  return new Response(new Blob([bajty]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

const el = <K extends keyof HTMLElementTagNameMap>(znacznik: K, klasa = '', tekst = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(znacznik);
  if (klasa) e.className = klasa;
  if (tekst) e.textContent = tekst;
  return e;
};

async function start(): Promise<void> {
  const opis = JSON.parse(await dane('opis')) as OpisMakiety;
  document.title = `${opis.nazwa}: makieta`;
  const strona = document.getElementById('mapa')!;
  const plan = el('div', 'plan');
  const ramy = { trasa: el('div', 'rama'), boksy: el('div', 'rama') };
  ramy.trasa.innerHTML = await dane('plan');
  przesuwanie(ramy.trasa);
  let widok: keyof typeof ramy = 'trasa';
  let wBoksach = '';
  const bok = el('aside');
  bok.append(el('h1', '', opis.nazwa), el('p', 'miejsce', opis.miejsce));
  let wybrany = opis.warianty.find((w) => w.glowny) ?? opis.warianty[0]!;

  const lista = el('div', 'warianty');
  const karty = opis.warianty.map((w) => {
    const b = el('button', 'wariant');
    b.type = 'button';
    b.style.setProperty('--kolor', w.kolor);
    b.append(el('b', '', `${w.nazwa}${w.glowny ? ' (główny)' : ''}`), el('span', '', w.opis));
    const dl = el('dl');
    for (const [co, ile] of w.liczby) dl.append(el('dt', '', co), el('dd', '', ile));
    b.append(dl);
    b.onclick = () => {
      wybrany = w;
      odswiez();
    };
    lista.append(b);
    return [w, b] as const;
  });
  bok.append(lista);

  const pole = (tekst: string, opcje: ReadonlyArray<readonly [string, string]>): HTMLSelectElement => {
    const l = el('label', '', tekst);
    const s = el('select');
    for (const [v, t] of opcje) s.append(Object.assign(el('option', '', t), { value: v }));
    l.append(s);
    ustawienia.append(l);
    return s;
  };
  const ustawienia = el('div', 'ustawienia');
  const auta = pole('Bolidy', [
    ['10', '10'],
    ['5', '5'],
  ]);
  const okrazenia = pole('Okrążenia', [
    ['3', '3'],
    ['5', '5'],
    ['10', '10'],
  ]);
  const pora = pole('Pora', [
    ['', 'Dzień'],
    ['noc', 'Noc'],
  ]);
  const pogoda = pole('Pogoda', [
    ['', 'Sucho'],
    ['deszcz', 'Ulewa'],
  ]);
  bok.append(ustawienia);
  const jedz = el('button', 'jedz');
  jedz.type = 'button';
  bok.append(jedz);

  const widoki = el('div', 'widoki');
  const zakladki = (
    [
      ['trasa', 'Cała trasa'],
      ['boksy', 'Boksy z góry'],
    ] as const
  ).map(([co, tekst]) => {
    const b = el('button', '', tekst);
    b.type = 'button';
    b.onclick = () => {
      widok = co;
      odswiez();
    };
    widoki.append(b);
    return [co, b] as const;
  });
  plan.append(widoki, ramy.trasa, ramy.boksy);

  // warstwy planu mają klasy, więc włącza się je bez rysowania od nowa
  const warstwy = el('div', 'warstwy');
  const warstwa = (tekst: string, wlaczona: boolean): HTMLInputElement => {
    const l = el('label');
    const w = Object.assign(el('input'), { type: 'checkbox', checked: wlaczona, onchange: () => odswiez() });
    l.append(w, document.createTextNode(` ${tekst}`));
    warstwy.append(l);
    return w;
  };
  const wszystkie = warstwa('Wszystkie warianty', true);
  const miasto = warstwa('Ulice i budynki', true);
  const zmienione = warstwa('Zmiany wobec miasta', true);
  const lista_ = el('ul', 'zmiany');
  const legenda = el('p', 'legenda');
  for (const [klasa, tekst] of [
    ['usuniete', 'dom usunięty w grze'],
    ['deptak', 'deptak pod asfaltem'],
    ['lacznik', 'dorysowana jezdnia'],
  ] as const) {
    const o = el('span', '', tekst);
    o.prepend(el('i', klasa));
    legenda.append(o);
  }
  warstwy.append(legenda, lista_);
  bok.append(
    warstwy,
    el(
      'p',
      'pomoc',
      'Mapa: kółko myszy przybliża, przeciąganie przesuwa. W wyścigu przycisk „Zwiedzaj miasto” włącza wolną kamerę.',
    ),
    el('p', 'zrodla', `${opis.zrodla} Stan z ${opis.data}.`),
  );
  strona.append(plan, bok);
  function odswiez(): void {
    for (const [w, b] of karty) b.setAttribute('aria-pressed', String(w === wybrany));
    for (const [co, b] of zakladki) b.setAttribute('aria-pressed', String(co === widok));
    for (const w of opis.warianty)
      for (const g of ramy.trasa.querySelectorAll<SVGElement>(`.w-${w.klucz}`))
        g.style.display = wszystkie.checked || w === wybrany ? '' : 'none';
    // wybrany wariant leży na wierzchu, bo na wspólnych ulicach zasłaniałby go inny
    const wybranyTor = ramy.trasa.querySelector(`.tor.w-${wybrany.klucz}`);
    wybranyTor?.parentNode?.append(wybranyTor);
    const pokaz = (klasy: string, tak: boolean): void => {
      for (const g of plan.querySelectorAll<SVGElement>(klasy)) g.style.display = tak ? '' : 'none';
    };
    ramy.trasa.hidden = widok !== 'trasa';
    ramy.boksy.hidden = widok !== 'boksy';
    wszystkie.disabled = widok === 'boksy';
    legenda.hidden = lista_.hidden = !zmienione.checked;
    lista_.replaceChildren(...wybrany.zmiany.map((t) => el('li', '', t)));
    jedz.textContent = `Wczytaj tor ${wybrany.klucz} w 3D`;
    const warstwyPlanu = (): void => {
      pokaz('.obszary, .ulice, .budynki', miasto.checked);
      pokaz('svg > .zmiany', zmienione.checked);
    };
    warstwyPlanu();
    if (widok !== 'boksy' || wBoksach === wybrany.klucz) return;
    const klucz = (wBoksach = wybrany.klucz);
    ramy.boksy.textContent = 'Rysuję boksy…';
    void dane(`boksy-${klucz}`)
      .then((svg) => {
        if (wBoksach !== klucz) return;
        ramy.boksy.innerHTML = svg;
        przesuwanie(ramy.boksy);
        warstwyPlanu();
      })
      .catch(() => (ramy.boksy.textContent = 'Ten wariant nie ma jeszcze boksów.'));
  }
  odswiez();

  jedz.onclick = () => {
    jedz.disabled = true;
    jedz.textContent = 'Wczytuję miasto…';
    void dane(wybrany.paczka).then((t) => {
      strona.remove();
      uruchom(
        document.getElementById('root')!,
        JSON.parse(t) as TrackPack,
        {
          auta: auta.value === '5' ? 5 : 10,
          okrazenia: Number(okrazenia.value),
          noc: !!pora.value,
          deszcz: !!pogoda.value,
        },
        () => location.reload(),
      );
    });
  };
}

/** Przybliżanie i przesuwanie planu przez zmianę wycinka SVG. */
function przesuwanie(rama: HTMLElement): void {
  const plan = rama.querySelector('svg')!;
  const svg = plan;
  const caly = svg.viewBox.baseVal;
  const pelna = caly.width;
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  let v = { x: caly.x, y: caly.y, w: caly.width, h: caly.height };
  const ustaw = (): void => svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
  const naMape = (e: MouseEvent): DOMPoint =>
    new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  plan.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = naMape(e);
      const k = Math.min(1.4, Math.max(0.7, Math.exp(e.deltaY * 0.0015)));
      if (v.w * k > pelna * 1.5 || v.w * k < 60) return;
      v = { x: p.x + (v.x - p.x) * k, y: p.y + (v.y - p.y) * k, w: v.w * k, h: v.h * k };
      ustaw();
    },
    { passive: false },
  );
  let z: DOMPoint | null = null;
  plan.addEventListener('pointerdown', (e) => {
    z = naMape(e);
    plan.setPointerCapture(e.pointerId);
  });
  plan.addEventListener('pointermove', (e) => {
    if (!z) return;
    const p = naMape(e);
    v = { ...v, x: v.x + z.x - p.x, y: v.y + z.y - p.y };
    ustaw();
  });
  plan.addEventListener('pointerup', () => (z = null));
}

start().catch((e: unknown) => {
  document.getElementById('mapa')!.textContent = e instanceof Error ? e.message : String(e);
});
