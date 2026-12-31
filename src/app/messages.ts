/** Krótkie komunikaty o walce gracza. Powstają z rejestru zdarzeń wyścigu, niczego same nie rozstrzygają. */
import type { PassKind } from '../rules/stewards.ts';
import type { EventKind, RaceEvent } from '../sim/types.ts';
import type { Grade } from '../sim/damage.ts';
import { PART_NAME, sideName } from './damage-view.ts';
import { pitMessage } from './pit-messages.ts';

export interface Message {
  readonly text: string;
  readonly tone: 'good' | 'bad' | 'plain';
  /** Czas wyścigu, w którym komunikat powstał. */
  readonly time: number;
  /** Do tego czasu wyścigu zwykła decyzja kierowcy nie zastąpi komunikatu. */
  readonly holds?: number;
  /** Wypadek: do tego czasu może go zastąpić tylko następny wypadek. */
  readonly urgent?: true;
}

/** Zdarzenia, które nie są warte zasłonięcia wiadomości o zderzeniu. */
const QUIET: ReadonlySet<EventKind> = new Set([
  'yield',
  'plan',
  'probe',
  'switch',
  'waiting',
  'chance',
  'feint',
  'spray',
]);
/** Słabość rywala, którą zauważył kierowca. */
const CHANCE: Readonly<Record<string, string>> = {
  blokada: 'zablokował koło, jest okazja',
  uślizg: 'ma uślizg, jest okazja',
  szeroko: 'wyjechał szeroko, jest okazja',
  wolno: 'słabo wyszedł z zakrętu, jest okazja',
  uszkodzenie: 'jedzie uszkodzonym autem, jest okazja',
};
export const nextMessage = (shown: Message | null, e: RaceEvent, fresh: Message | null): Message | null =>
  !fresh || (shown?.holds !== undefined && e.time < shown.holds && (shown.urgent ? !fresh.urgent : QUIET.has(e.kind)))
    ? shown
    : fresh;

const SIDE = (inside: boolean): string => (inside ? 'po wewnętrznej' : 'po zewnętrznej');
/** Siła kontaktu: 1 otarcie, 2 uderzenie, 3 mocne uderzenie. */
export const HIT = ['', 'otarcie', 'uderzenie', 'mocne uderzenie'] as const;

/** Wiadomość o wypadku, której przez kilka sekund nic nie zasłoni. */
const loud = (text: string, time: number): Message => ({ text, tone: 'bad', time, holds: time + 4, urgent: true });
/** Powód odpadnięcia, gdy auta nie da się już prowadzić. */
const WRECKED = 'uszkodzone zawieszenie';
/** Powód wypadku ze scenariusza. */
const LOST = 'utrata panowania';
/** Wypadek innego auta. */
const accident = ({ kind, corner, time, reason }: RaceEvent): ((who: string) => Message) | null =>
  kind === 'retired'
    ? (who) =>
        loud(
          reason === WRECKED ? `${who} kończy z połamanym autem: ${corner}` : `Wypadek! ${who} rozbija auto: ${corner}`,
          time,
        )
    : kind === 'burst'
      ? (who) => loud(`${who}: pękła opona, ${corner}`, time)
      : kind === 'spin' && reason === LOST
        ? (who) => loud(`${who} traci panowanie nad bolidem: ${corner}`, time)
        : null;

/** Krótki powód pomyłki, jeśli jest znany: „: mokry tor”. */
const cause = ({ reason }: RaceEvent): string => {
  const at = reason.indexOf(': ');
  return at < 0 ? '' : reason.slice(at);
};

/** Co się zepsuło i po której stronie. Skutek w sekundach i radę pokazuje tablica auta. */
function damageMessage({ reason, time }: RaceEvent): Message | null {
  const [part, side, grade] = reason.split('|') as [keyof typeof PART_NAME, string, Grade];
  const text = [PART_NAME[part], sideName(+side)].filter(Boolean).join(', ');
  // lekkie ślady widać na aucie i tablicy, nie muszą zasłaniać wiadomości o walce
  if (grade === 'light') return { text: `${text}: lekko uszkodzone`, tone: 'plain', time };
  return {
    text: `${text}: ${grade === 'serious' ? 'poważne uszkodzenie' : 'uszkodzone'}`,
    tone: 'bad',
    time,
    holds: time + 3,
  };
}

