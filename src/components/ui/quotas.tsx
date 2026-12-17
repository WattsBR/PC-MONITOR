import * as React from "react";
import { Sparkles } from "lucide-react";
import { Card, CardHeader, CardLabel } from "@/components/ui/card";
import { useTip } from "@/components/ui/charts";
import { clamp, cn, duration, num } from "@/lib/utils";
import type { Quota, QuotaWindow, Tick } from "@/types";

const PLAN: Record<string, string> = { max: "Max", pro: "Pro", plus: "Plus", team: "Team", enterprise: "Enterprise", free: "Free" };

const usedColor = (v: number) => (v >= 95 ? "var(--c-orange)" : v >= 80 ? "var(--c-amber)" : "var(--c-violet)");

const since = (t?: number) => {
  if (!t) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return "agora";
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `em ${new Date(t).toLocaleDateString("pt-BR")}`;
};

/** How far into the window we are, so usage can be compared with an even pace. */
function pace(w: QuotaWindow, now: number) {
  if (!w.resetsAt || !w.windowMin) return null;
  const len = w.windowMin * 60_000;
  return clamp(((now - (w.resetsAt - len)) / len) * 100);
}

function WindowRow({ w, now, compact, stale }: { w: QuotaWindow; now: number; compact?: boolean; stale?: boolean }) {
  const tip = useTip();
  const renewed = !!w.resetsAt && w.resetsAt <= now;
  const used = renewed ? 0 : w.used;
  const expected = renewed ? null : pace(w, now);
  const delta = expected == null ? null : used - expected;
  const status =
    renewed ? { text: "renovada", color: "var(--c-green)" }
    : used >= 95 ? { text: "no limite", color: "var(--c-orange)" }
    : delta != null && delta > 10 ? { text: "acima do ritmo", color: "var(--c-amber)" }
    : { text: "no ritmo", color: "var(--c-green)" };
  const color = usedColor(used);

  return (
    <div
      className={cn("flex flex-col", compact ? "gap-1" : "gap-1.5", stale && "opacity-60")}
      onPointerMove={(e) => tip.show(e.clientX, e.clientY, {
        title: w.label,
        rows: [
          { label: "Usado", value: `${num(used, 0)}%`, color },
          ...(expected != null ? [{ label: "Ritmo uniforme", value: `${num(expected, 0)}%` }] : []),
          ...(w.resetsAt ? [{ label: renewed ? "Renovou" : "Renova", value: new Date(w.resetsAt).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" }) }] : []),
        ],
      })}
      onPointerLeave={tip.hide}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className={cn("truncate text-muted-foreground", compact ? "text-xs" : "text-[13px]")}>{w.label}</span>
        <span className={cn("shrink-0 font-mono font-medium tracking-[-0.04em] tnum", compact ? "text-base" : "text-lg")}>{num(used, 0)}%</span>
      </div>
      <div className="relative h-2 w-full rounded-full bg-muted" role="meter" aria-valuenow={Math.round(used)} aria-valuemin={0} aria-valuemax={100} aria-label={w.label}>
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${clamp(used)}%`, background: color }} />
        {expected != null && (
          <i className="absolute -top-[3px] h-[14px] w-[2px] rounded-full bg-foreground/70" style={{ left: `calc(${expected}% - 1px)` }} title="ritmo uniforme" />
        )}
      </div>
      {!compact && (
        <div className="flex items-center justify-between gap-3 font-mono text-[11px] text-muted-foreground">
          <span>{w.resetsAt ? (renewed ? "janela nova" : `renova em ${duration((w.resetsAt - now) / 1000)}`) : ""}</span>
          <span style={{ color: status.color }}>{status.text}</span>
        </div>
      )}
    </div>
  );
}

const MESSAGES: Record<string, Record<string, string>> = {
  claude: {
    loading: "Consultando a Anthropic…",
    "no-login": "Entre no Claude Code neste PC para ver as cotas.",
    expired: "Login do Claude Code expirado. Use o Claude Code uma vez para renová-lo.",
    error: "Não foi possível ler as cotas agora.",
  },
  codex: {
    loading: "Lendo registros do Codex…",
    "no-login": "Nenhum uso do Codex encontrado neste PC.",
    expired: "",
    error: "Não foi possível ler os registros do Codex.",
  },
};

export function ProviderQuota({ id, name, q, compact }: { id: "claude" | "codex"; name: string; q: Quota; compact?: boolean }) {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const windows = q.windows ?? [];
  const showWindows = windows.length > 0 && (q.status === "ok" || q.status === "expired" || q.status === "error");
  const note = q.status !== "ok" ? q.error ?? MESSAGES[id][q.status] : null;

  return (
    <div className={cn("flex min-w-0 flex-col rounded-[20px] border border-border bg-muted/40 dark:bg-muted/30", compact ? "gap-2.5 p-3.5" : "gap-3.5 p-4")}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <b className={cn("font-semibold tracking-[-0.02em]", compact ? "text-sm" : "text-[15px]")}>{name}</b>
          {q.plan && <span className="rounded-md bg-c-violet/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-c-violet">{PLAN[q.plan] ?? q.plan}</span>}
        </div>
        {q.updatedAt && (
          <span className="truncate font-mono text-[11px] text-muted-foreground" title={new Date(q.updatedAt).toLocaleString("pt-BR")}>
            {q.fromLog ? `último uso ${since(q.updatedAt)}` : `atualizado ${since(q.updatedAt)}`}
          </span>
        )}
      </div>
      {showWindows && windows.map((w) => <WindowRow key={w.id} w={w} now={now} compact={compact} stale={q.status === "expired"} />)}
      {q.spend && !compact && (
        <div className="flex justify-between border-t border-border pt-2 font-mono text-[11px] text-muted-foreground">
          <span>Uso extra no mês</span><span className="text-foreground">{num(q.spend.used, 0)}%</span>
        </div>
      )}
      {q.credits && !compact && <div className="font-mono text-[11px] text-muted-foreground">Créditos: {q.credits}</div>}
      {note && <p className={cn("text-xs leading-relaxed", q.status === "error" ? "text-c-amber" : "text-muted-foreground")}>{note}</p>}
    </div>
  );
}

export function QuotasCard({ t, className }: { t: Tick; className?: string }) {
  const q = t.quotas;
  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Cotas de IA">
      <CardHeader>
        <CardLabel>Cotas de IA · assinaturas</CardLabel>
        <Sparkles className="size-4 text-muted-foreground" />
      </CardHeader>
      {q ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <ProviderQuota id="claude" name="Claude" q={q.claude} />
          <ProviderQuota id="codex" name="Codex" q={q.codex} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Indisponível.</p>
      )}
      <p className="mt-auto text-[11px] leading-relaxed text-muted-foreground">
        A marca na barra é o ritmo uniforme: à esquerda dela, sobra cota até a renovação. Claude: login do Claude Code, consultado a cada 3 min.
        Codex: último registro local do Codex CLI, atualizado quando você o usa.
      </p>
    </Card>
  );
}
