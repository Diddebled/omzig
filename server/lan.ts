import { networkInterfaces } from "node:os";

/** IPv4 addresses other devices on the network can reach this computer at. */
export function lanAddresses(): string[] {
  const found: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && !entry.internal) found.push(entry.address);
    }
  }
  // Home routers hand out 192.168.x.x and 10.x.x.x; prefer those over VPN or link-local ranges.
  const rank = (ip: string) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : ip.startsWith("169.254.") ? 3 : 2);
  return found.sort((a, b) => rank(a) - rank(b));
}
