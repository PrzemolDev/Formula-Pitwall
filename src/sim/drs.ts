/**
 * System DRS: pomiar straty na linii detekcji, zezwolenie na jedną strefę i jeden przejazd, stan skrzydła.
 * O zgodzie rozstrzygają przepisy (rules/drs.ts). Tu jest tylko pamięć o tym, kto, kiedy i jaką linię minął.
 */
import { detectionVerdict, openingVerdict } from '../rules/drs.ts';
import { FIA } from '../rules/fia2025.ts';
import type { RuleId } from '../rules/types.ts';
import { zoneAhead } from './corners.ts';
import { mod, type Track } from './track.ts';
import type { DrsMode } from './types.ts';

interface Grant {
  granted: boolean;
  /** Zmierzona strata do auta z przodu (s) albo null, gdy nikt wcześniej nie minął linii. */
  gap: number | null;
  reason: string;
  /** Skrzydło było już otwarte w tym przejeździe. */
  used: boolean;
  lap: number;
}

export interface DrsCar {
  mode: DrsMode;
  open: boolean;
  /** Tryb ręczny: gracz nacisnął przycisk przed początkiem strefy. */
  armed: boolean;
  /** Zezwolenia według strefy; null, dopóki auto nie minie linii pomiaru. */
  grants: Array<Grant | null>;
  /** Ile razy skrzydło się otworzyło w tym wyścigu. */
  uses: number;
  /** Do końca którego okrążenia DRS jest zablokowany: po starcie i po każdym restarcie za Safety Carem. */
  locked: number;
}

export interface DrsState {
  enabled: boolean;
  /** VSC albo Safety Car: system nie działa i nie wydaje zezwoleń. */
  neutral: boolean;
  /** Zmienna pogoda: dyrekcja wstrzymała system, bo tor jest mokry. Bez tego pola: pogoda stała. */
  wet?: boolean;
  cars: DrsCar[];
  /** Ostatni przejazd przez linię pomiaru każdej strefy. */
  last: Array<{ car: number; time: number } | null>;
}

export type DrsStatus = 'locked' | 'outside' | 'far' | 'ready' | 'open' | 'used' | 'off' | 'wet' | 'yellow' | 'neutral';

export interface DrsView {
  readonly status: DrsStatus;
  /** Strefa, której dotyczy stan, albo null między strefami. */
  readonly zone: string | null;
  readonly gap: number | null;
  readonly reason: string;
  readonly rule: RuleId | null;
  readonly open: boolean;
  readonly mode: DrsMode;
  /** Pierwsze okrążenie, na którym to auto może użyć DRS. */
  readonly from: number;
  /** Skrzydło wolno otworzyć w tej chwili, a nie dopiero za linią aktywacji. */
  readonly now: boolean;
  /** Tryb ręczny: gracz nacisnął już przycisk i skrzydło otworzy się w strefie. */
  readonly armed: boolean;
}

interface Zone {
  readonly name: string;
  readonly detection: number;
  readonly activation: number;
  readonly end: number;
}

/** Powód blokady na mokrym torze: wraca, gdy cała linia jazdy wyschnie. */
export const WET_TRACK = 'wyłączony, mokry tor';

export class DrsSystem {
  readonly zones: readonly Zone[];
  state: DrsState;
  private readonly length: number;

  constructor(track: Track, cars: number, setting: 'on' | 'off' | 'long') {
    this.length = track.length;
    this.zones = track.drs.map(({ name, detection, activation }) => {
      const { zone } = zoneAhead(track, activation);
      // próbna długa strefa zaczyna się 400 m przed zwykłym początkiem, ale nie wcześniej niż 60 m za pomiarem
      const earlier = Math.max(mod(activation - detection, track.length) - 400, 60);
      return {
        name,
        detection,
        activation: setting === 'long' ? mod(detection + earlier, track.length) : activation,
        end: mod(zone.turnIn, track.length),
      };
    });
    this.state = {
      enabled: setting !== 'off',
      neutral: false,
      cars: Array.from({ length: cars }, () => ({
        mode: 'auto',
        open: false,
        armed: false,
        grants: this.zones.map(() => null),
        uses: 0,
        locked: FIA.drsLockedLaps,
      })),
      last: this.zones.map(() => null),
    };
  }

