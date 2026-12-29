/**
 * Obrócone auto przy bandzie. Symulacja zna środek auta, a obraz musi zmieścić całe nadwozie, na torze z góry
 * jeszcze powiększone, więc odsuwa je od bandy o brakujący kawałek. Tylko obraz: na wyścig nie ma to wpływu.
 */
import { halfAcross } from '../sim/trouble.ts';
import { openAt, wallFace, type Track } from '../sim/track.ts';

/** Tyle miejsca zostaje między nadwoziem a bandą (m). */
const GAP = 0.08;

/** Położenie w poprzek toru, przy którym nadwozie obrócone o yaw i powiększone scale razy nie wchodzi w bandę. */
export function clearOfWall(
  track: Track,
  { distance, lateral, yaw }: { readonly distance: number; readonly lateral: number; readonly yaw: number },
  scale: number,
): number {
  const side = lateral < 0 ? -1 : 1;
  if (openAt(track, distance, side)) return lateral;
  const limit = wallFace(track, distance, side) - GAP - halfAcross(yaw) * scale;
  const over = Math.abs(lateral) - limit;
  if (over <= 0) return lateral;
  // zaraz po utracie panowania auto jedzie jeszcze prawie prosto, więc obraz przesuwa się płynnie
  const share = Math.min(1, Math.abs(yaw) / 0.4);
  return side * (Math.abs(lateral) - over * share);
}
