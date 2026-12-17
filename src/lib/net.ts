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
