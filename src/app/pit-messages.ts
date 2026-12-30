/** Komunikaty o zjeździe do boksu. Krótkie, bo te same treści mówi przez radio inżynier. */
import { compoundName } from '../sim/pit/names.ts';
import type { Compound } from '../sim/pit/state.ts';
import type { RaceEvent } from '../sim/types.ts';
import type { Message } from './messages.ts';

/** Co z oponami po straconym zjeździe: o tempie nadal decyduje gracz. */
const TYRE_RISK: Readonly<Record<number, string>> = {
  1: '. Oszczędzaj opony, żeby dotrwały',
  2: '. Opony mogą nie dotrwać',
};

const seconds = (v: number): string => `${v.toFixed(1).replace('.', ',')} s`;

/** other: skrót auta, którego dotyczy zdarzenie, position: miejsce gracza po tym zdarzeniu. */
export function pitMessage(e: RaceEvent, other: string, position: number): Message | null {
  const say = (text: string, tone: Message['tone'] = 'plain', holds?: number): Message => ({
    text,
    tone,
    time: e.time,
    ...(holds === undefined ? {} : { holds: e.time + holds }),
  });
  switch (e.kind) {
    case 'pit-order':
      return say(`BOX na końcu okrążenia ${e.lead}: ${compoundName(e.reason as Compound)}`, 'good');
    case 'serve-order':
      return say(`${e.reason === 'drive' ? 'Przejazd karny' : 'Stop & Go'} na końcu okrążenia ${e.lead}`, 'good');
    case 'served':
      return say('Kara odbyta', 'good', 2);
    case 'unserved':
      return say(`Kara nieodbyta: +${e.lead} s do wyniku`, 'bad', 2);
    case 'pit-cancel':
      return say('Zjazd odwołany, jedziesz dalej');
    case 'pit-refused':
      return say(`Bez zjazdu: ${e.reason}${TYRE_RISK[e.lead] ?? ''}`, 'bad', 2);
    case 'pit-entry':
      return say(
        e.reason === 'drive' ? 'Przejazd karny' : e.reason === 'stop' ? 'Zjazd na Stop & Go' : 'Zjeżdżasz do boksu',
        'plain',
        2,
      );
    case 'pit-queue':
      return say('Czekasz, aż zwolni się stanowisko', 'bad', 1);
    case 'pit-penalty':
      return say(`Kara ${e.lead} s: mechanicy czekają`, 'bad', 3);
    case 'pit-hold':
      return say(`Czekaj! Nadjeżdża ${other}`, 'bad', 1);
    case 'pit-release':
      return say('Jedź!', 'good', 1);
    case 'pit-exit':
      return say(`Z powrotem na torze: P${position}, strata ${seconds(e.lead)}`, 'plain', 2);
    default:
      // ogranicznik, zatrzymanie i start pracy widać na tablicy postoju
      return null;
  }
}
