const PATHS = {
  car: 'M12 3v18M8 4h8M9 9h6v7H9zM8 20h8M5 6v3M19 6v3M5 14v4M19 14v4M5 7.5h5M14 7.5h5M5 16h4M15 16h4',
  map: 'M6 19c-3-1-3-5-1-7l5-6c1-2 4-2 5 0s4 1 5 3-1 4-3 4-3 2-3 4-4 3-8 2z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  pause: 'M8 5v14M16 5v14',
  play: 'M8 5l11 7-11 7z',
  film: 'M3 8h12v9H3zM15 11l6-3v9l-6-3',
  back: 'M9 6l-5 5 5 5M4 11h10a6 6 0 0 1 6 6v2',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  muted: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  close: 'M6 6l12 12M18 6L6 18',
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
