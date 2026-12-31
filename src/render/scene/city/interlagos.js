/* Ustawienia wyglądu Interlagos. Tor stały w środku São Paulo: czerwona ziemia, jasna trawa, dwa jeziora w niecce
   i gęste domy za ogrodzeniem. Bandy i boksy wynikają z symulacji, reszta otoczenia z danych zbudowanych z tory/interlagos. */
export const INTERLAGOS_META = {
  theme: 'day',
  open: true,
  off: 0,
  kerb: ['#2f8f4a', '#f2d43c'],
  kerb2: '#8b8d86',
  width: 11.8,
  pitWall: 3.1,
  /* aleja biegnie bokiem zbocza, więc bez tego przechylałaby się razem z nim */
  flatLane: true,
  /* nitki w środku toru leżą na różnych wysokościach, więc teren i bandy między nimi są gęstsze */
  steep: true,
  con: 0.08,
  crown: ['#5b7a38', '#4a6a30', '#6f8a45', '#7d8f4c'],
};
