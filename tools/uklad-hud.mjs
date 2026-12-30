/**
 * Pomiar układu HUD-u w stronie: czy każdy napis mieści się w swoim kafelku (także przy skośnych brzegach), czy napisy
 * i przyciski nie nachodzą na siebie i czy żaden panel nie wychodzi poza okno. Funkcja działa w przeglądarce, więc nie
 * może używać niczego spoza siebie. Zwraca listę błędów, pustą, gdy wszystko jest w porządku.
 */
export const layoutFaults = () => {
  const faults = [];
  const root = document.querySelector('.vc');
  if (!root) return ['brak HUD-u'];
  const SKEW = Math.tan((8 * Math.PI) / 180);
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden';
  };
  const name = (e) => (e.id ? `#${e.id}` : `.${[...e.classList].join('.') || e.tagName.toLowerCase()}`);

  // napisy z prawdziwymi prostokątami liter, a nie pudełek, które mogą być szersze albo ucięte
  const texts = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const { textContent, parentElement } = walk.currentNode;
    if (!textContent.trim() || !shown(parentElement) || parentElement.closest('svg, style, select, #lights')) continue;
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    for (const r of range.getClientRects())
      texts.push({ x: r.left, r: r.right, y: r.top, b: r.bottom, of: parentElement, text: textContent.trim() });
  }
  const layer = (e) => e.closest('#strategy, #menu, #hist, #case, #mini, #gaps, #news, #right, #mid, #left')?.id;

  // kafelki: litery wewnątrz skośnego kształtu
  for (const tile of root.querySelectorAll('.cb')) {
    if (!shown(tile)) continue;
    const t = tile.getBoundingClientRect();
    const middle = (t.top + t.bottom) / 2;
    for (const w of texts.filter(({ of }) => tile.contains(of))) {
      const half = (w.b - w.y) * 0.3;
      const at = (w.y + w.b) / 2;
      // górny brzeg kafelka jest przesunięty w prawo, dolny w lewo
      const left = t.left + (middle - (at - half)) * SKEW;
      const right = t.right + (middle - (at + half)) * SKEW;
      if (w.x < left + 1 || w.r > right - 1)
        faults.push(`${name(tile)}: „${w.text}” wystaje o ${Math.max(left + 1 - w.x, w.r - right + 1).toFixed(1)} px`);
    }
  }
  // kafelki obok siebie: te same skośne brzegi na tej samej wysokości
  const tiles = [...root.querySelectorAll('.cb')].filter(shown).map((e) => ({ e, r: e.getBoundingClientRect() }));
  tiles.forEach((a, i) =>
    tiles.slice(i + 1).forEach((b) => {
      const [top, low] = [Math.max(a.r.top, b.r.top), Math.min(a.r.bottom, b.r.bottom)];
      if (low - top < 1) return;
      const shift = (o) => ((o.r.top + o.r.bottom) / 2) * SKEW;
      const [p, q] = a.r.left < b.r.left ? [a, b] : [b, a];
      if (p.r.right + shift(p) > q.r.left + shift(q) + 0.5) faults.push(`${name(p.e)} nachodzi na ${name(q.e)}`);
    }),
  );
  // żaden napis nie leży na innym napisie ani na cudzym przycisku w tej samej warstwie
  const cross = (a, b, m) => a.x < b.r - m && b.x < a.r - m && a.y < b.b - m && b.y < a.b - m;
  texts.forEach((a, i) =>
    texts.slice(i + 1).forEach((b) => {
      if (layer(a.of) === layer(b.of) && a.of !== b.of && cross(a, b, 2.5))
        faults.push(`„${a.text}” nachodzi na „${b.text}”`);
    }),
  );
  for (const button of [...root.querySelectorAll('button')].filter(shown)) {
    const r = button.getBoundingClientRect();
    const box = { x: r.left, r: r.right, y: r.top, b: r.bottom };
    // na osi z wieloma okrążeniami opis co piątego okrążenia wchodzi nad puste pola sąsiadów i to jest w porządku
    const axis = button.closest('.axis p');
    for (const w of texts)
      if (
        !button.contains(w.of) &&
        !axis?.contains(w.of) &&
        !w.of.contains(button) &&
        layer(button) === layer(w.of) &&
        cross(w, box, 2.5)
      )
        faults.push(`${name(button)} nachodzi na „${w.text}”`);
  }
  // panele: w oknie i nie jeden na drugim
  const panels = ['tower', 'board', 'mini', 'radio', 'radio-idle', 'gaps', 'dock', 'duel', 'pitnote', 'strategy']
    .map((id) => document.getElementById(id))
    .filter((e) => e && shown(e))
    .map((e) => {
      const r = e.getBoundingClientRect();
      return { e, x: r.left, r: r.right, y: r.top, b: r.bottom };
    });
  panels.forEach((a, i) => {
    if (a.x < -1 || a.y < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1) faults.push(`${name(a.e)} poza oknem`);
    panels.slice(i + 1).forEach((b) => {
      if (!a.e.contains(b.e) && !b.e.contains(a.e) && cross(a, b, 2))
        faults.push(`${name(a.e)} nachodzi na ${name(b.e)}`);
    });
  });
  // ucięte napisy
  for (const { of, text } of texts)
    if (of.scrollWidth > of.clientWidth + 1 && getComputedStyle(of).overflow !== 'visible')
      faults.push(`„${text}” jest ucięte`);
  return [...new Set(faults)];
};
