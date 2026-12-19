import type { UpdateState } from "@/types";

/** Depois disso sem o PC Monitor reiniciar, a confirmação do Windows provavelmente foi cancelada. */
export const LAUNCH_STALE_MS = 60_000;

/** Tempo que a bandeja tem para abrir o instalador depois do download pronto (ela consulta a cada 5 s). */
export const TRAY_GRACE_MS = 20_000;

export type UpdatePhase =
  | { kind: "available" }
  | { kind: "downloading"; percent: number }
  | { kind: "error"; message: string }
  | { kind: "opening" }
  | { kind: "no-tray" }
  | { kind: "launched"; stale: boolean };

/** Em que pé está a atualização, para a faixa do painel. null quando não há versão nova. */
export function updatePhase(s: UpdateState | null | undefined, now: number): UpdatePhase | null {
  if (!s?.available || !s.latest) return null;
  const req = s.install?.version === s.latest ? s.install : null;
  if (!req) return { kind: "available" };
  const d = s.download;
  if (d.version === s.latest && d.status === "error") return { kind: "error", message: d.error ?? "Falha no download." };
  if (d.version !== s.latest || d.status !== "ready") {
    return { kind: "downloading", percent: d.total > 0 ? Math.min(100, Math.floor((d.received / d.total) * 100)) : 0 };
  }
  if (req.launchedAt) return { kind: "launched", stale: now - req.launchedAt > LAUNCH_STALE_MS };
  // O prazo da bandeja conta do que vier por último: o pedido ou o fim do download.
  const since = Math.max(req.requestedAt, d.readyAt ?? 0);
  return now - since > TRAY_GRACE_MS ? { kind: "no-tray" } : { kind: "opening" };
}

/**
 * Intervalo da próxima consulta: rápido enquanto algo anda (busca, download, abertura do instalador), a cada 3 s nos
 * 10 min depois de abrir o instalador (para recarregar logo que o PC Monitor voltar atualizado) e a cada 10 s quando o
 * servidor não responde (reiniciando, ou sendo atualizado).
 */
export function updatePollMs(s: UpdateState | null | undefined, now: number) {
  if (!s) return 10_000;
  if (s.checking || s.download.status === "downloading" || (s.install && !s.install.launchedAt)) return 1500;
  if (s.install?.launchedAt && now - s.install.launchedAt < 10 * 60_000) return 3000;
  return 5 * 60_000;
}
