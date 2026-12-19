import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const nf = (d: number) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

export const num = (n: number | null | undefined, digits = 0) => (n == null || Number.isNaN(n) ? "—" : nf(digits).format(n));

export function bytes(n: number | null | undefined, digits = 1) {
  if (n == null) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (Math.abs(n) >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${num(n, i < 2 ? 0 : digits)} ${u[i]}`;
}

export const rate = (n: number | null | undefined) => (n == null ? "—" : `${bytes(n)}/s`);

export function bits(n: number | null | undefined) {
  if (n == null) return "—";
  const b = n * 8;
  if (b >= 1e9) return `${num(b / 1e9, 2)} Gb/s`;
  if (b >= 1e6) return `${num(b / 1e6, 1)} Mb/s`;
  return `${num(b / 1e3, 0)} kb/s`;
}

export function duration(sec: number | null | undefined) {
  if (sec == null || !Number.isFinite(sec)) return "—";
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m`;
}

/** "PC Monitor 1.5.0 · 19/12/2026" a partir da versão e de uma data AAAA-MM-DD; sem fuso, para não mudar o dia. */
export function versionLabel(version: string | null | undefined, isoDate: string | null | undefined) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate ?? "");
  return [`PC Monitor ${version || "?"}`, m && `${m[3]}/${m[2]}/${m[1]}`].filter(Boolean).join(" · ");
}

export const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
