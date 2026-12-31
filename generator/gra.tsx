/**
 * Próba toru: prawdziwa gra, do której przed startem dochodzi paczka z generatora. Ustawienia są w adresie:
 * ?paczka=<adres pliku>&auta=10&okrazenia=3&pora=night&pogoda=rain&kamera=board&jedz=1
 */
import '@fontsource-variable/archivo/wdth.css';
import { createRoot } from 'react-dom/client';
import { Game } from '../src/app/game.ts';
import { registerTrack, type TrackPack } from '../src/own-track/pack.ts';
import { ANGLES, type Angle } from '../src/render/broadcast/angles.ts';
import type { RaceSetup } from '../src/sim/setup.ts';
import { App } from '../src/ui/App.tsx';
import '../src/ui/style.css';
import '../src/ui/menu/menu.css';

const q = new URLSearchParams(location.search);
const root = document.getElementById('root')!;

async function begin(): Promise<void> {
  const answer = await fetch(q.get('paczka') ?? '');
  if (!answer.ok) throw new Error('Nie ma jeszcze zbudowanej paczki tego toru.');
  const pack = (await answer.json()) as TrackPack;
  registerTrack(pack);
  document.title = pack.nazwa;
  const game = new Game();
  window.pitwall = game;
  createRoot(root).render(<App game={game} />);
  const setup: Partial<RaceSetup> = {
    track: pack.id as RaceSetup['track'],
    cars: q.get('auta') === '5' ? 5 : 10,
    laps: Number(q.get('okrazenia') ?? 3),
    timeOfDay: q.get('pora') === 'night' ? 'night' : 'day',
    weather: q.get('pogoda') === 'rain' ? 'rain' : 'dry',
  };
  // widok gry powstaje dopiero, gdy strona pokaże płótno
  await new Promise((r) => setTimeout(r, 200));
  game.prepare(setup);
  if (q.get('jedz') === '0') return;
  game.start(setup);
  const angle = ANGLES.find((a) => a === q.get('kamera')) as Angle | undefined;
  if (angle) game.setAngle(angle);
}
begin().catch((e: unknown) => {
  root.textContent = e instanceof Error ? e.message : String(e);
});
