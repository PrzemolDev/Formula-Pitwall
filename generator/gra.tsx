/**
 * Próba toru: prawdziwa gra, do której przed startem dochodzi paczka z generatora. Ustawienia są w adresie:
 * ?paczka=<adres pliku>&auta=10&okrazenia=3&pora=night&pogoda=rain&kamera=board&jedz=1
 */
import type { TrackPack } from '../src/own-track/pack.ts';
import { uruchom } from './uruchom.tsx';

const q = new URLSearchParams(location.search);
const root = document.getElementById('root')!;

async function begin(): Promise<void> {
  const answer = await fetch(q.get('paczka') ?? '');
  if (!answer.ok) throw new Error('Nie ma jeszcze zbudowanej paczki tego toru.');
  uruchom(root, (await answer.json()) as TrackPack, {
    auta: q.get('auta') === '5' ? 5 : 10,
    okrazenia: Number(q.get('okrazenia') ?? 3),
    noc: q.get('pora') === 'night',
    deszcz: q.get('pogoda') === 'rain',
    kamera: q.get('kamera'),
    jedz: q.get('jedz') !== '0',
  });
}
begin().catch((e: unknown) => {
  root.textContent = e instanceof Error ? e.message : String(e);
});
