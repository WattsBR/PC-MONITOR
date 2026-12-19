import { Bluetooth, EthernetPort, Network, Smartphone, Wifi, type LucideIcon } from "lucide-react";
import type { NetAdapter, Snapshot, Tick } from "@/types";

export const netTypeLabel: Record<NetAdapter["type"], string> = {
  wifi: "Wi-Fi", ethernet: "Ethernet (cabo)", bluetooth: "Bluetooth", mobile: "Rede móvel", virtual: "Virtual / VPN", other: "Outro",
};

export const netTypeIcon: Record<NetAdapter["type"], LucideIcon> = {
  wifi: Wifi, ethernet: EthernetPort, bluetooth: Bluetooth, mobile: Smartphone, virtual: Network, other: Network,
};

/** The adapter that carries the PC's traffic: a connected physical one with a gateway, preferring the LAN address the server publishes. */
export function primaryAdapter(t: Tick, lan: Snapshot["lan"]): NetAdapter | undefined {
  const all = t.adapters ?? [];
  const up = all.filter((a) => a.up && a.ipv4.length);
  const rank = (a: NetAdapter) =>
    (a.gateway.length ? 4 : 0) + (a.type !== "virtual" ? 2 : 0) + (lan.some((l) => a.ipv4.includes(l.address)) ? 1 : 0);
  return [...up].sort((a, b) => rank(b) - rank(a))[0];
}

export function linkSpeed(bps: number) {
  if (!bps) return "—";
  return bps >= 1e9 ? `${(bps / 1e9).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} Gb/s` : `${Math.round(bps / 1e6)} Mb/s`;
}

export function wifiSummary(w: NonNullable<NetAdapter["wifi"]>) {
  return [w.ssid, w.band, w.radio, w.signal != null && `sinal ${w.signal}%`].filter(Boolean).join(" · ");
}

/**
 * Endereço que a janela de pareamento mostra primeiro: o do Tailscale, quando o PC tem, porque funciona em casa e
 * na rua e um pareamento só serve para os dois. Sem Tailscale, o primeiro da lista (a rede de casa).
 */
export function defaultPairIndex(lan: { kind?: "lan" | "tailscale" | "tailscale-https" }[]) {
  // O endereço seguro (https://…ts.net) antes do IP do Tailscale: sem porta, com cadeado e vira app no iPhone.
  for (const kind of ["tailscale-https", "tailscale"] as const) {
    const i = lan.findIndex((a) => a.kind === kind);
    if (i >= 0) return i;
  }
  return 0;
}

/**
 * Por onde um aparelho pareado chega: os endereços do Tailscale são 100.64.0.0/10. Um aparelho com endereço de
 * loopback (127.x, ::1) foi pareado pelo Tailscale Serve antes da 1.7.0, que ainda não lia o endereço real.
 */
export function deviceVia(ip: string): "tailscale" | "lan" {
  const v4 = ip.replace(/^::ffff:/, "");
  if (v4 === "::1") return "tailscale";
  const [o1, o2] = v4.split(".").map(Number);
  return (o1 === 100 && o2 >= 64 && o2 <= 127) || o1 === 127 ? "tailscale" : "lan";
}
