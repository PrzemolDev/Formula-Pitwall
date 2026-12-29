/** Ziarno losów nowego wyścigu. Losowość jest poza symulacją: wyścig dostaje gotową liczbę i zapisuje ją w ustawieniach. */
export const newSeed = (): number => Math.floor(Math.random() * 4294967296);
