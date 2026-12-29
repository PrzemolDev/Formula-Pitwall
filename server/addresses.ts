/** Adresy IPv4 tego komputera i wskazówka, który z nich należy do tunelu. */
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';

export interface Address {
  readonly name: string;
  readonly address: string;
  /** Wygląda na tunel, na przykład WireGuard. To tylko podpowiedź, decyduje gospodarz. */
  readonly tunnel: boolean;
}

export function addresses(all: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): Address[] {
  const found = Object.entries(all).flatMap(([name, list]) =>
    (list ?? [])
      // 169.254.x.x dostaje karta bez sieci, więc nikt się przez nią nie połączy
      .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
      .map((i) => ({
        name,
        address: i.address,
        // karta tunelu nie ma adresu sprzętowego
        tunnel: /^00(:00)+$/.test(i.mac) || /wire ?guard|^wg|tunel|tunnel/i.test(name),
      })),
  );
  return found.sort((a, b) => Number(b.tunnel) - Number(a.tunnel));
}
