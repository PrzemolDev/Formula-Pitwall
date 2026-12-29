/**
 * Szuka wszystkiego, co wchodzi nad jezdnię albo nad aleję serwisową: band, budynków, trybun, terenu, drzew, znaków,
 * paneli i telebimów. Sprawdza narysowaną scenę, a nie dane, więc widzi dokładnie to, co gracz. Porównuje też wysokość,
 * na której jadą auta, z wysokością narysowanej nawierzchni. Uruchom po dodaniu toru i po każdej zmianie otoczenia:
 *
 *   npm run build:plik && npm run czysty-tor [-- spielberg monaco]
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const { TRACKS } = await import('../src/sim/track.ts');
const wanted = process.argv.slice(2);
const ids = TRACKS.map((t) => t.id).filter((id) => !wanted.length || wanted.includes(id));

/** Działa na stronie gry. Zwraca listę miejsc: co, gdzie i jak wysoko. */
function intrusions() {
  const { view } = window.pitwall;
  const { path, track, lane, world, trackside } = view;
  const half = track.halfWidth;
  const LOW = 0.25; // tyle wystają farba, tarki i krawędzie
  const HIGH = 3; // wyżej auto i jego antena się mieszczą
  const BOOM = 2.5; // a nad stanowiskiem wisi na wysięgniku światło, które zwalnia auto
  const C = 4;
  const key = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
  const cells = new Map();
  const put = (x, z, y, at) => {
    const k = key(x, z);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push([x, z, y, at]);
  };
  // gęste punkty na jezdni i w alei; at: metry toru albo ujemne metry alei
  const STEP = 1.25;
  for (let s = 0; s < path.len; s += STEP)
    for (let d = -half + 0.15; d <= half - 0.14; d += (2 * half - 0.3) / 12) {
      const p = path.at(s, d);
      put(p.x, p.z, p.y, s);
    }
  const drive = 1.9; // pół auta i luz: tędy jadą auta w alei
  if (lane) {
    const first = lane.stalls[0] - 14;
    const last = lane.stalls.at(-1) + 14;
    for (let u = 0; u < lane.n; u++) {
      const toStalls = u > first && u < last ? 5.6 : drive;
      for (let w = -drive; w <= toStalls; w += 0.45) {
        const off = w * lane.garages;
        const x = lane.x[u] - lane.tz[u] * off;
        const z = lane.z[u] + lane.tx[u] * off;
        const [axis, stall] = path.LY ?? [];
        const y = axis ? axis[u] + (stall[u] - axis[u]) * Math.min(1, Math.max(0, w / 5.4)) : path.at(lane.s[u]).y;
        put(x, z, y, -u - 1);
      }
    }
  }
  // pobocze między jezdnią a bandą: nie może tam stać budynek, trybuna ani drzewo
  const SIDES = [1e6, 2e6];
  for (let s = 0; s < path.len; s += 2)
    for (const q of [0, 1]) {
      const sign = q ? 1 : -1;
      const rel = s > path.len / 2 ? s - path.len : s;
      if (lane && lane.side === sign && rel > lane.s[0] - 10 && rel < lane.s[lane.n - 1] + 10) continue;
      for (let d = half + 2.5; d < path.BD[q][path.idx(s)[0]] - 0.6; d += 1) {
        const p = path.at(s, d * sign);
        // w czubku ciasnego zakrętu to miejsce należy już do sąsiedniej nitki i jej bandy
        if (path.near(p.x, p.z)[0] < d - 0.3 || path.EXT[q][path.idx(s)[0]] < d) continue;
        put(p.x, p.z, path.GY ? path.GY(p.x, p.z) : p.y, SIDES[q] + s);
      }
    }
  const found = new Map();
  const mark = (name, at, h) => {
    // znaki i panele stoją na poboczu celowo, a to, co niższe od bandy z podstawą, jest samą bandą
    if (at >= SIDES[0] && (name.startsWith('przy torze') || h < 1.5)) return;
    if (!found.has(name)) found.set(name, new Map());
    const m = found.get(name);
    const k = Math.round(at);
    m.set(k, Math.max(m.get(k) ?? 0, h));
  };
  const top = new Map();
  const V = view.camera.position.constructor;
  const [A, B, D] = [new V(), new V(), new V()];
  const triangle = (name, surface) => {
    const x0 = Math.min(A.x, B.x, D.x);
    const x1 = Math.max(A.x, B.x, D.x);
    const z0 = Math.min(A.z, B.z, D.z);
    const z1 = Math.max(A.z, B.z, D.z);
    if ((x1 - x0) * (z1 - z0) > 4e5) return;
    const den = (B.z - D.z) * (A.x - D.x) + (D.x - B.x) * (A.z - D.z);
    if (Math.abs(den) > 1e-6)
      for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++)
        for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++)
          for (const p of cells.get(a * 100003 + b) ?? []) {
            const [x, z, y, at] = p;
            const u = ((B.z - D.z) * (x - D.x) + (D.x - B.x) * (z - D.z)) / den;
            const w = ((D.z - A.z) * (x - D.x) + (A.x - D.x) * (z - D.z)) / den;
            if (u < 0 || w < 0 || u + w > 1) continue;
            const h = u * A.y + w * B.y + (1 - u - w) * D.y - y;
            if (surface) {
              if (at >= SIDES[0]) continue;
              if (Math.abs(h) < 4) top.set(p, Math.max(top.get(p) ?? -9, h));
            } else if (h > LOW && h < (at < 0 ? BOOM : HIGH)) mark(name, at, h);
          }
    if (surface) return;
    // ściany i cienkie słupki: punkty wzdłuż krawędzi
    for (const [p, q] of [
      [A, B],
      [B, D],
      [D, A],
    ]) {
      // prettier-ignore
      const L = p.distanceTo(q);
      if (L > 400) continue;
      const n = Math.ceil(L / 0.5);
      for (let e = 0; e <= n; e++) {
        const x = p.x + ((q.x - p.x) * e) / n;
        const z = p.z + ((q.z - p.z) * e) / n;
        const near = cells.get(key(x, z));
        if (!near) continue;
        const y = p.y + ((q.y - p.y) * e) / n;
        for (const c of near)
          if (Math.abs(c[0] - x) < 0.4 && Math.abs(c[1] - z) < 0.4) {
            const h = y - c[2];
            if (h > LOW && h < (c[3] < 0 ? BOOM : HIGH)) mark(name, c[3], h);
          }
      }
    }
  };
  let number = 0;
  const M = view.camera.matrixWorld.constructor;
  const scan = (group, label) => {
    group.updateMatrixWorld(true);
    group.traverse((m) => {
      if (!m.isMesh || !m.visible || m === world.line) return;
      // poświata lampy to światło, a nie przedmiot
      if (m.material.blending === 2) return;
      const { position } = m.geometry.attributes;
      if (!position || position.count < 3) return;
      const index = m.geometry.index;
      const count = Math.min(index ? index.count : position.count, m.geometry.drawRange.count);
      const name = `${label} ${number++}${m.isInstancedMesh ? ' (powielane)' : ''}, ${position.count} punktów`;
      // jezdnia ma kolejność rysowania 3, aleja 4, płyta przed garażami 5
      const surface = label === 'otoczenie' && m.renderOrder >= 3 && m.renderOrder <= 5;
      const all = m.isInstancedMesh ? m.count : 1;
      const own = new M();
      for (let i = 0; i < all; i++) {
        const world4 = m.matrixWorld.clone();
        if (m.isInstancedMesh) {
          m.getMatrixAt(i, own);
          world4.multiply(own);
          const e = world4.elements;
          let close = false;
          for (let a = -3; a <= 3 && !close; a++)
            for (let b = -3; b <= 3 && !close; b++) close = cells.has(key(e[12] + a * C, e[14] + b * C));
          if (!close) continue;
        }
        for (let k = 0; k + 2 < count; k += 3) {
          const at = (c) => (index ? index.getX(k + c) : k + c);
          A.fromBufferAttribute(position, at(0)).applyMatrix4(world4);
          B.fromBufferAttribute(position, at(1)).applyMatrix4(world4);
          D.fromBufferAttribute(position, at(2)).applyMatrix4(world4);
          triangle(name, surface);
        }
      }
    });
  };
  scan(world.G, 'otoczenie');
  scan(trackside.group, 'przy torze');
  const groups = (list) => {
    const out = [];
    for (const [at, h] of [...list].sort((a, b) => a[0] - b[0])) {
      const last = out.at(-1);
      if (last && at - last[1] <= 6) [last[1], last[2]] = [at, Math.max(last[2], h)];
      else out.push([at, at, h]);
    }
    return out;
  };
  const say = (list, sign) =>
    groups(list.map(([at, h]) => [sign < 0 ? -at - 1 : at, h]))
      .map(([a, b, h]) => `${a}-${b} m (${h.toFixed(2)} m)`)
      .slice(0, 12)
      .join(', ');
  const lines = [];
  for (const [name, list] of found) {
    const road = [...list].filter(([at]) => at >= 0 && at < SIDES[0]);
    const pit = [...list].filter(([at]) => at < 0);
    SIDES.forEach((from, q) => {
      const verge = [...list].filter(([at]) => at >= from && at < from + 1e6).map(([at, h]) => [at - from, h]);
      if (verge.length) lines.push(`przed bandą, ${q ? 'prawa' : 'lewa'}: ${name}: ${say(verge, 1)}`);
    });
    if (road.length) lines.push(`nad jezdnią: ${name}: ${say(road, 1)}`);
    if (pit.length) lines.push(`nad aleją: ${name}: ${say(pit, -1)}`);
  }
  // auta jadą na wysokości nitki toru; nawierzchnia pod nimi ma być na tym samym poziomie
  const off = { road: [], pit: [] };
  for (const [[, , , at], h] of top)
    if (Math.abs(h) > 0.25) off[at < 0 ? 'pit' : 'road'].push([Math.round(at), Math.abs(h)]);
  if (off.road.length) lines.push(`jezdnia na innej wysokości niż auta: ${say(off.road, 1)}`);
  if (off.pit.length) lines.push(`aleja na innej wysokości niż auta: ${say(off.pit, -1)}`);
  return { lines, points: [...cells.values()].reduce((n, c) => n + c.length, 0) };
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const check = async (id) => {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.addInitScript(() => localStorage.setItem('pitwall-jakosc', 'low'));
  await page.goto(`file://${root}dist-plik/index.html`);
  await page.waitForFunction(() => !!window.pitwall?.view, null, { timeout: 40000 });
  await page.evaluate((t) => window.pitwall.start({ track: t }), id);
  await page.waitForFunction(
    (t) => !window.pitwall.building && window.pitwall.view?.track.id === t && !!window.pitwall.view.path.BD,
    id,
    { polling: 100 },
  );
  const { lines, points } = await page.evaluate(`(${intrusions})()`);
  console.log(`${id}: ${lines.length ? 'ŹLE' : 'czysto'}, sprawdzono ${points} punktów jezdni i alei`);
  for (const line of lines) console.log(`   ${line}`);
  if (lines.length) process.exitCode = 1;
  await page.close();
};
for (const id of ids) await check(id);
await browser.close();
