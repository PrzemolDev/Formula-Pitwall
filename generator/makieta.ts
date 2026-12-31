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
  plan.innerHTML = await dane('plan');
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

  // warstwy planu mają klasy, więc włącza się je bez rysowania od nowa
  const warstwy = el('div', 'warstwy');
  const wszystkie = el('input');
  for (const [pole_, tekst] of [[wszystkie, 'Pokaż na mapie wszystkie warianty']] as const) {
    const l = el('label');
    pole_.type = 'checkbox';
    pole_.checked = true;
    pole_.onchange = () => odswiez();
    l.append(pole_, document.createTextNode(` ${tekst}`));
    warstwy.append(l);
  }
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
    for (const [w, b] of karty) {
      b.setAttribute('aria-pressed', String(w === wybrany));
      for (const g of plan.querySelectorAll<SVGElement>(`.w-${w.klucz}`))
        g.style.display = wszystkie.checked || w === wybrany ? '' : 'none';
    }
    jedz.textContent = `Wczytaj tor ${wybrany.klucz} w 3D`;
  }
  odswiez();
  przesuwanie(plan);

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
function przesuwanie(plan: HTMLElement): void {
  const svg = plan.querySelector('svg')!;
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
