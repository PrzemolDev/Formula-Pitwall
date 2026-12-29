/* Ustawienia wyglądu toru Spielberg: tarki, aleja serwisowa, budynek boksów. Tor leży na zboczu, a nie na ulicach. */
export const SPIELBERG_META = {
  theme: 'day',
  pit: {
    side: 1,
    in: -600,
    out: 430,
    E: [
      [-560, 12.5],
      [-508, 26.5],
      [-450, 43.5],
      [-375, 27.5],
      [-293, 15.5],
    ],
    X: [
      [200, 14.5],
      [300, 14.5],
      [335, 18.5],
      [385, 12.5],
    ],
    src: 'mapa',
    face: { d: 22.5, s0: -160, s1: 135, lane: 12.9 },
  },
  /* gra liczy okrążenia na linii startu, więc tam jest też szachownica (naprawdę meta leży 126 m wcześniej) */
  off: 0,
  kerb: ['#d63a2a', '#f2eee4'],
  kerb2: '#8c8f94',
  width: 12,
  con: 0.8,
  /* bandy przytulone do trybun i aleja wygładzona na zboczu */
  snug: true,
};
