/**
 * Kontrola zbudowanego toru na samych danych, bez przeglądarki i bez Pythona. Czyta te same funkcje, które rysują tor,
 * więc sprawdza to, co naprawdę stanie na ekranie. Zwraca listę usterek; pusta lista znaczy, że tor jest w porządku.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIP, ovalShape } from '../../src/render/scene/city/open.js';
import { dec, makePath, ringOf } from '../../src/render/scene/city/path.js';
import { scenePath } from '../../src/render/scene/path.ts';
import { openVerge } from '../../src/render/scene/verge.ts';
import { getTrack } from '../../src/sim/track.ts';

/** Najmniejszy prześwit między jezdnią a spodem wiaduktu (m). */
const CLEARANCE = 4.5;
/** Płyta wiaduktu ma metr grubości. */
const DECK = 1;
/** Tak wysoko nad ziemią może leżeć nawierzchnia, która ma leżeć na ziemi (m). */
const FLAT = 0.35;
/** Dwa kawałki starego toru łączą się, gdy ich końce są tak blisko siebie (m). */
const JOINED = 1.5;

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const inside = (ring, x, z) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
  }
  return odd;
};
/** Punkty obrysu co najwyżej metr od siebie, żeby żaden bok nie przeszedł niezauważony przez jezdnię. */
const outline = (ring) =>
  ring.flatMap(([ax, az], k) => {
    const [bx, bz] = ring[(k + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
    return Array.from({ length: n }, (_, i) => [ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
  });

/** Wczytuje folder toru: opis, poprawki, spis źródeł i zbudowany plik. */
export async function readTrack(root, id) {
  const folder = join(root, 'tory', id);
  const json = (name) => (existsSync(join(folder, name)) ? JSON.parse(readFileSync(join(folder, name), 'utf8')) : null);
  const about = json('tor.json');
  if (!about) throw new Error(`Nie ma opisu toru: tory/${id}/tor.json`);
  const file = join(root, about.wynik ?? `src/render/scene/city/${id}.data.js`);
  const data = existsSync(file) ? Object.values(await import(pathToFileURL(file).href))[0] : null;
  return { folder, file, about, data, fixes: json('poprawki.json') ?? {}, sources: json('zrodla/spis.json') ?? {}, report: json('raport.json') }; // prettier-ignore
}

export const trackFolders = (root) =>
  readdirSync(join(root, 'tory'), { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(root, 'tory', e.name, 'tor.json')))
    .map((e) => e.name);

/** Opis, pochodzenie danych, licencje i ręczne poprawki. */
export function checkSources({ folder, file, about, fixes, sources, report }) {
  const out = [];
  const bad = (what) => out.push(`[dane] ${what}`);
  for (const key of ['id', 'nazwa', 'sezon', 'konfiguracja', 'rodzaj', 'linia', 'uklad', 'zrodla', 'wysokosci'])
    if (about[key] === undefined) bad(`w tor.json brakuje pola „${key}”`);
  const sum = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
  const present = existsSync(join(folder, 'zrodla')) ? readdirSync(join(folder, 'zrodla')) : [];
  for (const name of present.filter((n) => n !== 'spis.json'))
    if (!sources[name]) bad(`${name} leży w źródłach, ale nie ma go w spisie`);
  for (const [name, entry] of Object.entries(sources)) {
    for (const key of ['zrodlo', 'licencja', 'pobrano', 'sha256'])
      if (!entry[key]?.length) bad(`${name}: w spisie źródeł brakuje pola „${key}”`);
    if (!present.includes(name)) bad(`${name} jest w spisie, ale nie ma takiego pliku`);
    else if (sum(join(folder, 'zrodla', name)) !== entry.sha256) bad(`${name}: plik zmienił się od pobrania`);
  }
  const map = join(folder, 'zrodla', 'budynki.geojson');
  const known = existsSync(map) ? new Set(JSON.parse(readFileSync(map, 'utf8')).features.map((f) => f.properties.id)) : new Set(); // prettier-ignore
  for (const [list, entries] of Object.entries(fixes))
    for (const entry of entries) {
      if (!entry.powod) bad(`poprawka „${list}” bez podanego powodu: ${JSON.stringify(entry).slice(0, 80)}`);
      if ((list === 'usun' || list === 'zmien') && !known.has(entry.id))
        bad(`poprawka „${list}” dotyczy obiektu, którego nie ma na mapie: ${entry.id}`);
    }
  for (const entry of about.wysokosci?.poprawki ?? [])
    if (!entry.powod) bad(`poprawka wysokości od ${entry.od} m nie ma powodu`);
  if (!existsSync(file)) bad('nie ma zbudowanego pliku: uruchom npm run tor -- buduj');
  else if (report?.plik.sha256 !== sum(file)) bad('zbudowany plik jest inny niż w raporcie: ktoś zmienił go ręcznie albo raport jest stary'); // prettier-ignore
  return out;
}

/** Nitka, wysokości i wszystko, co stoi obok jezdni. */
export function checkScene({ about, data: D }) {
  const out = [];
  const bad = (kind, s, what) => out.push(`[${kind}] ${s === null ? '' : `${Math.round(s)} m: `}${what}`);
  const track = D.own ? getTrack(D.id) : null;
  const own = track ? scenePath(track) : null;
  if (track && (track.n !== D.n || Math.abs(track.length - D.L) > 0.01)) {
    bad(
      'nitka',
      null,
      `otoczenie zbudowano dla nitki ${D.L} m i ${D.n} próbek, a gra ma ${track.length} m i ${track.n}`,
    );
    return out;
  }
  const straight = () => ({ RL: new Float32Array(D.n), BR: new Float32Array(D.n) });
  const P = makePath(D, {}, straight, own);
  const { N, ds, X, Y, Z, TX, TZ, near } = P;
  const next = (i) => (i + 1) % N;
  const road = P.HW[0];
  const BD = own?.cfg.open ? openVerge(own).BD : [0, 1].map(() => new Float32Array(N).fill(road + 8));

  // ---------- zamknięcie pętli i ciągłość wysokości ----------
  const step = X.map((_, i) => Math.hypot(X[next(i)] - X[i], Z[next(i)] - Z[i]));
  const slope = Array.from(Y, (_, i) => (Y[next(i)] - Y[i]) / ds);
  const limit = (about.nachylenie_max_proc ?? 12) / 100;
  step.forEach((v, i) => {
    if (Math.abs(v - ds) > 0.35) bad('nitka', i * ds, `odstęp punktów ${v.toFixed(2)} m zamiast ${ds.toFixed(2)} m`);
  });
  for (let i = 0; i < N; i++) {
    const turn = TX[i] * TX[next(i)] + TZ[i] * TZ[next(i)];
    if (turn < 0.9) bad('nitka', i * ds, 'załamanie kierunku jazdy');
    if (Math.abs(slope[i]) > limit) bad('wysokość', i * ds, `nachylenie ${(slope[i] * 100).toFixed(1)}%, dozwolone ${limit * 100}%`); // prettier-ignore
    const bump = Math.abs(slope[next(i)] - slope[i]) / ds;
    if (bump > 0.004) bad('wysokość', i * ds, `uskok: nachylenie zmienia się o ${(bump * ds * 100).toFixed(1)}% na jednym kroku`); // prettier-ignore
  }

  // ---------- domy i trybuny ----------
  const solids = [
    ...D.b.map((b, k) => ({ name: `budynek ${k}`, ring: ringOf(b[3]), from: b[1] })),
    ...D.st.map((b) => ({ name: `trybuna-${b[3]}`, ring: ringOf(b[1]), from: 0 })),
  ];
  const beyond = (x, z) => {
    const [d, i] = near(x, z, 60);
    if (i < 0) return null;
    const lat = (x - X[i]) * -TZ[i] + (z - Z[i]) * TX[i];
    return { d, i, room: d - BD[lat > 0 ? 1 : 0][i] };
  };
  for (const { name, ring, from } of solids) {
    if (from > CLEARANCE) continue;
    let worst = null;
    for (const [x, z] of outline(ring)) {
      const at = beyond(x, z);
      if (at && (!worst || at.room < worst.room)) worst = at;
    }
    if (worst && worst.room < 0) bad('kolizja', worst.i * ds, `${name} stoi ${(-worst.room).toFixed(1)} m przed bandą`);
  }

  // ---------- drzewa ----------
  const T = dec(D.tr, Int16Array);
  for (let i = 0; i < T.length; i += 2) {
    const at = beyond(T[i], T[i + 1]);
    if (at && at.room < 1) bad('kolizja', at.i * ds, 'drzewo na poboczu');
  }

  // ---------- stary tor betonowy i wiadukty: nic nie może wisieć ----------
  const ground = (x, z) => {
    const [d, i] = near(x, z, 60, true);
    if (i < 0) return P.ground(x, z);
    const g = P.ground(x, z);
    return Y[i] + (g - Y[i]) * smoothstep(P.HW[i] + 4, P.HW[i] + 24, d);
  };
  const ovals = (D.oval ?? []).map((o) => ovalShape(o, { near, ground, BD }));
  const tips = ovals.flatMap((rows, k) => [rows[0], rows.at(-1)].map((r) => ({ k, x: r.x, z: r.z })));
  ovals.forEach((rows, k) => {
    const name = about.tory_betonowe?.[k]?.nazwa ?? `stary tor ${k + 1}`;
    const where = (r) => {
      const [, i] = near(r.x, r.z, 130);
      return i < 0 ? null : i * ds;
    };
    for (const r of [rows[0], rows.at(-1)]) {
      const high = Math.max(r.lift + r.bank, r.row[2][1] - ground(r.x, r.z));
      const joined = tips.some((t) => t.k !== k && Math.hypot(t.x - r.x, t.z - r.z) < JOINED);
      if (high > FLAT) bad('wisi', where(r), `${name}: koniec jest ${high.toFixed(1)} m nad ziemią`);
      if (r.open) bad('wisi', where(r), `${name}: kończy się nad torem`);
      const at = beyond(r.x, r.z);
      if (at && at.room < 1 && !joined) bad('wisi', at.i * ds, `${name}: koniec leży na poboczu, przed bandą`);
    }
    for (const r of rows)
      for (const [x, y, z] of r.row) {
        const [d, i] = near(x, z, 60);
        if (i < 0) continue;
        const under = y - DECK - Y[i];
        if (r.open && d < road + 2 && under < CLEARANCE)
          bad('prześwit', i * ds, `${name}: pod wiaduktem jest tylko ${under.toFixed(1)} m`);
        if (!r.open && beyond(x, z).room < 0)
          bad('kolizja', i * ds, `${name}: wchodzi na pobocze i nie jest wiaduktem`);
      }
    for (const { name: other, ring } of solids)
      if (rows.some((r) => r.row.some(([x, , z]) => inside(ring, x, z))))
        bad('kolizja', where(rows[0]), `${other} stoi na: ${name}`);
  });

  // ---------- zjazdy pod tor i kładki ----------
  for (const [x, z, kx, kz, w, len] of D.dip ?? []) {
    const cells = [];
    for (let a = 0; a <= len; a += 1.5) for (const b of [-w / 2, 0, w / 2]) cells.push([x + kx * a - kz * b, z + kz * a + kx * b]); // prettier-ignore
    const [, i] = near(x, z, 260);
    if (cells.some(([a, b]) => (beyond(a, b)?.room ?? 1) < 0.5)) bad('kolizja', i * ds, `zjazd pod tor (${DIP} m w dół) wchodzi na pobocze`); // prettier-ignore
    for (const { name, ring } of solids)
      if (cells.some(([a, b]) => inside(ring, a, b))) bad('kolizja', i * ds, `${name} stoi na zjeździe pod tor`);
  }
  for (const [s, reach] of D.walk ?? []) {
    const i = Math.round(s / ds) % N;
    if (reach > 45) bad('wisi', s, `kładka ma ${(reach * 2).toFixed(0)} m bez podpory`);
    if (Math.max(BD[0][i], BD[1][i]) > 45) bad('wisi', s, 'kładka przechodzi nad zbyt szerokim poboczem');
  }

  // ten sam błąd na kolejnych metrach to jedna usterka
  return [...new Map(out.map((line) => [line.replace(/\d+(\.\d+)?/g, '#').slice(0, 90), line])).values()];
}

export async function checkTrack(root, id) {
  const all = await readTrack(root, id);
  return [...checkSources(all), ...(all.data ? checkScene(all) : [])];
}
