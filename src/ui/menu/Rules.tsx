/** Zasady wyścigu w wyglądzie prototypu. Te same wybory ma gracz solo i gospodarz pokoju. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HELP } from '../../sim/params.ts';
import { PIT_DATA } from '../../sim/pit/data.ts';
import {
  CAR_CHOICES,
  CHARACTER_CHOICES,
  CONTACT_CHOICES,
  CREW_CHOICES,
  DRS_CHOICES,
  HELP_CHOICES,
  LAP_CHOICES,
  LAYOUT_CHOICES,
  CAR_PACE_CHOICES,
  SCENARIO_CHOICES,
  STOP_CHOICES,
  TIME_CHOICES,
  WEATHER_CHOICES,
  type CarCount,
  type RaceSetup,
} from '../../sim/setup.ts';
import { trackInfo } from '../../sim/track.ts';
import { SKY_CHOICES, type SkyPlan } from '../../sim/weather.ts';
import { Ic } from './parts.tsx';
import { formatName } from './Weekend.tsx';
import { lapsWord, minutes } from './words.ts';

type Names<K extends keyof RaceSetup> = Readonly<Record<RaceSetup[K] & string, readonly [name: string, note: string]>>;
const LAYOUTS: Names<'layout'> = {
  close: ['Ciasny start', 'pola co 8 m, walka od pierwszego zakrętu'],
  spread: ['Luźny start', 'pola co kilkadziesiąt metrów, najpierw porównanie tempa'],
};
const CARS: Readonly<Record<CarCount, readonly [name: string, note: string]>> = {
  5: ['5 bolidów', 'spokojniejszy wyścig, łatwiej śledzić wszystkich'],
  10: ['10 bolidów', 'pełna stawka, więcej walki i ruchu w boksach'],
};
const TIMES: Names<'timeOfDay'> = { day: ['Dzień', 'pełne słońce'], night: ['Noc', 'przy reflektorach'] };
const WEATHERS: Names<'weather'> = {
  dry: ['Sucho', 'opony S, M i H'],
  rain: ['Ulewa', 'opony W, bez DRS'],
  dynamic: ['Dynamiczna', 'może się zmienić'],
};
/** Przebieg zmiennej pogody. Pierwsze dwa losuje wyścig, a reszta to powtarzalne próby. */
const SKIES: Readonly<Record<SkyPlan, readonly [string, string]>> = {
  natural: ['Naturalna', 'Bywa sucho do końca, bywa mżawka albo ulewa.'],
  lively: ['Kapryśna', 'Prawie zawsze coś się zmieni, czasem kilka razy.'],
  cycle: ['Próba: sucho, ulewa, sucho', 'Zawsze ten sam przebieg: mżawka, ulewa i schnący tor.'],
  drying: ['Próba: start w ulewie', 'Tor schnie od pierwszych okrążeń.'],
  shower: ['Próba: krótki deszcz', 'Przelotna mżawka: czy w ogóle warto zjechać?'],
  finale: ['Próba: deszcz na koniec', 'Ulewa nadchodzi na ostatnim okrążeniu.'],
  clear: ['Próba: tylko chmury', 'Nie spadnie ani kropla, ale opon deszczowych można użyć.'],
};
const SCENARIOS: Names<'scenario'> = {
  none: ['Zwykły wyścig', 'zdarzy się to, co wyniknie z walki'],
  crash: ['Wypadek w połowie', 'bolid komputera rozbija się i wyjeżdża Safety Car'],
};
const DRS: Readonly<Record<RaceSetup['drs'], string>> = {
  on: 'Strefy jak na torze',
  long: 'Dłuższe strefy, próba',
  off: 'Wyścig bez DRS',
};
const CONTACTS: Readonly<Record<RaceSetup['contacts'], string>> = {
  full: 'Pełne, z karami',
  light: 'Tylko lekkie odbicie',
};
const STOPS: Readonly<Record<RaceSetup['stops'], string>> = {
  auto: 'Tyle, ile trzeba',
  one: 'Zawsze jeden',
  none: 'Rywale nie zjeżdżają',
};
const CREWS: Readonly<Record<RaceSetup['crew'], string>> = {
  sure: 'Bezbłędni',
  real: 'Rzadki kłopot z kołem',
};
const CHARACTERS: Readonly<Record<RaceSetup['characters'], string>> = {
  equal: 'Równe szanse',
  varied: 'Różne charaktery',
};
/** Osiągi bolidów i wyrównywanie: nazwa i jedno zdanie, które mówi dokładnie, co się dzieje. */
export const CAR_PACES: Names<'carPace'> = {
  equal: ['Równe', 'Wszystkie bolidy są tak samo szybkie. Decyduje jazda, opony i strategia.'],
  near: [
    'Zbliżone',
    'Bolidy różnią się o połowę mniej niż przy ustawieniu Zróżnicowane, najwyżej o około 0,3% prędkości.',
  ],
  varied: ['Zróżnicowane', 'Bolidy mają pełne różnice osiągów, najwyżej około 0,5% prędkości.'],
};
export const HELPS: Names<'help'> = {
  off: ['Wyłączone', 'Nikt nie dostaje pomocy za miejsce ani stratę.'],
  light: [
    'Lekkie',
    `Tylko do pomiarów: na prostej cień za najbliższym rywalem sięga ${HELP.light.reach} m, ale daleko jest słaby.`,
  ],
  friendly: [
    'Towarzyskie',
    `Na prostej, do ${HELP.friendly.reach} m za najbliższym rywalem, działa co najmniej połowa pełnego cienia, czyli około 7 km/h na końcu długiej prostej. Dalej pomocy nie ma. Tak samo dla ludzi i komputera. Z bliska nie zmienia się nic, a lider nie zwalnia. Nie działa w zakrętach, pod flagami, z karą ani po innej liczbie postojów niż rywal.`,
  ],
};
const first = <T extends string>(all: Readonly<Record<T, readonly [string, string]>>): Record<T, string> =>
  Object.fromEntries(Object.entries<readonly [string, string]>(all).map(([id, [name]]) => [id, name])) as Record<
    T,
    string
  >;

