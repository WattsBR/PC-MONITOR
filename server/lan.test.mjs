import { describe, expect, test } from "vitest";
import { lanAddresses } from "./lan.mjs";

const v4 = (address, internal = false) => ({ address, family: "IPv4", internal, netmask: "255.255.255.0" });

describe("addresses offered to other devices", () => {
  test("home LAN first, then other private ranges, then Tailscale; physical adapters before virtual ones", () => {
    const list = lanAddresses(5050, {
      Tailscale: [v4("100.93.81.103")],
      "vEthernet (WSL)": [v4("172.20.48.1")],
      "Wi-Fi": [v4("10.0.0.20")],
      "VirtualBox Host-Only": [v4("192.168.56.1")],
      Ethernet: [v4("192.168.0.111")],
    });
    expect(list.map((a) => `${a.name}=${a.kind}`)).toEqual([
      "Ethernet=lan", "VirtualBox Host-Only=lan", "Wi-Fi=lan", "vEthernet (WSL)=lan", "Tailscale=tailscale",
    ]);
    expect(list[0].url).toBe("http://192.168.0.111:5050");
  });

  test("loopback, link-local, public, IPv6 and 172 outside /12 are left out", () => {
    const list = lanAddresses(5050, {
      "Loopback Pseudo-Interface 1": [v4("127.0.0.1", true)],
      "Conexão Local* 1": [v4("169.254.154.192")],
      Modem: [v4("187.127.61.222")],
      Other: [v4("172.32.0.5"), { address: "fe80::1", family: "IPv6", internal: false }],
    });
    expect(list).toEqual([]);
  });

  test("a CGNAT 100.x address only counts on an adapter named Tailscale (not an ISP modem)", () => {
    expect(lanAddresses(5050, { Ethernet: [v4("100.70.1.2")] })).toEqual([]);
    expect(lanAddresses(5050, { Tailscale: [v4("100.128.0.1")] })).toEqual([]); // outside 100.64.0.0/10
    expect(lanAddresses(5050, { Tailscale: [v4("100.64.0.1")] })[0].kind).toBe("tailscale");
  });

  test("empty or missing adapter lists", () => {
    expect(lanAddresses(5050, { Ethernet: undefined })).toEqual([]);
    expect(lanAddresses(5050, {})).toEqual([]);
  });
});
