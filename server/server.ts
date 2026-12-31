/** Serwer HTTP i WebSocket jednego pokoju: podaje stronę gry i przekazuje wiadomości między przeglądarkami a pokojem. */
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { LOOK_TEXT } from '../src/look/look.ts';
import { GAME } from '../src/version.ts';
import { Room, type RoomOptions } from './room.ts';

export interface ServerOptions {
  /** Jedyny adres, na którym serwer słucha. */
  readonly address: string;
  readonly port: number;
  /** Strona gry: cały plik HTML. */
  readonly page: string | Buffer;
  readonly log?: (text: string) => void;
  readonly save?: RoomOptions['save'];
  /** Zapis weekendu i weekend, od którego pokój zaczyna. */
  readonly keep?: RoomOptions['keep'];
  readonly resume?: RoomOptions['resume'];
  readonly notice?: RoomOptions['notice'];
  /** Dodatkowe adresy strony, np. pośrednik opóźniający połączenie w testach. */
  readonly alsoAllow?: readonly string[];
}

export interface RunningServer {
  readonly room: Room;
  readonly code: string;
  readonly hostKey: string;
  /** Link dla gości i link gospodarza. */
  readonly guestUrl: string;
  readonly hostUrl: string;
  readonly port: number;
  close(): Promise<void>;
}

/** Ścieżka połączenia gry. */
export const SOCKET_PATH = '/gra';
/** Pod tą ścieżką serwer mówi, jaką ma wersję gry. Po tym drugie uruchomienie poznaje, że port zajmuje gra. */
export const VERSION_PATH = '/wersja';
/** Co ile ms liczymy kroki i co ile sprawdzamy połączenia. */
const LOOP = 8;
const PING = 1000;
/** Po tylu ms bez odpowiedzi połączenie jest uznane za zerwane. */
const DEAD = 6000;
/** Połączenie, które nie odbiera danych, zostaje zamknięte, żeby nie zapychać pamięci. */
const MOST_WAITING = 4_000_000;
const MOST_LINKS = 12;

const secret = (bytes: number): string => randomBytes(bytes).toString('base64url');

export async function startServer(o: ServerOptions): Promise<RunningServer> {
  const code = secret(6);
  const hostKey = secret(18);
  const now = (): number => performance.now();
  const room = new Room(
    {
      code,
      hostKey,
      ...(o.log ? { log: o.log } : {}),
      ...(o.save ? { save: o.save } : {}),
      ...(o.keep ? { keep: o.keep } : {}),
      ...{ resume: o.resume ?? null, notice: o.notice ?? null },
    },
    now(),
  );

  const page = Buffer.from(o.page);
  const packed = gzipSync(page);
  const etag = `"${createHash('sha256').update(page).digest('hex').slice(0, 32)}"`;
  const http = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    // zapytanie z obcej nazwy to próba dostania się do gry przez inną stronę
    if (!hosts.has(req.headers.host ?? '')) return void res.writeHead(421).end();
    const known = path === '/' || path === VERSION_PATH;
    if (!known || (req.method !== 'GET' && req.method !== 'HEAD')) return void res.writeHead(404).end();
    const common = {
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    };
    if (path === VERSION_PATH) {
      res.writeHead(200, { ...common, 'content-type': 'application/json', 'cache-control': 'no-store' });
      return void res.end(JSON.stringify(GAME));
    }
    // Cała gra to jeden plik, więc stare i nowe części nie mogą się wymieszać. Przeglądarka za każdym razem pyta, czy
    // jej kopia jest aktualna, i pobiera grę od nowa tylko po zmianie: przez tunel to kilka megabajtów mniej przy F5.
    const headers = {
      ...common,
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
      vary: 'accept-encoding',
      etag,
    };
    if (req.headers['if-none-match'] === etag) return void res.writeHead(304, headers).end();
    const small = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
    const body = small ? packed : page;
    res.writeHead(200, { ...headers, ...(small ? { 'content-encoding': 'gzip' } : {}), 'content-length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  const port = await listen(http, o.address, o.port);
  const hosts = new Set([`${o.address}:${port}`, ...(o.alsoAllow ?? [])]);
  // przeglądarka pomija domyślny port 80
  if (port === 80) hosts.add(o.address);

  const sockets = new WebSocketServer({ noServer: true, maxPayload: LOOK_TEXT, perMessageDeflate: false });
  http.on('upgrade', (req, socket, head) => {
    const origin = (req.headers.origin ?? '').replace(/^http:\/\//, '');
    // gra otwarta z pliku na dysku przedstawia się jako „null”. Wpuszcza ją dopiero kod pokoju, tak samo jak każdego
    const allowed = hosts.has(req.headers.host ?? '') && (hosts.has(origin) || origin === 'null');
    if ((req.url ?? '') !== SOCKET_PATH || !allowed || sockets.clients.size >= MOST_LINKS) return void socket.destroy();
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req));
  });

  const alive = new Set<() => void>();
  sockets.on('connection', (ws) => {
    const link = room.connect({
      send: (text) => {
        if (ws.readyState !== ws.OPEN) return;
        if (ws.bufferedAmount > MOST_WAITING) ws.terminate();
        else ws.send(text);
      },
      close: (reasonCode, reason) => ws.close(reasonCode, reason),
    });
    let answered = now();
    let asked = 0;
    ws.on('message', (data, binary) => {
      if (!binary) link.message(data.toString(), now());
    });
    ws.on('pong', () => {
      answered = now();
      link.ping(answered - asked);
    });
    const check = (): void => {
      if (now() - answered > DEAD) return ws.terminate();
      // następne pytanie dopiero po odpowiedzi na poprzednie, inaczej pomiar byłby fałszywy
      if (asked > answered) return;
      asked = now();
      ws.ping();
    };
    alive.add(check);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      alive.delete(check);
      link.closed(now());
    });
  });

  const loop = setInterval(() => room.update(now()), LOOP);
  const pings = setInterval(() => alive.forEach((check) => check()), PING);
  const guestUrl = `http://${o.address}:${port}/?pokoj=${code}`;
  return {
    room,
    code,
    hostKey,
    guestUrl,
    hostUrl: `${guestUrl}#gospodarz=${hostKey}`,
    port,
    close: () => {
      clearInterval(loop);
      clearInterval(pings);
      for (const ws of sockets.clients) ws.terminate();
      http.closeAllConnections();
      return new Promise((done) => http.close(() => done()));
    },
  };
}

function listen(http: Server, address: string, port: number): Promise<number> {
  return new Promise((done, fail) => {
    http.once('error', fail);
    http.listen(port, address, () => {
      http.off('error', fail);
      done((http.address() as { port: number }).port);
    });
  });
}
