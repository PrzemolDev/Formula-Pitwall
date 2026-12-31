/**
 * Kamery transmisyjne przy torze. Szuka miejsc za bandą, z których widać jezdnię, i zapisuje je razem z odcinkiem toru,
 * na którym widok jest wolny od ścian, drzew, trybun i siatek. Sprawdza też, gdzie widok z powietrza może być skośny.
 * Liczy na narysowanym otoczeniu, więc po każdej zmianie toru: npm run build:plik, npm run kamery -- <id toru>.
 *
 *   npm run kamery -- monza monaco spielberg   zapisuje src/render/broadcast/cameras.data.ts
 *   npm run kamery -- monza --sprawdz          tylko sprawdza zapisane kamery na bieżącym otoczeniu
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CAMERAS } from '../src/render/broadcast/cameras.data.ts';

const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const root = new URL('..', import.meta.url).pathname;
const FILE = `${root}src/render/broadcast/cameras.data.ts`;
const only = process.argv.includes('--sprawdz');
const asked = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const ids = asked.length ? asked : Object.keys(CAMERAS);

/** Wykonuje się na stronie gry. known: kamery do sprawdzenia albo null, gdy trzeba je znaleźć. */
function survey(known) {
  const { view } = window.pitwall;
  const { path, track, world, trackside } = view;
  const half = track.halfWidth;
  const C = 10;
  const V = view.camera.position.constructor;
  const M = view.camera.matrixWorld.constructor;
  const near = new Set();
  const key = (a, b) => a * 100003 + b;
  for (let s = 0; s < path.len; s += 8) {
    const p = path.at(s, 0);
    const [a, b] = [Math.floor(p.x / C), Math.floor(p.z / C)];
    for (let i = -24; i <= 24; i++) for (let j = -24; j <= 24; j++) near.add(key(a + i, b + j));
  }
  const cells = new Map();
  let tri = new Float32Array(9e6);
  let kind = new Uint8Array(1e6);
  let n = 0;
  const [A, B, D] = [new V(), new V(), new V()];
  const add = (opens) => {
    const [x0, x1] = [Math.min(A.x, B.x, D.x), Math.max(A.x, B.x, D.x)];
    const [z0, z1] = [Math.min(A.z, B.z, D.z), Math.max(A.z, B.z, D.z)];
    if ((x1 - x0) * (z1 - z0) > 4e6) return;
    let used = false;
    for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++)
      for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) {
        const k = key(a, b);
        if (!near.has(k)) continue;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(n);
        used = true;
      }
    if (!used) return;
    if (n * 9 + 9 > tri.length) {
      const more = new Float32Array(tri.length * 2);
      more.set(tri);
      tri = more;
      const kinds = new Uint8Array(kind.length * 2);
      kinds.set(kind);
      kind = kinds;
    }
    tri.set([A.x, A.y, A.z, B.x, B.y, B.z, D.x, D.y, D.z], n * 9);
    kind[n++] = opens ? 1 : 0;
  };
  const scan = (from) => {
    from.updateMatrixWorld(true);
    from.traverseVisible((m) => {
      if (!m.isMesh || !m.geometry?.attributes.position || m === world.line) return;
      const { material: mat } = m;
      // farba i ślady leżą na ziemi, więc niczego nie zasłaniają
      if (mat.transparent && !mat.depthWrite && mat.polygonOffset) return;
      // te ściany gra i tak rozsuwa przed kamerą z góry
      const opens = String(mat.customProgramCacheKey?.() ?? '').endsWith('1');
      const { position } = m.geometry.attributes;
      const { index } = m.geometry;
      const count = index ? index.count : position.count;
      const own = new M();
      for (let i = 0; i < (m.isInstancedMesh ? m.count : 1); i++) {
        const w = m.matrixWorld.clone();
        if (m.isInstancedMesh) {
          m.getMatrixAt(i, own);
          w.multiply(own);
          if (!near.has(key(Math.floor(w.elements[12] / C), Math.floor(w.elements[14] / C)))) continue;
        }
        for (let k = 0; k + 2 < count; k += 3) {
          const at = (c) => (index ? index.getX(k + c) : k + c);
          A.fromBufferAttribute(position, at(0)).applyMatrix4(w);
          B.fromBufferAttribute(position, at(1)).applyMatrix4(w);
          D.fromBufferAttribute(position, at(2)).applyMatrix4(w);
          add(opens);
        }
      }
    });
  };
  scan(world.G);
  scan(trackside.group);
  // garaże, maszty i transparenty; kibice siedzą na trybunach, które już tu są
  scan(view.garages.group);
  scan(view.life.flags.group);

  const seen = new Uint32Array(n);
  let stamp = 0;
  /** Czy odcinek od a do b jest wolny. skip: ile metrów pominąć na końcu; fromAbove: pomijaj ściany, które gra rozsuwa. */
  const free = (ax, ay, az, bx, by, bz, skip, fromAbove) => {
    stamp++;
    const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
    const L = Math.hypot(dx, dy, dz);
    const end = 1 - skip / L;
    let [i, j] = [Math.floor(ax / C), Math.floor(az / C)];
    const [si, sj] = [Math.sign(dx), Math.sign(dz)];
    const [ti, tj] = [Math.abs(C / dx), Math.abs(C / dz)];
    let mi = dx ? ((si > 0 ? (i + 1) * C : i * C) - ax) / dx : Infinity;
    let mj = dz ? ((sj > 0 ? (j + 1) * C : j * C) - az) / dz : Infinity;
    for (;;) {
      for (const t of cells.get(key(i, j)) ?? []) {
        if (seen[t] === stamp) continue;
        seen[t] = stamp;
        if (fromAbove && kind[t]) continue;
        const o = t * 9;
        const [e1x, e1y, e1z] = [tri[o + 3] - tri[o], tri[o + 4] - tri[o + 1], tri[o + 5] - tri[o + 2]];
        const [e2x, e2y, e2z] = [tri[o + 6] - tri[o], tri[o + 7] - tri[o + 1], tri[o + 8] - tri[o + 2]];
        const [px, py, pz] = [dy * e2z - dz * e2y, dz * e2x - dx * e2z, dx * e2y - dy * e2x];
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const [tx, ty, tz] = [ax - tri[o], ay - tri[o + 1], az - tri[o + 2]];
        const u = (tx * px + ty * py + tz * pz) / det;
        if (u < 0 || u > 1) continue;
        const [qx, qy, qz] = [ty * e1z - tz * e1y, tz * e1x - tx * e1z, tx * e1y - ty * e1x];
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const at = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (at > 0 && at < end) return false;
      }
      if (Math.min(mi, mj) > end) return true;
      if (mi < mj) [i, mi] = [i + si, mi + ti];
      else [j, mj] = [j + sj, mj + tj];
    }
  };
  const STEP = 5;
  const count = Math.floor(path.len / STEP);
  const spots = Array.from({ length: count }, (_, k) => [-half + 1.6, 0, half - 1.6].map((d) => path.at(k * STEP, d)));
  const looks = (e, k) =>
    spots[((k % count) + count) % count].every((p) => free(e[0], e[1], e[2], p.x, p.y + 0.8, p.z, 0.9, false));
  const away = (e, k) => {
    const p = spots[((k % count) + count) % count][1];
    return Math.hypot(p.x - e[0], p.z - e[2]);
  };

  // widok z powietrza: czy przy większym pochyleniu nic nie zasłania auta; kierunek jak w grze, po obu stronach toru
  const airAt = (k, tilt) => {
    const s = k * 4 * STEP;
    const [a, b] = [path.at(s - 90, 0), path.at(s + 90, 0)];
    const along = Math.atan2(b.z - a.z, b.x - a.x);
    const p = path.at(s, 0);
    return [-1.15, -0.72].every((turn) => {
      const h = along + turn;
      const e = [
        p.x - Math.cos(h) * Math.sin(tilt) * 150,
        p.y + Math.cos(tilt) * 150,
        p.z - Math.sin(h) * Math.sin(tilt) * 150,
      ];
      return free(e[0], e[1], e[2], p.x, p.y + 0.8, p.z, 0.9, true);
    });
  };
  const air = Array.from({ length: Math.ceil(count / 4) }, (_, k) =>
    airAt(k, 0.98) ? 2 : airAt(k, 0.72) ? 1 : 0,
  ).join('');

  if (known) {
    let [bad, all] = [0, 0];
    const wrong = [];
    for (const [x, y, z, from, to] of known.side) {
      let hidden = 0;
      const last = to < from ? to + path.len : to;
      for (let k = Math.ceil(from / STEP); k * STEP <= last; k++) {
        all++;
        if (!looks([x, y, z], k)) hidden++;
      }
      bad += hidden;
      if (hidden) wrong.push(`${from}-${to} m: zasłonięte ${hidden * STEP} m`);
    }
    const lower = [...known.air].filter((v, k) => +v > +(air[k] ?? 0)).length;
    return { bad, all, wrong, lower, triangles: n };
  }

  // kandydaci za bandą, po obu stronach, na kilku wysokościach
  const found = [];
  for (let s = 0; s < path.len; s += 20)
    for (const q of [0, 1])
      for (const back of [1.6, 4, 9])
        for (const up of [2.2, 4.2, 7]) {
          const sign = q ? 1 : -1;
          const d = Math.max(path.BD[q][path.idx(s)[0]] + back, half + 5);
          if (d > 60) continue;
          const p = path.at(s, d * sign);
          if (path.near(p.x, p.z)[0] < half + 4) continue;
          const y = Math.max(p.y, path.GY ? path.GY(p.x, p.z) : p.y) + up;
          const e = [p.x, y, p.z];
          const k0 = Math.round(s / STEP);
          if (!looks(e, k0)) continue;
          // oko nie może tkwić w ścianie ani w gałęziach
          let clear = true;
          for (let t = 0; t < 12 && clear; t++) {
            const a = (t / 12) * 2 * Math.PI;
            clear = free(
              ...e,
              e[0] + Math.cos(a) * 1.3,
              e[1] + ((t % 3) - 1) * 0.7,
              e[2] + Math.sin(a) * 1.3,
              0,
              false,
            );
          }
          if (!clear) continue;
          let [a, b] = [k0, k0];
          while (k0 - a < 90 && away(e, a - 1) < 300 && looks(e, a - 1)) a--;
          while (b - k0 < 90 && away(e, b + 1) < 300 && looks(e, b + 1)) b++;
          if ((b - a) * STEP >= 80) found.push({ e, a, b, q, up, d });
        }
  // dookoła toru: następna kamera ma widzieć auto od miejsca, w którym poprzednia je traci, i jak najdłużej
  const side = [];
  let q = -1;
  let k = found.length ? Math.min(...found.map((c) => c.a + count * (c.a < 0 ? 1 : 0))) : 0;
  const start = k;
  while (k < start + count - 12) {
    let best = null;
    let most = 0;
    for (const c of found)
      for (const turn of [0, count]) {
        const [a, b] = [c.a + turn, Math.min(c.b + turn, start + count)];
        if (a > k || b - k < 14) continue;
        const long = Math.min(b - k, 96);
        const score = long + (c.q === q ? 6 : 0) + (c.up === 7 ? -5 : c.up > 4 ? 3 : 0) - Math.max(0, c.d - 26) * 0.4;
        if (score > most) [best, most] = [{ ...c, a: k, b: Math.min(b, k + 104) }, score];
      }
    if (!best) {
      k++;
      continue;
    }
    side.push([...best.e.map((v) => +v.toFixed(1)), (best.a % count) * STEP, (best.b % count) * STEP]);
    q = best.q;
    k = best.b;
  }
  return { side, air, triangles: n, candidates: found.length, length: path.len };
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const measure = async (id) => {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.addInitScript(() => localStorage.setItem('pitwall-jakosc', 'high'));
  await page.goto(`file://${root}dist-plik/index.html`);
  await page.waitForFunction(() => !!window.pitwall?.view, null, { timeout: 40000 });
  await page.evaluate((t) => window.pitwall.start({ track: t }), id);
  await page.waitForFunction(
    (t) => !window.pitwall.building && window.pitwall.view?.track.id === t && !!window.pitwall.view.path.BD,
    id,
    { polling: 100, timeout: 90000 },
  );
  const known = only ? CAMERAS[id] : null;
  const out = await page.evaluate(`(${survey})(${JSON.stringify(known ?? null)})`);
  await page.close();
  return [id, out];
};
// najwyżej dwa tory naraz: bez karty graficznej pięć budowanych jednocześnie nie mieści się w limicie czasu
const results = [];
for (let i = 0; i < ids.length; i += 2) results.push(...(await Promise.all(ids.slice(i, i + 2).map(measure))));
await browser.close();
const next = { ...CAMERAS };
for (const [id, out] of results) {
  if (only) {
    const part = ((100 * out.bad) / Math.max(1, out.all)).toFixed(1);
    console.log(`${id}: zasłonięte ${part}% drogi kamer z ziemi, za niski widok z powietrza w ${out.lower} miejscach`);
    for (const line of out.wrong) console.log(`   ${line}`);
    if (out.bad || out.lower) process.exitCode = 1;
    continue;
  }
  next[id] = { side: out.side, air: out.air };
  const seen = out.side.reduce((sum, [, , , a, b]) => sum + (b < a ? b + out.length - a : b - a), 0);
  console.log(
    `${id}: ${out.side.length} kamer, widać z nich ${Math.round((100 * seen) / out.length)}% okrążenia (kandydatów ${out.candidates}, trójkątów ${out.triangles})`,
  );
}
if (!only) {
  const head = readFileSync(FILE, 'utf8').split('export const CAMERAS')[0];
  const body = Object.entries(next)
    .map(
      ([id, { side, air }]) =>
        `  ${id}: {\n    side: [\n${side.map((c) => `      [${c.join(', ')}],\n`).join('')}    ],\n    air: '${air}',\n  },\n`,
    )
    .join('');
  writeFileSync(FILE, `${head}export const CAMERAS: Readonly<Record<string, TrackCameras>> = {\n${body}};\n`);
}