  /** Czy system w ogóle działa i dlaczego nie. */
  private get allowed(): boolean {
    return this.state.enabled && !this.state.wet;
  }
  private get why(): string {
    return this.state.enabled ? WET_TRACK : 'wyłączony przez dyrekcję';
  }

  open(car: number): boolean {
    return this.state.cars[car]!.open;
  }

  /** Czy droga leży między punktami a i b, licząc w kierunku jazdy, także przez linię mety. */
  private between(distance: number, a: number, b: number): boolean {
    return mod(distance - a, this.length) < mod(b - a, this.length);
  }

  /** Czy dany punkt toru leży między pomiarem a końcem strefy. */
  covers(zone: number, distance: number): boolean {
    const z = this.zones[zone]!;
    return this.between(distance, z.detection, z.end);
  }

  /**
   * Strefa, w której auto jest, a poza strefami ta, do której ma już pomiar. Pomiar do następnej strefy bywa przed końcem
   * poprzedniej (Spielberg): do jej końca liczy się więc nadal ta, w której wolno mieć otwarte skrzydło.
   */
  private zoneOf(distance: number): number {
    const inside = this.zones.findIndex((z) => this.between(distance, z.activation, z.end));
    return inside >= 0 ? inside : this.zones.findIndex((_, k) => this.covers(k, distance));
  }

  /** Auto minęło linię pomiaru. Wywoływane w kolejności czasu, więc last zawsze wskazuje auto bezpośrednio z przodu. */
  detect(zone: number, car: number, time: number, lap: number, yellow: boolean): void {
    const { last, cars, neutral } = this.state;
    const before = last[zone];
    const gap = before && before.car !== car ? time - before.time : null;
    const verdict = detectionVerdict({ gap, enabled: this.allowed, why: this.why, neutral, yellow });
    cars[car]!.grants[zone] = { granted: verdict.allowed, gap, reason: verdict.reason, used: false, lap };
    cars[car]!.armed = false;
    last[zone] = { car, time };
  }

  /** Kwalifikacje: na okrążeniu pomiarowym zgoda nie zależy od odległości do rywala, a na wolnym nie ma jej wcale. */
  grant(zone: number, car: number, lap: number, timed: boolean, yellow: boolean): void {
    const granted = timed && this.allowed && !yellow;
    const reason = granted
      ? ''
      : !timed
        ? 'tylko na okrążeniu pomiarowym'
        : yellow
          ? 'żółta flaga w strefie'
          : this.why;
    this.state.cars[car]!.grants[zone] = { granted, gap: null, reason, used: false, lap };
    this.state.cars[car]!.armed = false;
  }

  private verdict(car: number, zone: number, distance: number, lap: number, yellow: boolean) {
    const grant = this.state.cars[car]!.grants[zone];
    const z = this.zones[zone]!;
    return openingVerdict({
      lap,
      locked: this.state.cars[car]!.locked,
      enabled: this.allowed,
      why: this.why,
      neutral: this.state.neutral,
      yellow,
      granted: !!grant?.granted && !grant.used,
      denied: !grant ? 'brak pomiaru' : grant.used ? 'już użyty w tej strefie' : grant.reason,
      inZone: this.between(distance, z.activation, z.end),
    });
  }

