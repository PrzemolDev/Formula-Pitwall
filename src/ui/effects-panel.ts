/**
 * Tryb deweloperski: suwaki siły dodatków graficznych. Pokazuje się tylko wtedy, gdy adres gry ma dopisek ?obraz,
 * więc gracz go nie widzi, a w wyścigu nie ma nowych przycisków. Nic nie jest zapamiętywane.
 */
import { DEMO, EFFECT_NAMES, EFFECTS, FX, levels, setLevels, usual, type Effect } from '../render/effects.ts';

declare global {
  interface Window {
    /** Dostęp dla testów obrazu: te same suwaki bez panelu. */
    pitwallObraz?: { levels: typeof levels; setLevels: typeof setLevels };
  }
}

export function effectsPanel(): void {
  window.pitwallObraz = { levels, setLevels };
  const asked = new URLSearchParams(location.search);
  if (!asked.has('obraz')) return;
  const light = asked.get('swiatlo');
  if (light === 'wschod' || light === 'zachod') DEMO.light = light;
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:9999;padding:8px 10px;background:#000c;color:#fff;font:12px/1.5 sans-serif;border-radius:6px';
  const rows = new Map<Effect, HTMLInputElement>();
  for (const e of EFFECT_NAMES) {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;gap:8px;align-items:center;justify-content:space-between';
    const slider = document.createElement('input');
    Object.assign(slider, { type: 'range', min: '0', max: '1', step: '0.05', value: String(FX[e].value) });
    slider.addEventListener('input', () => setLevels({ [e]: Number(slider.value) }));
    row.append(EFFECTS[e], slider);
    rows.set(e, slider);
    box.append(row);
  }
  for (const [text, value] of [
    ['Obraz wyjściowy', () => 0],
    ['Jak u gracza', usual],
  ] as const) {
    const button = document.createElement('button');
    button.textContent = text;
    button.style.cssText = 'margin:6px 6px 0 0;padding:3px 8px;color:#000;background:#fff;border:0;border-radius:4px';
    button.addEventListener('click', () => {
      for (const [e, slider] of rows) {
        slider.value = String(value(e));
        setLevels({ [e]: value(e) });
      }
    });
    box.append(button);
  }
  // co naprawdę działa: profil i automat płynności mogą wyłączyć efekt mimo suwaka
  const state = document.createElement('div');
  state.style.cssText = 'margin-top:6px;white-space:pre-line;opacity:.8';
  setInterval(() => (state.textContent = window.pitwall?.picture ?? ''), 500);
  box.append(state);
  // przesuwanie suwaka nie może przy okazji obracać kamery
  for (const kind of ['pointerdown', 'wheel', 'keydown']) box.addEventListener(kind, (e) => e.stopPropagation());
  document.body.append(box);
}