/** Decyzje dyrekcji dotyczą wszystkich, także tych, którzy w wypadku nie brali udziału. */
function announced({ kind, corner, time }: RaceEvent, who: string): Message | null {
  const say = (text: string, tone: Message['tone'], holds = 3): Message => ({ text, tone, time, holds: time + holds });
  switch (kind) {
    case 'hazard':
      return say(`${who} stoi przy torze (${corner}): żółta flaga`, 'plain');
    case 'vsc':
      return say(corner ? `VSC! ${who} rozbija auto: ${corner}` : 'VSC do mety: za mało okrążeń na Safety Car', 'bad');
    case 'sc':
      return say(`Safety Car! ${who} rozbija auto: ${corner}`, 'bad');
    case 'sc-stays':
      return say(`Kolejny wypadek (${who}): Safety Car zostaje`, 'bad');
    case 'cleared':
      return say(`Tor wolny: służby zabrały auto ${who}`, 'plain', 1);
    default:
      // zapowiedź końca i zieloną flagę pokazuje pasek neutralizacji
      return null;
  }
}
export const FOR_ALL: ReadonlySet<EventKind> = new Set([
  ...(['hazard', 'cleared', 'vsc', 'vsc-ending', 'vsc-end'] as const),
  ...(['sc', 'sc-led', 'sc-stays', 'sc-in', 'sc-end'] as const),
]);

/** 83,456 s to „1:23,456”. Bez końcówki, bo stoi w zdaniu. */
const clock = (ms: number): string => {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  const rest = (s - m * 60).toFixed(3).replace('.', ',');
  return m ? `${m}:${rest.padStart(6, '0')}` : rest;
};
/** Trening i kwalifikacje: wyjazdy, próby i awans gracza. */
function sessionMessage({ kind, lead, reason, time }: RaceEvent, other: string): Message | null {
  const say = (text: string, tone: Message['tone'], holds = 2): Message => ({ text, tone, time, holds: time + holds });
  const [what = '', detail = '', extra = ''] = reason.split('|');
  switch (kind) {
    case 'run-call':
      return say('Inżynier wysyła Cię na tor: to ostatnia chwila na próbę', 'plain', 4);
    case 'run-late':
      return say('Czas minął przed linią: tej próby już nie zaczynasz', 'bad', 4);
    case 'run-refused':
      return say(`Nie da się: ${reason}`, 'plain');
    case 'lap-start':
      return say('Okrążenie pomiarowe!', 'good');
    case 'lap-done':
      return say(
        `${clock(lead)}, P${detail}${what === 'best' ? '' : '. Wcześniejszy czas był lepszy'}`,
        what === 'best' ? 'good' : 'plain',
        4,
      );
    case 'lap-spoiled':
      return say(`Okrążenie skasowane: ${reason}`, 'bad', 4);
    case 'lap-void':
      return say(`${clock(lead)} się nie liczy: ${detail}${extra ? `. Zostajesz na P${extra}` : ''}`, 'bad', 4);
    case 'knocked-out':
      return say(`Odpadasz z P${lead}. To Twoje miejsce w kwalifikacjach`, 'bad', 6);
    case 'impeding':
      return say(`Blokowanie ${other} na szybkim okrążeniu: ${lead} pola w tył na starcie`, 'bad', 5);
    default:
      return null;
  }
}