  /** Po każdym kroku: otwiera skrzydło, gdy wolno, i zamyka, gdy zgoda zniknęła. Zwraca true, gdy właśnie się otworzyło. */
  update(car: number, distance: number, lap: number, yellow: (zone: number) => boolean, stop: boolean): boolean {
    const c = this.state.cars[car]!;
    const zone = this.zoneOf(distance);
    for (let k = 0; k < c.grants.length; k++) {
      const grant = c.grants[k];
      if (!grant) continue;
      if (!this.covers(k, distance)) c.grants[k] = null;
      // żółta flaga, wyłączenie systemu, obrót i meta odbierają zgodę na cały ten przejazd
      else if (grant.granted && (stop || !this.allowed || this.state.neutral || yellow(k))) {
        grant.granted = false;
        grant.reason = !this.allowed
          ? this.why
          : this.state.neutral
            ? 'neutralizacja'
            : stop
              ? 'zgoda przepadła'
              : 'żółta flaga w strefie';
      }
    }
    const verdict = zone < 0 || stop ? null : this.verdict(car, zone, distance, lap, yellow(zone));
    if (c.open) {
      const inside = zone >= 0 && this.between(distance, this.zones[zone]!.activation, this.zones[zone]!.end);
      if (!inside || stop || !c.grants[zone]?.granted) this.close(car);
      return false;
    }
    if (zone < 0) c.armed = false;
    if (!verdict?.allowed || (c.mode === 'manual' && !c.armed)) return false;
    c.open = true;
    c.armed = false;
    c.uses++;
    c.grants[zone]!.used = true;
    return true;
  }

  /** Restart za Safety Carem: to auto może znów użyć DRS dopiero po pełnym okrążeniu. */
  lock(car: number, lap: number): void {
    const c = this.state.cars[car]!;
    c.locked = Math.max(c.locked, lap);
  }

  close(car: number): void {
    this.state.cars[car]!.open = false;
  }

  /** Przycisk gracza. Przed początkiem strefy uzbraja skrzydło, bez zgody nic nie robi i podaje powód. */
  press(car: number, distance: number, lap: number, yellow: (zone: number) => boolean): string | null {
    const c = this.state.cars[car]!;
    if (c.open) return null;
    const zone = this.zoneOf(distance);
    if (zone < 0) return 'poza strefą';
    const verdict = this.verdict(car, zone, distance, lap, yellow(zone));
    // okrążenie blokady kończy się na linii mety, więc zgodę sprzed niej można uzbroić
    const early =
      verdict.rule === 'DRS-04' || (verdict.rule === 'DRS-01' && c.grants[zone]?.granted && lap === c.locked);
    if (!verdict.allowed && !early) return verdict.reason;
    c.armed = true;
    return null;
  }

  view(car: number, distance: number, lap: number, yellow: (zone: number) => boolean): DrsView {
    const c = this.state.cars[car]!;
    const zone = this.zoneOf(distance);
    const grant = zone < 0 ? null : c.grants[zone];
    const base = {
      zone: zone < 0 ? null : this.zones[zone]!.name,
      gap: grant?.gap ?? null,
      open: c.open,
      mode: c.mode,
      from: c.locked + 1,
      now: false,
      armed: c.armed,
    };
    const say = (status: DrsStatus, reason: string, rule: RuleId | null): DrsView => ({
      ...base,
      status,
      reason,
      rule,
    });
    if (!this.allowed) return say(this.state.enabled ? 'wet' : 'off', this.why, 'DRS-07');
    if (this.state.neutral) return say('neutral', 'neutralizacja', 'DRS-02');
    if (c.open) return say('open', '', 'DRS-05');
    if (zone < 0)
      return lap <= c.locked
        ? say('locked', `od ${c.locked + 1}. okrążenia`, 'DRS-01')
        : say('outside', 'poza strefą', 'DRS-04');
    const v = this.verdict(car, zone, distance, lap, yellow(zone));
    if (v.rule === 'DRS-01') return say('locked', v.reason, v.rule);
    if (yellow(zone)) return say('yellow', 'żółta flaga w strefie', 'DRS-07');
    if (grant?.used) return say('used', 'już użyty w tej strefie', 'DRS-05');
    if (!grant?.granted) return say('far', grant?.reason ?? 'brak pomiaru', 'DRS-03');
    return { ...say('ready', v.allowed ? 'można otworzyć' : 'otworzy się w strefie', v.rule), now: v.allowed };
  }
}
