import * as React from "react";
import { ArrowUpCircle, Download, ExternalLink, Loader2, RefreshCw, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { updatePhase, updatePollMs } from "@/lib/update";
import type { UpdateState } from "@/types";

const HIDDEN_KEY = "pcmon-update-hidden";

/** Estado de /api/update, consultado a cada 5 min (a cada 1,5 s enquanto algo anda), mais as ações deste PC. */
export function useUpdate() {
  const [state, setState] = React.useState<UpdateState | null>(null);
  const [busy, setBusy] = React.useState<"check" | "install" | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  const firstVersion = React.useRef<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let next: UpdateState | null = null;
      try {
        next = await api.update();
        // O servidor voltou com outra versão (atualizou): recarrega para usar o painel novo.
        firstVersion.current ??= next.current;
        if (next.current !== firstVersion.current) { window.location.reload(); return; }
        if (alive) setState(next);
      } catch { /* servidor reiniciando */ }
      if (alive) timer = setTimeout(poll, updatePollMs(next, Date.now()));
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [state?.install?.requestedAt]);

  // A mensagem de "Buscar atualizações" some sozinha.
  React.useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(t);
  }, [message]);

  const check = async () => {
    setBusy("check");
    setMessage(null);
    try {
      const s = await api.checkUpdate();
      setState(s);
      setMessage(s.error ?? (s.available ? null : `Você já tem a versão mais recente (${s.current}).`));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Falha ao buscar atualizações.");
    } finally { setBusy(null); }
  };

  const install = async () => {
    setBusy("install");
    try { setState(await api.installUpdate()); } catch (e) { setMessage(e instanceof Error ? e.message : "Falha ao instalar."); } finally { setBusy(null); }
  };

  return { state, busy, message, check, install };
}

/** "Buscar atualizações", ao lado da versão no cabeçalho (só no próprio PC). */
export function UpdateCheck({ update }: { update: ReturnType<typeof useUpdate> }) {
  const checking = update.busy === "check" || !!update.state?.checking;
  return (
    <>
      {" · "}
      <button
        type="button"
        onClick={update.check}
        disabled={checking}
        className="inline-flex items-center gap-1 rounded underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <RefreshCw className={cn("size-3", checking && "animate-spin")} />
        {checking ? "Buscando…" : "Buscar atualizações"}
      </button>
      {update.message && <span role="status" className="ml-2 text-muted-foreground">{update.message}</span>}
    </>
  );
}

/** Faixa com a versão nova e o andamento da instalação. Não aparece quando não há versão nova. */
export function UpdateBar({ update, local, className }: { update: ReturnType<typeof useUpdate>; local: boolean; className?: string }) {
  const s = update.state;
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  const [hidden, setHidden] = React.useState(() => { try { return sessionStorage.getItem(HIDDEN_KEY); } catch { return null; } });
  const phase = updatePhase(s, Date.now());

  // Reavalia o prazo da bandeja ("opening" -> "no-tray") mesmo sem resposta nova do servidor.
  React.useEffect(() => {
    if (phase?.kind !== "opening" && !(phase?.kind === "launched" && !phase.stale)) return;
    const t = setInterval(tick, 2000);
    return () => clearInterval(t);
  }, [phase?.kind, phase?.kind === "launched" && phase.stale]);

  if (!s || !phase || !s.latest) return null;
  if (phase.kind === "available" && hidden === s.latest) return null;

  const color = phase.kind === "error" || phase.kind === "no-tray" ? "var(--c-orange)" : "var(--c-green)";
  const hide = () => { try { sessionStorage.setItem(HIDDEN_KEY, s.latest!); } catch { /* modo privado */ } setHidden(s.latest); };
  const installing = update.busy === "install";

  const detail = {
    available: local
      ? `Você tem a ${s.current}. O Windows vai pedir a confirmação de administrador, e o PC Monitor reinicia sozinho ao terminar.`
      : `Este PC tem a ${s.current}. Para instalar, abra o PC Monitor no próprio PC.`,
    downloading: `Baixando e conferindo o instalador… ${phase.kind === "downloading" ? phase.percent : 0}%`,
    error: phase.kind === "error" ? phase.message : "",
    opening: "Instalador baixado e conferido. Abrindo…",
    "no-tray": "O ícone do PC Monitor na bandeja não respondeu. Abra o PC Monitor pelo menu Iniciar e tente de novo.",
    launched: phase.kind === "launched" && phase.stale
      ? "A instalação não começou. Se a confirmação do Windows foi cancelada, abra o instalador de novo."
      : "Confirme a instalação na janela do Windows. O painel volta sozinho quando o PC Monitor reiniciar.",
  }[phase.kind];

  const Icon = phase.kind === "error" || phase.kind === "no-tray" ? TriangleAlert
    : phase.kind === "downloading" || phase.kind === "opening" ? Loader2
    : phase.kind === "launched" ? ShieldCheck : ArrowUpCircle;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3", className)}
      style={{ borderColor: `color-mix(in oklab, ${color} 45%, transparent)`, background: `color-mix(in oklab, ${color} 8%, var(--card))` }}
    >
      <Icon className={cn("size-4 shrink-0", (phase.kind === "downloading" || phase.kind === "opening") && "animate-spin")} style={{ color }} />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold tracking-[-0.01em]" style={{ color }}>PC Monitor {s.latest} disponível</div>
        <div className="mt-0.5 text-[12px] text-muted-foreground">{detail}</div>
        {phase.kind === "downloading" && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full transition-[width]" style={{ width: `${phase.percent}%`, background: color }} />
          </div>
        )}
      </div>
      <a
        href={s.page}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ExternalLink className="size-3.5" /> Ver novidades
      </a>
      {local && (phase.kind === "available" || phase.kind === "error" || phase.kind === "no-tray" || (phase.kind === "launched" && phase.stale)) && (
        <button
          type="button"
          onClick={update.install}
          disabled={installing}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          style={{ borderColor: `color-mix(in oklab, ${color} 55%, transparent)`, color }}
        >
          <Download className="size-3.5" /> {phase.kind === "available" ? "Instalar agora" : phase.kind === "launched" ? "Abrir o instalador de novo" : "Tentar de novo"}
        </button>
      )}
      {phase.kind === "available" && (
        <button
          type="button"
          onClick={hide}
          aria-label="Ocultar aviso de atualização"
          title="Ocultar até reabrir o painel"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
