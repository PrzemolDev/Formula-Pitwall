/** Pokój i prawdziwi klienci gry połączeni udawaną siecią: z opóźnieniem, nierównością i przerwami, w sztucznym czasie. */
import { vi } from 'vitest';
import { NetClient, type Socket } from '../src/net/client.ts';
import type { RemoteSession } from '../src/net/session.ts';
import { stateHash } from '../src/sim/replay.ts';
import { Room, type RoomOptions } from '../server/room.ts';
import { random } from './helpers.ts';

export const now = (): number => performance.now();
export const HOST_KEY = 'klucz-gospodarza';
export const CODE = 'pokoj1';

/** Łącze jednego gracza. Wiadomości nie zmieniają kolejności, tak jak w TCP. */
export class Wire {
  /** Czas w jedną stronę i losowy dodatek (ms). */
  delay: number;
  jitter: number;
  /** Zerwane: nic nie przechodzi, a gniazdo dowiaduje się o tym dopiero po czasie. */
  broken = false;
  /** Wszystkie wiadomości wysłane przez przeglądarkę, żeby dało się je powtórzyć. */
  readonly sent: string[] = [];
  private readonly rnd: () => number;
  constructor(delay = 0, jitter = 0, seed = 1) {
    this.delay = delay;
    this.jitter = jitter;
    this.rnd = random(seed);
  }
  carry(last: { at: number }, fn: () => void): void {
    const at = Math.max(last.at, now() + this.delay + this.rnd() * this.jitter);
    last.at = at;
    setTimeout(() => !this.broken && fn(), at - now());
  }
}

export interface Player {
  readonly client: NetClient;
  readonly wire: Wire;
  /** Zamyka kartę i otwiera ją od nowa z tą samą pamięcią przeglądarki. */
  refresh(): void;
  /** Surowa wiadomość z pominięciem klienta: próba oszustwa. */
  raw(text: string): void;
  readonly session: RemoteSession;
  readonly frames: { largest: number };
  /** Ogląda prezentację przed startem, więc nie zgłasza gotowości. */
  watching: boolean;
}

export function world(options: Partial<RoomOptions> = {}) {
  // serwer losuje ziarno wyścigu, a test musi za każdym razem przejechać ten sam wyścig
  vi.spyOn(Math, 'random').mockImplementation(random(7));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  const log: string[] = [];
  const room = new Room({ code: CODE, hostKey: HOST_KEY, log: (t) => log.push(t), ...options }, now());
  setInterval(() => room.update(now()), 8);
  const players: Player[] = [];

  const join = (wire = new Wire(), host = false, code = CODE): Player => {
    const token = `klucz-przegladarki-${players.length}`;
    let current: { raw: (text: string) => void } | null = null;
    const frames = { largest: 0 };
    const open = (): Socket => {
      const up = { at: 0 };
      const down = { at: 0 };
      let closed = false;
      const socket: Socket & { readyState: number } = {
        readyState: 0,
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send: (text) => {
          wire.sent.push(text);
          raw(text);
        },
        close: () => {
          closed = true;
          socket.readyState = 3;
          wire.carry(up, leave);
        },
      };
      const raw = (text: string): void => wire.carry(up, () => !closed && link.message(text, now()));
      const link = room.connect({
        send: (text) => wire.carry(down, () => !closed && socket.onmessage?.({ data: text } as never)),
        close: (reason) => {
          wire.carry(down, () => {
            if (closed) return;
            closed = true;
            socket.readyState = 3;
            socket.onclose?.({ code: reason } as never);
          });
          leave();
        },
      });
      let gone = false;
      const leave = (): void => {
        gone = true;
        link.closed(now());
      };
      // serwer sam zauważa martwe połączenie po 6 s
      const dead = setInterval(() => {
        if (gone) return clearInterval(dead);
        if (!wire.broken) return void (silentSince = now());
        if (now() - silentSince > 6000) leave();
      }, 500);
      let silentSince = now();
      wire.carry(up, () => {
        socket.readyState = 1;
        socket.onopen?.({} as never);
      });
      current = { raw };
      return socket;
    };
    const make = (): NetClient =>
      new NetClient({
        open,
        room: code,
        ...(host ? { host: HOST_KEY } : {}),
        now,
        token: () => token,
      });
    let client = make();
    // klatki obrazu tak jak w przeglądarce
    setInterval(() => {
      // gra zgłasza gotowość po prezentacji; tutaj od razu, chyba że gracz ją jeszcze ogląda
      if (!player.watching) client.session?.place();
      const steps = client.session?.loop.advance(0.016) ?? 0;
      frames.largest = Math.max(frames.largest, steps);
    }, 16);
    const player: Player = {
      get client() {
        return client;
      },
      get session() {
        return client.session!;
      },
      wire,
      frames,
      watching: false,
      refresh: () => {
        client.stop();
        client = make();
      },
      raw: (text) => current!.raw(text),
    };
    players.push(player);
    return player;
  };

  const run = (seconds: number): void => void vi.advanceTimersByTime(seconds * 1000);
  /** Gospodarz i goście w pokoju, wszyscy gotowi, wyścig rusza. */
  const race = (...wires: Wire[]): Player[] => {
    const all = wires.map((w, i) => {
      const p = join(w, i === 0);
      run(1);
      return p;
    });
    all.slice(1).forEach((p) => p.client.setReady(true));
    run(1);
    all[0]!.client.start();
    run(1);
    return all;
  };
  /** Zatrzymuje nowe kroki i sprawdza, czy po dojściu ostatnich wiadomości wszyscy mają ten sam stan. */
  const same = (list: readonly Player[]): boolean => {
    const server = room.race!;
    const target = server.step;
    const hash = stateHash(server);
    // stan przeglądarki trzeba złapać dokładnie w tym samym kroku: zanim dojdą wiadomości, mogła policzyć następne
    const caught = list.map((p) => {
      const at: { hash: string | null } = { hash: null };
      const { loop, race: mine } = p.session;
      loop.beforeStep = () => void (mine.step === target && (at.hash = stateHash(mine)));
      return at;
    });
    // przeglądarki są chwilę za serwerem, więc doliczają do kroku serwera z tego, co już dostały albo dostaną
    for (let i = 0; i < 400 && list.some((p) => p.session.loop.clock.confirmed < target); i++)
      vi.advanceTimersByTime(5);
    return list.every((p, i) => {
      const { loop, race: mine } = p.session;
      loop.beforeStep = () => undefined;
      if (caught[i]!.hash !== null) return caught[i]!.hash === hash;
      while (mine.step < target) mine.advance();
      return mine.step === target && stateHash(mine) === hash;
    });
  };
  const stop = (): void => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  };
  return { room, log, join, run, race, same, players, stop };
}
