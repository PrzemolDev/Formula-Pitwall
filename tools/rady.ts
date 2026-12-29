/**
 * Czy rada pada na czas: samotny wyścig, w którym gracz słucha inżyniera. Zapisuje chwilę napisu i głosu, kliknięcia,
 * wjazdu do alei i zmiany opon.
 * Uruchomienie: npm run rady -- [tor] [mieszanki] [tempa] [okrążeń] [zwłoka gracza w s] [zajęte]
 * zajęte: radio co chwilę mówi coś innego. GLUCHY=1: gracz ignoruje wezwania do boksu, ale słucha rad o tempie, a potem
 * zjeżdża przy następnej okazji.
 */
import { Race } from '../src/sim/race.ts';
import type { Compound, Tempo } from '../src/sim/params.ts';
import { Player } from './gracz.ts';

const [trackId = 'monza', tyres = 'M', tempos = 'attack', laps = '10', delay = '1.5', busy = ''] =
  process.argv.slice(2);
const n = (v: number | null | undefined): string => (v == null ? '-' : v.toFixed(1).replace('.', ','));
console.log(
  '| tor, opony, tempo | zdanie | głos | zapas do decyzji | kliknięcie | wjazd | zmiana opon | kondycja | meta | pęknięcie |',
);
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const compound of tyres.split(',') as Compound[])
  for (const tempo of tempos.split(',') as Tempo[]) {
    const grid = [{ driverId: 'ja', slot: 0, pace: 1, tempo, tyres: compound, box: 0 }];
    const race = new Race({ trackId, laps: Number(laps), seed: 1, grid });
    const car = race.car('ja');
    const pits = race.pits!;
    const player = new Player(race, 'ja', tempo, Number(delay), (id) => !process.env.GLUCHY || !id.startsWith('zjedz'));
    let missed = false;
    /** Chwile, w których mija ostatnia szansa na decyzję. */
    const gates: number[] = [];
    /** Kondycja w chwili wjazdu do alei albo pęknięcia. */
    const wear: number[] = [];
    while (!race.over) {
      if (busy && race.step % 240 === 0)
        (player as unknown as { radio: { add(id: string, x: object): void } }).radio.add('zolta-1', {
          rank: 3,
          wait: 9,
          valid: () => true,
        });
      player.look();
      const gate = pits.entryOn(car.lap) - pits.lane.decide;
      const before = car.distance;
      const { pit } = car;
      const left = car.tyres.wear;
      race.advance();
      if (car.pit && !pit) wear.push(left);
      if (before < gate && car.distance >= gate) {
        gates.push(race.time);
        missed ||= !car.box && player.heard.some((h) => h.id.startsWith('zjedz'));
      }
      if (process.env.GLUCHY && missed && !car.pits.length) player.box();
    }
    const entry = race.events.filter((e) => e.kind === 'pit-entry').map((e) => e.time);
    const service = race.events.filter((e) => e.kind === 'pit-service').map((e) => e.time);
    const calls = player.heard.filter((h) => /zjedz|dotrwaja|koncowka|opony|pekla/.test(h.id));
    const burst = race.events.find((e) => e.kind === 'burst')?.time;
    calls.forEach((h, k) => {
      const gate = gates.find((t) => t > h.time);
      const box = h.id.startsWith('zjedz') ? player.boxAt.find((t) => t > h.time) : undefined;
      console.log(
        `| ${k ? '' : `${trackId}, ${compound}, ${tempo}`} | ${h.id} | ${n(h.time)} | ${n(gate && gate - h.time)} | ${n(box)} | ` +
          `${n(box && entry.find((t) => t > box))} | ${n(box && service.find((t) => t > box))} | ${k ? '' : wear.map((w) => `${n(w * 100)}%`).join(', ')} | ` +
          `${k ? '' : n(car.finishTime)} | ${k ? '' : n(burst)} |`,
      );
    });
    if (!calls.length)
      console.log(
        `| ${trackId}, ${compound}, ${tempo} | bez rad o oponach | | | | | | | ${n(car.finishTime)} | ${n(burst)} |`,
      );
  }
