import { expect, test } from "vitest";
import { defaultPairIndex, deviceVia, primaryAdapter, wifiSummary } from "@/lib/net";
import type { NetAdapter, Snapshot, Tick } from "@/types";

const adapter = (o: Partial<NetAdapter>): NetAdapter => ({
  name: "x", description: "", type: "ethernet", up: true, speed: 1e9, mac: null, pdh: "",
  ipv4: [], prefix: 24, gateway: [], dns: [], dhcp: true, wifi: null, ...o,
});
const tick = (adapters: NetAdapter[]) => ({ adapters }) as unknown as Tick;
const lan = (address: string): Snapshot["lan"] => [{ name: "", address, url: `http://${address}:5050`, kind: "lan" }];

const ethernet = adapter({ name: "Ethernet", type: "ethernet", ipv4: ["192.168.0.111"], gateway: ["192.168.0.1"] });
const tailscale = adapter({ name: "Tailscale", type: "virtual", ipv4: ["100.93.81.103"], prefix: 32 });
const wsl = adapter({ name: "vEthernet (WSL)", type: "virtual", ipv4: ["172.20.48.1"] });
const wifiDown = adapter({ name: "Wi-Fi", type: "wifi", up: false, ipv4: ["169.254.245.125"] });

test("the adapter with a gateway carries the traffic, not VPNs or virtual switches", () => {
  expect(primaryAdapter(tick([tailscale, wsl, wifiDown, ethernet]), lan("192.168.0.111"))?.name).toBe("Ethernet");
});

test("adapters that are down or without IPv4 are ignored", () => {
  expect(primaryAdapter(tick([wifiDown, adapter({ name: "Bluetooth", type: "bluetooth", ipv4: [] })]), [])).toBeUndefined();
});

test("without a gateway anywhere, a physical adapter still wins over a virtual one", () => {
  const cable = adapter({ name: "Ethernet 2", ipv4: ["10.0.0.5"] });
  expect(primaryAdapter(tick([wsl, cable]), [])?.name).toBe("Ethernet 2");
});

test("older agents without adapter details", () => {
  expect(primaryAdapter({} as Tick, [])).toBeUndefined();
});

test("Wi-Fi summary skips what the driver did not report", () => {
  expect(wifiSummary({ ssid: "redemesh2", band: "5 GHz", radio: "802.11ax", signal: 88 })).toBe("redemesh2 · 5 GHz · 802.11ax · sinal 88%");
  expect(wifiSummary({ ssid: "casa" })).toBe("casa");
});

test("pairing opens on the Tailscale address when the PC has one", () => {
  expect(defaultPairIndex([{ kind: "lan" }, { kind: "tailscale" }])).toBe(1);
  expect(defaultPairIndex([{ kind: "tailscale-https" }, { kind: "lan" }, { kind: "tailscale" }])).toBe(0);
  expect(defaultPairIndex([{ kind: "lan" }, { kind: "tailscale" }, { kind: "tailscale-https" }])).toBe(2);
  expect(defaultPairIndex([{ kind: "lan" }, { kind: "lan" }])).toBe(0);
  expect(defaultPairIndex([{}])).toBe(0);
  expect(defaultPairIndex([])).toBe(0);
});

test("paired devices are told apart by how they reach the PC", () => {
  expect(deviceVia("100.111.117.35")).toBe("tailscale");
  expect(deviceVia("::ffff:100.64.0.1")).toBe("tailscale");
  expect(deviceVia("100.128.0.1")).toBe("lan");
  expect(deviceVia("192.168.0.106")).toBe("lan");
  expect(deviceVia("::ffff:192.168.0.106")).toBe("lan");
  expect(deviceVia("127.0.0.1")).toBe("tailscale"); // paired through Tailscale Serve before 1.7.0
});
