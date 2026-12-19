import * as React from "react";
import { HardDrive, MemoryStick, Sparkles, Thermometer, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Alert } from "@/types";

const ICON = { temp: Thermometer, memory: MemoryStick, disk: HardDrive, quota: Sparkles } as const;
const HIDDEN_KEY = "pcmon-alerts-hidden";
const key = (a: Alert) => `${a.id}|${a.since}`;

/** Alerts the user closed stay hidden until they end; if the same problem comes back, it is a new occurrence. */
function useHidden(alerts: Alert[]) {
  const [hidden, setHidden] = React.useState<string[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(HIDDEN_KEY) ?? "[]"); } catch { return []; }
  });
  const live = new Set(alerts.map(key));
  const kept = hidden.filter((k) => live.has(k));
  const save = (list: string[]) => {
    try { sessionStorage.setItem(HIDDEN_KEY, JSON.stringify(list)); } catch { /* private mode */ }
    setHidden(list);
  };
  return { isHidden: (a: Alert) => kept.includes(key(a)), hide: (a: Alert) => save([...kept, key(a)]) };
}

/** Banner under the header with what needs attention now. Renders nothing when all is well. */
export function AlertsBar({ alerts, compact, className }: { alerts: Alert[] | undefined; compact?: boolean; className?: string }) {
  const list = alerts ?? [];
  const { isHidden, hide } = useHidden(list);
  const shown = list.filter((a) => !isHidden(a));
  if (!shown.length) return null;

  return (
    <div role="status" aria-live="polite" aria-label="Alertas" className={cn("flex flex-col gap-2", className)}>
      {shown.map((a) => {
        const Icon = ICON[a.kind] ?? Thermometer;
        const color = a.level === "critical" ? "var(--c-orange)" : "var(--c-amber)";
        return (
          <div
            key={key(a)}
            className={cn("flex items-start gap-3 rounded-2xl border px-4", compact ? "py-2" : "py-3")}
            style={{ borderColor: `color-mix(in oklab, ${color} 45%, transparent)`, background: `color-mix(in oklab, ${color} 10%, var(--card))` }}
          >
            <Icon className="mt-0.5 size-4 shrink-0" style={{ color }} />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold tracking-[-0.01em]" style={{ color }}>{a.title}</div>
              {!compact && (
                <div className="mt-0.5 text-[12px] text-muted-foreground">
                  {a.detail}{" "}
                  <span className="font-mono">Desde {new Date(a.since).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => hide(a)}
              aria-label={`Ocultar alerta: ${a.title}`}
              title="Ocultar até o problema passar"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