/** code: trzyliterowy skrót kierowcy, position: miejsce gracza po tym zdarzeniu. */
export function messageFor(
  e: RaceEvent,
  playerId: string,
  code: (driverId: string) => string,
  position: number,
): Message | null {
  const mine = e.driverId === playerId;
  // o wypadku dowiadują się wszyscy, nie tylko jego uczestnicy
  if (!mine && accident(e)) return accident(e)!(code(e.driverId));
  if (FOR_ALL.has(e.kind)) return announced(e, code(e.driverId));
  if (!mine && e.rivalId !== playerId) return null;
  const other = code(mine ? (e.rivalId ?? '') : e.driverId);
  const say = (text: string, tone: Message['tone'] = 'plain'): Message => ({ text, tone, time: e.time });
  switch (e.kind) {
    case 'attack': {
      const [, blocker] = e.reason.split('|');
      if (mine && e.reason === 'obok dwóch aut') return say('Dwa auta walczą, omijasz oba wolną stroną', 'good');
      if (mine && blocker) return say(`${other} utknął za ${code(blocker)}, atak ${SIDE(e.inside)}`);
      return mine ? say(`Atak na ${other} ${SIDE(e.inside)}`) : say(`${other} atakuje ${SIDE(e.inside)}`, 'bad');
    }
    case 'switch':
      return mine
        ? say(`${other} zamknął ${e.inside ? 'zewnętrzną' : 'wewnętrzną'}, próbujemy ${SIDE(e.inside)}`)
        : say(`${other} próbuje teraz ${SIDE(e.inside)}`, 'bad');
    case 'plan':
      if (!mine) return null;
      return say(
        e.reason === 'atak w następnym zakręcie'
          ? `Szykujemy atak na ${other} w następnym zakręcie`
          : 'Czekam na lepsze wyjście z zakrętu',
      );
    case 'feint':
      // rywal widzi sam ruch auta, a zamiar zna tylko ten, kto go wykonuje
      return mine
        ? say(
            e.inside
              ? `Zwód: pokazujesz się ${other} po wewnętrznej`
              : `${other} zjechał bronić, zostaje szerokie wejście`,
          )
        : null;
    case 'spray':
      return mine ? say(`Dużo wody za ${other}, wychodzisz z jego śladu`) : null;
    case 'drs-wet':
      return say('DRS wyłączony: mokry tor', 'bad');
    case 'drs-dry':
      return say('DRS znowu działa: linia wyschła', 'good');
    case 'chance':
      return mine ? say(`${other}: ${CHANCE[e.reason] ?? 'jest okazja'}`, 'good') : null;
    case 'probe':
      return mine ? say(`Szukasz miejsca przy ${other}`) : null;
    case 'dive':
      return mine
        ? say(`Wchodzisz po wewnętrznej przed ${other}`, 'good')
        : say(`${other} wchodzi przed Ciebie po wewnętrznej`, 'bad');
    case 'cutback':
      return mine ? say(`Kontra: ciasne wyjście za ${other}`, 'good') : say(`${other} kontruje na wyjściu`, 'bad');
    case 'beside':
      return mine
        ? say(`Obok ${other}: masz prawo do miejsca`, 'good')
        : say(`${other} ma prawo do miejsca obok Ciebie`, 'bad');
    case 'yield':
      if (!mine) return say(`${other} odpuszcza`, 'good');
      return say(e.reason === 'rywal obronił wewnętrzną' ? `${other} broni wewnętrznej` : `Odpuszczasz: ${e.reason}`);
    case 'pass':
      return mine ? say(`Udany atak: P${position}`, 'good') : say(`${other} Cię wyprzedza: P${position}`, 'bad');
    case 'defend':
      if (e.reason === 'środkiem')
        return mine ? say('Bronisz środkiem toru', 'good') : say(`${other} broni środkiem toru`, 'bad');
      if (e.reason === 'szeroko') return mine ? say('Wracasz na swoją linię i szykujesz kontrę', 'good') : null;
      return mine ? say('Bronisz wewnętrznej', 'good') : say(`${other} broni wewnętrznej`, 'bad');
    case 'hold':
      if (e.reason === 'środkiem')
        return mine ? say('Trzymasz środek toru', 'good') : say(`${other} trzyma środek toru`, 'bad');
      if (e.reason === 'szeroko') return mine ? say('Zostajesz na swojej linii i szykujesz kontrę', 'good') : null;
      return mine ? say('Trzymasz wewnętrzną', 'good') : say(`${other} trzyma wewnętrzną`, 'bad');
    case 'waiting':
      return mine ? say(`Obrona czeka, ${e.reason}`) : null;
    case 'refused':
      return mine ? say(e.rule === 'WALKA-07' ? 'Za późno na obronę' : `Bez obrony: ${e.reason}`) : null;
    case 'contact':
      return { ...say(`Kontakt z ${other}: ${HIT[e.lead] ?? HIT[1]}`, 'bad'), holds: e.time + 1.5 };
    case 'wide':
      return mine
        ? say(e.reason === 'kontakt' ? 'Uderzenie wypycha Cię z linii' : `Za późne hamowanie${cause(e)}`, 'bad')
        : null;
    case 'spin':
      return mine ? say(`Obrót${cause(e) ? `${cause(e)}.` : '!'} Kierowca wraca, gdy tor jest wolny`, 'bad') : null;
    case 'wall':
      return mine ? say(e.lead > 1 ? 'Uderzenie w barierę' : 'Otarcie o barierę', 'bad') : null;
    case 'limits':
      return mine ? say(`Poza limitami toru, wyjazd nr ${e.lead}`, 'bad') : null;
    case 'giveback':
      return mine ? null : say(`${other} musi oddać Ci pozycję`, 'good');
    case 'gaveback':
      return mine ? say(`Pozycja oddana: P${position}`) : say(`${other} oddaje Ci pozycję: P${position}`, 'good');
    case 'drs':
      return mine ? say('DRS otwarty', 'good') : null;
    case 'drs-refused':
      return mine ? say(`Bez DRS: ${e.reason}`) : null;
    case 'boost':
      return mine ? say('Boost!', 'good') : null;
    case 'boost-refused':
      return mine ? say(`Bez Boosta: ${e.reason}`) : null;
    case 'boost-cut':
      return mine ? say(`Boost przerwany: ${e.reason}`) : null;
    case 'tyres-gone':
      return mine ? say('Opony skończone: auto jest bardzo wolne', 'bad') : null;
    case 'burst':
      return loud(e.lead ? 'Pękła opona! Auto wpada w poślizg' : 'Pękła opona. Powoli do boksu', e.time);
    case 'retired':
      return loud(
        e.reason === WRECKED
          ? 'Zawieszenie połamane: auto nie dojedzie do mety'
          : 'Auto rozbite o barierę: koniec wyścigu',
        e.time,
      );
    case 'damage':
      return mine ? damageMessage(e) : null;
    case 'repaired':
      return mine ? say('Nowe przednie skrzydło założone', 'good') : null;
    case 'pit-order':
    case 'pit-cancel':
    case 'pit-refused':
    case 'pit-entry':
    case 'pit-limit':
    case 'pit-queue':
    case 'pit-stop':
    case 'pit-penalty':
    case 'pit-service':
    case 'pit-hold':
    case 'pit-release':
    case 'pit-free':
    case 'pit-exit':
    case 'serve-order':
    case 'served':
    case 'unserved':
      return mine ? pitMessage(e, other, position) : null;
    case 'impeding':
      return mine
        ? sessionMessage(e, other)
        : say(`${other} blokuje Twoje szybkie okrążenie i dostaje karę ${e.lead} pól na starcie`, 'plain');
    case 'run-call':
    case 'run-late':
    case 'run-refused':
    case 'lap-start':
    case 'lap-done':
    case 'lap-spoiled':
    case 'lap-void':
    case 'knocked-out':
      return mine ? sessionMessage(e, other) : null;
    // wyjazd widać, a początek i koniec części pokazuje tablica sesji
    case 'run-go':
    case 'part-start':
    case 'part-flag':
    case 'part-end':
      return null;
    // zwykłe blokady widać na torze, a o powtarzanych mówi inżynier; tu zostaje tylko pomyłka, która ma swój powód
    case 'lockup':
      return mine && e.reason ? say(`Zablokowane koło: ${e.reason}`, 'bad') : null;
    // o zapasie opon mówi inżynier, a stan widać na tablicy auta
    case 'tyres-low':
    // decyzje dyrekcji są wyżej, decyzje sędziów mają kartę, a flagi własny pasek
    case 'hazard':
    case 'cleared':
    case 'vsc':
    case 'vsc-ending':
    case 'vsc-end':
    case 'sc':
    case 'sc-led':
    case 'sc-stays':
    case 'sc-in':
    case 'sc-end':
    case 'dropped':
    case 'noted':
    case 'ruling':
    case 'yellow':
    case 'green':
      return null;
  }
}