export interface RulesProps {
  readonly setup: RaceSetup;
  /** move: gracze z bolidów, których nie ma w mniejszej stawce, dostaną inne. */
  readonly change: (part: Partial<RaceSetup>, move?: boolean) => void;
  /** Zasady w pokoju zmienia tylko gospodarz, i tylko przed wyścigiem. */
  readonly disabled?: boolean;
}

/** Rząd dużych przycisków, z których wciśnięty jest jeden. data: nazwa atrybutu dla testów. */
function Choice<T extends string | number>(p: {
  legend: string;
  list: readonly T[];
  value: T;
  names: (id: T) => readonly [name: ReactNode, note: ReactNode, icon?: ReactNode];
  pick: (id: T) => void;
  data: string;
  disabled: boolean | undefined;
}) {
  return (
    <fieldset className={`pick n${p.list.length}`} disabled={p.disabled}>
      <legend>{p.legend}</legend>
      {p.list.map((id) => {
        const [name, note, icon] = p.names(id);
        return (
          <button
            key={id}
            type="button"
            className={p.value === id ? 'on' : ''}
            aria-pressed={p.value === id}
            {...{ [`data-${p.data}`]: id }}
            onClick={() => p.pick(id)}
          >
            <b>
              {icon}
              {name}
            </b>
            <span>{note}</span>
          </button>
        );
      })}
    </fieldset>
  );
}

