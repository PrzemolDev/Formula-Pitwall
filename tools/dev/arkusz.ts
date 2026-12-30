/**
 * Wspólny arkusz miniatur audytu: najpierw największe odstępstwa, potem każdy tor i pogoda osobno. Ta sama strona służy
 * człowiekowi (arkusz.html) i do zrobienia obrazów PNG, które da się obejrzeć bez przeglądarki.
 */
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Browser } from './browser.ts';

export interface Tile {
  /** monza/noc-ulewa/za-grupa */
  readonly key: string;
  readonly track: string;
  readonly scenario: string;
  readonly shot: string;
  readonly state: string;
  readonly tone: 'bad' | 'look' | 'good' | 'none';
  /** Dlaczego zdjęcie jest na liście: przyczyna alarmu albo informacja, że nic się nie zmieniło. */
  readonly why: string;
  readonly percent: number | null;
  readonly ssim: number | null;
  readonly small: number | null;
  readonly files: { readonly before?: string; readonly now: string; readonly map?: string };
  readonly before: string;
}
export interface Strip {
  readonly key: string;
  readonly about: string;
  readonly before: readonly string[];
  readonly now: readonly string[];
  readonly note: string;
}

const TONES = { bad: 0, look: 1, none: 2, good: 3 } as const;
/**
 * Kolejność oglądania: najpierw błędy, potem zmiany od najbardziej widocznej. O miejscu decyduje większa z dwóch
 * ocen, całego obrazu i najmocniej zmienionego małego pola, żeby drobny element nie zginął na końcu listy.
 */
export const weight = (t: Pick<Tile, 'percent' | 'ssim' | 'small'>): number =>
  Math.max(t.percent ?? 0, (t.small ?? 0) / 4, (1 - (t.ssim ?? 1)) * 100);
export const inOrder = (tiles: readonly Tile[]): Tile[] =>
  [...tiles].sort((a, b) => TONES[a.tone] - TONES[b.tone] || weight(b) - weight(a) || a.key.localeCompare(b.key));

const safe = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const number = (n: number | null, unit = ''): string => (n === null ? '–' : `${String(n).replace('.', ',')}${unit}`);

const row = (t: Tile): string => {
  const image = (file: string | undefined, name: string): string =>
    `<figure>${file ? `<img loading="lazy" src="${safe(file)}" alt="${safe(`${t.key}, ${name}`)}">` : '<div class="none">brak</div>'}<figcaption>${name}</figcaption></figure>`;
  return `<article class="${t.tone}"><h3>${safe(t.key)} <b>${safe(t.state)}</b></h3>
<p>${safe(t.why)}</p><p class="n">zmienione punkty ${number(t.percent, '%')} · najmocniejsze małe pole ${number(t.small, '%')} · SSIM ${number(t.ssim)}</p>
<div class="r">${image(t.files.before, safe(t.before))}${image(t.files.now, 'teraz')}${image(t.files.map, 'różnice')}</div></article>`;
};
const strip = (s: Strip): string => {
  const line = (name: string, files: readonly string[]): string =>
    files.length
      ? `<div class="s"><span>${name}</span>${files.map((f) => `<img loading="lazy" src="${safe(f)}" alt="">`).join('')}</div>`
      : '';
  return `<article class="strip"><h3>${safe(s.key)}</h3><p>${safe(s.about)}. ${safe(s.note)}</p>${line('przed', s.before)}${line('teraz', s.now)}</article>`;
};

export function page(title: string, tiles: readonly Tile[], strips: readonly Strip[], top = 10): string {
  const sorted = inOrder(tiles);
  const worst = sorted.filter((t) => t.tone !== 'good').slice(0, top);
  const groups = [...new Set(tiles.map((t) => `${t.track}-${t.scenario}`))];
  const section = (id: string, name: string, body: string): string =>
    body ? `<section id="${id}"><h2>${safe(name)}</h2>${body}</section>` : '';
  return `<!DOCTYPE html><html lang="pl"><meta charset="utf-8"><title>${safe(title)}</title><style>
body{margin:0;padding:16px;background:#101418;color:#e8ecef;font:15px/1.4 system-ui}h1{font-size:22px}h2{margin:24px 0 8px;font-size:19px}
article{margin:0 0 14px;padding:8px 10px;background:#1a2026;border-left:5px solid #667}article.bad{border-color:#ff5a4a}article.look{border-color:#ffb52e}article.good{border-color:#3fbf72}
h3{margin:0;font-size:16px}h3 b{margin-left:8px;font-weight:500;opacity:.8}p{margin:3px 0}.n{opacity:.7;font-size:13px}
.r{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}figure{margin:0}figcaption{font-size:12px;opacity:.7}.r img{width:100%;display:block}.none{aspect-ratio:16/9;display:grid;place-items:center;background:#0b0e11}
.s{display:flex;gap:3px;align-items:center;margin:3px 0}.s span{width:44px;font-size:12px;opacity:.7}.s img{flex:1;min-width:0}</style>
<h1>${safe(title)}</h1>
${[worst.slice(0, 5), worst.slice(5)]
  .map((part, i) => section(i ? 'najwieksze-2' : 'najwieksze', 'Największe odstępstwa', part.map(row).join('\n')))
  .join('\n')}
${groups
  .map((g) =>
    section(
      g,
      g.replace('-', ': '),
      inOrder(tiles.filter((t) => `${t.track}-${t.scenario}` === g))
        .map(row)
        .join('\n'),
    ),
  )
  .join('\n')}
${[...new Set(strips.map((s) => s.key.split('/')[0]!))]
  .map((track) =>
    section(
      `ruch-${track}`,
      `Krótkie sekwencje ruchu: ${track}`,
      strips
        .filter((s) => s.key.startsWith(`${track}/`))
        .map(strip)
        .join('\n'),
    ),
  )
  .join('\n')}</html>`;
}

/** Zapisuje arkusz.html i po jednym obrazie na część, nie wyższym, niż da się wyraźnie obejrzeć. Zwraca nazwy obrazów. */
export async function sheets(
  dir: string,
  title: string,
  tiles: readonly Tile[],
  strips: readonly Strip[],
): Promise<string[]> {
  for (const old of readdirSync(dir)) if (/^arkusz-.*\.png$/.test(old)) rmSync(join(dir, old));
  const file = join(dir, 'arkusz.html');
  writeFileSync(file, page(title, tiles, strips));
  const browser = await Browser.open({ width: 1500, height: 900 });
  const names: string[] = [];
  try {
    await browser.goto(file);
    await browser.until('arkusz', () => document.readyState === 'complete');
    const sections = await browser.run(() => [...document.querySelectorAll('section')].map((s) => s.id));
    for (const id of sections) {
      const height = await browser.run((id) => {
        for (const s of document.querySelectorAll('section')) s.style.display = s.id === id ? '' : 'none';
        document.querySelector<HTMLElement>('h1')!.style.display = 'none';
        const images = [...document.querySelectorAll<HTMLImageElement>(`[id="${id}"] img`)];
        for (const i of images) i.loading = 'eager';
        return Promise.all(images.map((i) => i.decode().catch(() => undefined))).then(() =>
          Math.min(8000, Math.ceil(document.body.getBoundingClientRect().height)),
        );
      }, id);
      await browser.send('Emulation.setDeviceMetricsOverride', {
        ...{ width: 1500, height, deviceScaleFactor: 1, mobile: false },
      });
      writeFileSync(join(dir, `arkusz-${id}.png`), await browser.shot());
      names.push(`arkusz-${id}.png`);
    }
  } finally {
    await browser.close();
  }
  return names;
}
