/** Ekrany menu. Nazwa ekranu stoi w adresie po znaku #, więc działa przycisk Wstecz przeglądarki i telefonu. */
export const ROUTES = [
  'menu',
  'link',
  'pokoj',
  'lobby',
  'gp',
  'start',
  'garaz',
  'sezon',
  'weekend',
  'ustawienia',
  'wyniki',
] as const;
export type Route = (typeof ROUTES)[number];

export const routeOf = (hash: string): Route | null => ROUTES.find((r) => hash === `#${r}`) ?? null;

/** Ekrany, które mają sens tylko w pokoju. */
const IN_ROOM: ReadonlySet<Route> = new Set(['link', 'lobby']);
export const allowed = (route: Route, inRoom: boolean): Route => (IN_ROOM.has(route) && !inRoom ? 'pokoj' : route);