/** Karta sędziów: sprawa, która dotyczy gracza. */
export interface StewardCard {
  readonly kind: 'noted' | 'racing' | 'warning' | 'penalty' | PassKind;
  readonly title: string;
  readonly reason: string;
  readonly rule: string | null;
  readonly tone: Message['tone'];
  readonly time: number;
}

export function cardFor(e: RaceEvent, playerId: string, code: (driverId: string) => string): StewardCard | null {
  if (e.kind !== 'noted' && e.kind !== 'ruling') return null;
  const mine = e.driverId === playerId;
  if (!mine && e.rivalId !== playerId) return null;
  const other = code(mine ? (e.rivalId ?? '') : e.driverId);
  const { time, rule } = e;
  if (e.kind === 'noted')
    return {
      kind: 'noted',
      title: `Sędziowie sprawdzają kontakt z ${other}`,
      reason: e.corner,
      rule: null,
      tone: 'plain',
      time,
    };
  const [outcome, reason = ''] = e.reason.split('|') as [StewardCard['kind'], string];
  const card = (title: string, tone: Message['tone']): StewardCard => ({
    kind: outcome,
    title,
    reason: `${reason}, ${e.corner}`,
    rule,
    tone,
    time,
  });
  if (outcome === 'penalty')
    return mine ? card(`Kara dla Ciebie: +${e.lead} s`, 'bad') : card(`Kara dla ${other}: +${e.lead} s`, 'good');
  if (outcome === 'drive' || outcome === 'stop') {
    const what = outcome === 'drive' ? 'przejazd przez boksy' : 'Stop & Go 10 s';
    return card(`Kara dla ${mine ? 'Ciebie' : other}: ${what}`, mine ? 'bad' : 'good');
  }
  if (outcome === 'warning') return card(mine ? 'Ostrzeżenie dla Ciebie' : `Ostrzeżenie dla ${other}`, 'plain');
  return card('Incydent wyścigowy, bez kary', 'plain');
}