/** Cztery gotowe dystanse, a pod nimi dowolna liczba okrążeń do długości prawdziwego Grand Prix na tym torze. */
export const LapsPick = ({ setup, change, disabled }: RulesProps) => {
  const { laps: full } = trackInfo(setup.track);
  return (
    <div className="dystans">
      <Choice
        legend="Dystans"
        data="laps"
        list={[...LAP_CHOICES, full]}
        value={setup.laps}
        names={(n) => [lapsWord(n), `${n === full ? 'pełne GP, ' : ''}ok. ${minutes({ ...setup, laps: n })}`]}
        pick={(laps) => change({ laps })}
        disabled={disabled}
      />
      <LapsField value={setup.laps} max={full} set={(laps) => change({ laps })} disabled={disabled} />
    </div>
  );
};
/** Suwak i pole z liczbą. Zmiana obowiązuje po chwili spokoju, bo w pokoju każda cofa gotowość graczy. */
export function LapsField(p: { value: number; max: number; set: (n: number) => void; disabled?: boolean | undefined }) {
  const [text, setText] = useState(String(p.value));
  const timer = useRef(0);
  const { set } = p;
  useEffect(() => setText(String(p.value)), [p.value, p.max]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const put = (n: number): void => {
    clearTimeout(timer.current);
    const laps = Math.min(p.max, Math.max(1, Math.round(n) || 1));
    setText(String(laps));
    if (laps !== p.value) set(laps);
  };
  const type = (next: string): void => {
    setText(next);
    clearTimeout(timer.current);
    if (next) timer.current = window.setTimeout(() => put(Number(next)), 350);
  };
  return (
    <div className="own">
      <label htmlFor="laps-own">Inna liczba okrążeń</label>
      <input
        id="laps-own"
        type="range"
        min={1}
        max={p.max}
        value={Number(text) || 1}
        disabled={p.disabled}
        onChange={(e) => type(e.target.value)}
      />
      <input
        id="laps-number"
        aria-label={`Liczba okrążeń, od 1 do ${p.max}`}
        inputMode="numeric"
        maxLength={2}
        autoComplete="off"
        value={text}
        disabled={p.disabled}
        onChange={(e) => type(e.target.value.replace(/\D/g, ''))}
        onBlur={() => put(Number(text))}
      />
    </div>
  );
}
/**
 * Liczba bolidów. sitting: gracze, których bolidów nie ma w mniejszej stawce. Wtedy pierwsze kliknięcie tylko ostrzega,
 * a dopiero osobny przycisk zmienia stawkę.
 */
export function CarsPick({ setup, change, disabled, sitting = [] }: RulesProps & { sitting?: readonly string[] }) {
  const [asked, setAsked] = useState(false);
  const warn = asked && sitting.length > 0 && setup.cars !== 5 && !disabled;
  return (
    <div className="stawka">
      <Choice
        legend="Bolidy w stawce"
        data="cars"
        list={CAR_CHOICES}
        value={setup.cars}
        names={(n) => CARS[n]}
        pick={(cars) => {
          const ask = cars < setup.cars && sitting.length > 0;
          setAsked(ask);
          if (!ask) change({ cars });
        }}
        disabled={disabled}
      />
      {warn && (
        <p className="alert" role="alert">
          <b>Ktoś straci swój bolid</b>
          {sitting.join(', ')}: ten bolid nie jedzie w mniejszej stawce. Gra przesadzi na wolny.{' '}
          <button
            type="button"
            className="lnk"
            data-cars-move
            onClick={() => {
              setAsked(false);
              change({ cars: 5 }, true);
            }}
          >
            Zmień i przesadź
          </button>
        </p>
      )}
    </div>
  );
}
export const LayoutPick = ({ setup, change, disabled }: RulesProps) => (
  <Choice
    legend="Ustawienie na starcie"
    data="layout"
    list={LAYOUT_CHOICES}
    value={setup.layout}
    names={(id) => LAYOUTS[id]}
    pick={(layout) => change({ layout })}
    disabled={disabled}
  />
);
/** Pora dnia i pogoda: dwa wybory niezależne od toru i od siebie. */
export const MoodPick = ({ setup, change, disabled }: RulesProps) => (
  <div className="half">
    <Choice
      legend="Pora dnia"
      data="timeofday"
      list={TIME_CHOICES}
      value={setup.timeOfDay}
      names={(id) => [...TIMES[id], <Ic name={id === 'day' ? 'sun' : 'night'} />]}
      pick={(timeOfDay) => change({ timeOfDay })}
      disabled={disabled}
    />
    <Choice
      legend="Pogoda"
      data="weather"
      list={WEATHER_CHOICES}
      value={setup.weather}
      names={(id) => [...WEATHERS[id], <Ic name={id === 'dry' ? 'dry' : id === 'rain' ? 'rain' : 'shift'} />]}
      pick={(weather) => change({ weather })}
      disabled={disabled}
    />
  </div>
);
/** noRivals: wszystkimi bolidami jadą ludzie, więc nie ma się kto rozbić. */
export const ScenarioPick = ({ setup, change, disabled, noRivals }: RulesProps & { noRivals?: boolean }) => (
  <Choice
    legend="Scenariusz"
    data="scenario"
    list={SCENARIO_CHOICES}
    value={setup.scenario}
    names={(id) => [
      SCENARIOS[id][0],
      id === 'crash' && noRivals ? 'potrzebny co najmniej jeden bolid komputera' : SCENARIOS[id][1],
    ]}
    pick={(scenario) => change({ scenario })}
    disabled={disabled}
  />
);

function Select<T extends string>(p: {
  id: string;
  name: string;
  list: readonly T[];
  value: T;
  names: Readonly<Record<T, string>>;
  set: (v: T) => void;
  disabled: boolean | undefined;
  /** Jedno zdanie o wybranej wartości. */
  note?: string;
}) {
  return (
    <label htmlFor={p.id}>
      {p.name}
      <select id={p.id} value={p.value} disabled={p.disabled} onChange={(e) => p.set(e.target.value as T)}>
        {p.list.map((id) => (
          <option key={id} value={id}>
            {p.names[id]}
          </option>
        ))}
      </select>
      {p.note && <small>{p.note}</small>}
    </label>
  );
}
/** Rzadziej zmieniane zasady. */
export function MoreRules({ setup, change, disabled }: RulesProps) {
  const off = disabled;
  return (
    <div className="adv">
      {setup.weather === 'dynamic' && (
        <Select
          {...{ id: 'pick-sky', name: 'Zmienność pogody', list: SKY_CHOICES, names: first(SKIES), disabled: off }}
          value={setup.sky}
          set={(sky) => change({ sky })}
          note={SKIES[setup.sky][1]}
        />
      )}
      {setup.weather === 'rain' ? (
        <label htmlFor="pick-drs">
          DRS
          <select id="pick-drs" disabled value="rain">
            <option value="rain">Wyłączony na czas ulewy</option>
          </select>
        </label>
      ) : (
        <Select
          {...{ id: 'pick-drs', name: 'DRS', list: DRS_CHOICES, names: DRS, disabled: off }}
          value={setup.drs}
          set={(drs) => change({ drs })}
        />
      )}
      <Select
        {...{ id: 'pick-contacts', name: 'Skutki zderzeń', list: CONTACT_CHOICES, names: CONTACTS, disabled: off }}
        value={setup.contacts}
        set={(contacts) => change({ contacts })}
      />
      <Select
        {...{ id: 'pick-characters', name: 'Kierowcy', list: CHARACTER_CHOICES, names: CHARACTERS, disabled: off }}
        value={setup.characters}
        set={(characters) => change({ characters })}
      />
      <Select
        {...{ id: 'pick-pace', name: 'Osiągi bolidów', list: CAR_PACE_CHOICES, disabled: off }}
        names={first(CAR_PACES)}
        value={setup.carPace}
        set={(carPace) => change({ carPace })}
        note={CAR_PACES[setup.carPace][1]}
      />
      <Select
        {...{ id: 'pick-help', name: 'Wyrównywanie rywalizacji', list: HELP_CHOICES, disabled: off }}
        names={first(HELPS)}
        value={setup.help}
        set={(help) => change({ help })}
        note={HELPS[setup.help][1]}
      />
      {PIT_DATA[setup.track] && (
        <>
          <Select
            {...{ id: 'pick-stops', name: 'Postoje rywali', list: STOP_CHOICES, names: STOPS, disabled: off }}
            value={setup.stops}
            set={(stops) => change({ stops })}
          />
          <Select
            {...{ id: 'pick-crew', name: 'Mechanicy', list: CREW_CHOICES, names: CREWS, disabled: off }}
            value={setup.crew}
            set={(crew) => change({ crew })}
          />
        </>
      )}
    </div>
  );
}

/** Zasady jednym spojrzeniem. */
export function RulesList({ setup }: { setup: RaceSetup }) {
  const rows: ReadonlyArray<readonly [string, string]> = [
    ['Przebieg', `${formatName(setup.format)}${setup.practice ? ', z treningiem' : ''}`],
    ['Bolidy', String(setup.cars)],
    ['Start', LAYOUTS[setup.layout][0]],
    ['Pora dnia', TIMES[setup.timeOfDay][0]],
    ['Pogoda', WEATHERS[setup.weather][0]],
    ...(setup.weather === 'dynamic' ? [['Zmienność', SKIES[setup.sky][0]] as const] : []),
    ['DRS', setup.weather === 'rain' ? 'Wyłączony na czas ulewy' : DRS[setup.drs]],
    ['Zderzenia', CONTACTS[setup.contacts]],
    ['Kierowcy', CHARACTERS[setup.characters]],
    ['Osiągi bolidów', CAR_PACES[setup.carPace][0]],
    ['Wyrównywanie', HELPS[setup.help][0]],
    ['Postoje rywali', STOPS[setup.stops]],
    ['Mechanicy', CREWS[setup.crew]],
    ['Safety Car', 'Włączony'],
    ['Scenariusz', SCENARIOS[setup.scenario][0]],
  ];
  return (
    <ul className="rules">
      {rows.map(([name, value]) => (
        <li key={name}>
          {name}
          <b>{value}</b>
        </li>
      ))}
    </ul>
  );
}
