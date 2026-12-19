// Addresses other devices can open the dashboard on, best first.
import os from "node:os";

/** Tailscale gives each device a 100.64.0.0/10 address on an adapter named "Tailscale". The name check keeps out
 *  a PC plugged straight into an ISP modem with a carrier-grade NAT address from the same range. */
export const isTailscale = (a) => {
  const [o1, o2] = a.address.split(".").map(Number);
  return o1 === 100 && o2 >= 64 && o2 <= 127 && /tailscale/i.test(a.name);
};

// Private ranges, home-LAN style first (192.168 > 10 > 172.16/12); physical adapters before virtual ones.
// Tailscale comes last: the first address is the one shown at the top and copied from the tray.
export function lanRank(a) {
  if (isTailscale(a)) return 10;
  const [o1, o2] = a.address.split(".").map(Number);
  const range = o1 === 192 && o2 === 168 ? 0 : o1 === 10 ? 1 : o1 === 172 && o2 >= 16 && o2 <= 31 ? 2 : -1;
  if (range < 0) return -1;
  return range * 2 + (/wi-?fi|wlan|ethernet|eth\d|en\d/i.test(a.name) ? 0 : 1);
}

/** @param interfaces  os.networkInterfaces() shape; injectable for tests */
export function lanAddresses(port, interfaces = os.networkInterfaces()) {
  return Object.entries(interfaces)
    .flatMap(([name, list]) => (list ?? []).map((a) => ({ name, ...a })))
    .filter((a) => a.family === "IPv4" && !a.internal && lanRank(a) >= 0)
    .sort((a, b) => lanRank(a) - lanRank(b))
    .map((a) => ({ name: a.name, address: a.address, url: `http://${a.address}:${port}`, kind: isTailscale(a) ? "tailscale" : "lan" }));
}
