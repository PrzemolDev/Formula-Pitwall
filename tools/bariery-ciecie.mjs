/** Przecinanie narysowanego otoczenia na wysokości nadwozia. Pierwsza funkcja działa na stronie gry. */
export const EVERY = 2;

export function solidAround() {
  const { view } = window.pitwall;
  const { path, world } = view;
  const { N, ds, X, Z, Y, TX, TZ } = path;
  const FAR = 45;
  const LEVELS = [0.35, 0.7];
  // siatka 16 m do szybkiego szukania najbliższych próbek toru
  const cell = 16;
  const key = (x, z) => Math.floor(x / cell) * 100003 + Math.floor(z / cell);
  const near = new Map();
  for (let i = 0; i < N; i++)
    for (let a = -3; a <= 3; a++)
      for (let b = -3; b <= 3; b++) {
        const k = key(X[i] + a * cell, Z[i] + b * cell);
        if (!near.has(k)) near.set(k, []);
        near.get(k).push(i);
      }
  // Na zboczu banda stoi wyżej albo niżej niż jezdnia, więc drugie cięcie idzie nad ziemią pod nią, osobno z każdej strony.
  const PLANES = [
    ...LEVELS.map((h) => ({ sides: [0, 1], at: (i) => Y[i] + h })),
    ...(path.BG ? [0, 1].flatMap((q) => LEVELS.map((h) => ({ sides: [q], at: (i) => path.BG[q][i] + h }))) : []),
  ];
  const hits = PLANES.map(() => [new Float32Array(N).fill(FAR), new Float32Array(N).fill(FAR)]);
  const V = view.camera.position.constructor;
  const p = [new V(), new V(), new V()];
  const cut = (i, level) => {
    // przecięcie trójkąta z poziomą płaszczyzną na danej wysokości nad jezdnią w miejscu i
    const h = PLANES[level].at(i);
    const out = [];
    for (let k = 0; k < 3; k++) {
      const a = p[k];
      const b = p[(k + 1) % 3];
      if (a.y > h === b.y > h) continue;
      const t = (h - a.y) / (b.y - a.y);
      out.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]);
    }
    if (out.length !== 2) return;
    // a potem z prostą prostopadłą do toru
    const local = out.map(([x, z]) => {
      const dx = x - X[i];
      const dz = z - Z[i];
      return [dx * TX[i] + dz * TZ[i], dz * TX[i] - dx * TZ[i]];
    });
    const [[s0, d0], [s1, d1]] = local;
    if (Math.min(s0, s1) > 0.01 || Math.max(s0, s1) < -0.01) return;
    const t = Math.abs(s1 - s0) < 1e-6 ? 0 : Math.min(1, Math.max(0, -s0 / (s1 - s0)));
    for (const d of Math.abs(s1 - s0) < 1e-6 ? [d0, d1] : [d0 + (d1 - d0) * t]) {
      const side = d < 0 ? 0 : 1;
      if (Math.abs(d) < 3 || !PLANES[level].sides.includes(side)) continue;
      if (Math.abs(d) < hits[level][side][i]) hits[level][side][i] = Math.abs(d);
    }
  };
  world.G.updateMatrixWorld(true);
  world.G.traverse((m) => {
    if (!m.isMesh || !m.visible || m.isInstancedMesh) return;
    const { position } = m.geometry.attributes;
    const index = m.geometry.index;
    const count = index ? index.count : position.count;
    for (let k = 0; k + 2 < count; k += 3) {
      for (let c = 0; c < 3; c++)
        p[c].fromBufferAttribute(position, index ? index.getX(k + c) : k + c).applyMatrix4(m.matrixWorld);
      const ux = p[1].x - p[0].x, uy = p[1].y - p[0].y, uz = p[1].z - p[0].z; // prettier-ignore
      const wx = p[2].x - p[0].x, wy = p[2].y - p[0].y, wz = p[2].z - p[0].z; // prettier-ignore
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; // prettier-ignore
      const size = Math.hypot(nx, ny, nz);
      // tylko powierzchnie prawie pionowe: trawa i skarpy to nie banda
      if (size < 1e-6 || Math.abs(ny) > size * 0.5) continue;
      const seen = new Set();
      const long = Math.max(Math.hypot(ux, uz), Math.hypot(wx, wz), Math.hypot(ux - wx, uz - wz));
      const steps = Math.max(1, Math.ceil(long / cell));
      for (let a = 0; a <= steps; a++)
        for (const [q, r] of [
          [0, 1],
          [1, 2],
          [2, 0],
        ]) {
          // prettier-ignore
          const x = p[q].x + ((p[r].x - p[q].x) * a) / steps;
          const z = p[q].z + ((p[r].z - p[q].z) * a) / steps;
          for (const i of near.get(key(x, z)) ?? []) seen.add(i);
        }
      for (const i of seen) {
        // trójkąt musi przecinać prostą prostopadłą do toru w tym miejscu
        let lo = Infinity;
        let hi = -Infinity;
        for (const { x, z } of p) {
          const s = (x - X[i]) * TX[i] + (z - Z[i]) * TZ[i];
          if (s < lo) lo = s;
          if (s > hi) hi = s;
        }
        if (lo > 0.01 || hi < -0.01) continue;
        PLANES.forEach((_, level) => cut(i, level));
      }
    }
  });
  // liczy się to, co stoi na obu wysokościach, i co ciągnie się dłużej niż pojedynczy słupek
  // Gdzie nic nie narysowano (wjazd do alei, wnętrze ciasnego łuku), zostaje miejsce, dalej niż które auto nie pojedzie,
  // ale nie ma się tam od czego odbić. Taka wartość jest ujemna.
  return [0, 1].map((side) => {
    const edge = path.BD[side];
    const pair = (k, i) => Math.max(hits[k][side][i], hits[k + 1][side][i]);
    const both = Array.from({ length: N }, (_, i) =>
      path.BG ? Math.min(pair(0, i), pair(2 + side * 2, i)) : pair(0, i),
    );
    const steady = both.map((d, i) => {
      const around = [-2, -1, 0, 1, 2].map((o) => both[(i + o + N) % N]);
      const alike = around.filter((o) => Math.abs(o - d) < 1.5).length;
      // banda pod skosem odsuwa się od toru z każdą próbką mniej więcej o tyle samo, a słupek wyskakuje pojedynczo
      const slanted = [1, -1].some((o) => {
        const next = around[2 + o] - d;
        return Math.abs(next) < 1.5 + 1.2 * ds && Math.abs(around[2 + 2 * o] - around[2 + o] - next) < 1;
      });
      if (alike >= 3 || slanted) return d;
      return around.sort((a, b) => a - b)[2];
    });
    // banda z prostych odcinków odbiega od linii łuku o kilkadziesiąt centymetrów: to nadal ta sama banda
    // na zboczu odchodzi od toru na ukos długimi odcinkami, więc wolno jej tam sięgać tak daleko jak linia w okolicy
    const far = (i) => Math.max(...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((o) => edge[(i + o + N) % N]));
    const wall = steady.map((d, i) => {
      if (d <= edge[i] + 0.7) return Math.min(d, edge[i]);
      return path.cfg.slopes && d <= far(i) + 0.4 ? edge[i] : -edge[i];
    });
    if (!path.cfg.slopes && !path.cfg.mapped) return wall;
    // przerwa krótsza niż 15 m, za którą stoi narysowana ściana, to nie wjazd: linia bandy tylko ścina tam róg
    const run = (i, o) => {
      let n = 0;
      while (n < 7 && wall[(i + o * (n + 1) + N) % N] < 0) n++;
      return n;
    };
    return wall.map((d, i) => (d < 0 && steady[i] < FAR && (run(i, 1) + run(i, -1) + 1) * ds < 15 ? -d : d));
  });
}

/** Najmniejsza odległość w okolicy każdego odcinka, w decymetrach. Ujemna: bandy tam nie ma. */
export const cells = (side) =>
  Array.from({ length: Math.ceil(side.length / EVERY) }, (_, k) => {
    let least = Infinity;
    for (let i = (k - 1) * EVERY; i <= (k + 1) * EVERY; i++) {
      const d = side[(i + side.length) % side.length];
      if (Math.abs(d) < Math.abs(least)) least = d;
    }
    return Math.sign(least) * Math.floor(Math.abs(least) * 10 + 1e-6);
  });
