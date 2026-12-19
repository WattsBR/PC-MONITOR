import * as React from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, Lock, Search, Skull, X, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { bytes, cn, num } from "@/lib/utils";
import type { KillResult, Proc } from "@/types";

const btn =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const ghost = "inline-flex size-9 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

// Open dialogs, newest last: Escape closes only the one on top.
const stack: symbol[] = [];

function Modal({ title, labelId, onClose, children, wide }: { title: React.ReactNode; labelId: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  React.useEffect(() => {
    const id = Symbol();
    stack.push(id);
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && stack[stack.length - 1] === id) onCloseRef.current(); };
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("keydown", esc); stack.splice(stack.indexOf(id), 1); opener?.focus?.(); };
  }, []);
  // Portal: the cards animate with transform, which would trap a fixed overlay inside the card.
  return createPortal(
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-safe-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={labelId} className={cn("flex max-h-[90vh] w-full flex-col rounded-[26px] border border-border bg-card p-5 shadow-2xl sm:p-6", wide ? "max-w-[720px]" : "max-w-[440px]")}>
        <div className="flex items-start justify-between gap-4">
          <h2 id={labelId} className="min-w-0 text-lg font-semibold tracking-[-0.03em]">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar" className={ghost}><X className="size-4" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ---------------- confirm + end one process (or all with the same name) ---------------- */

export function EndProcessDialog({ proc, onClose }: { proc: Proc; onClose: () => void }) {
  const [same, setSame] = React.useState<Proc[] | null>(null);
  const [busy, setBusy] = React.useState<"close" | "force" | "all" | null>(null);
  const [result, setResult] = React.useState<KillResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.processes().then((r) => setSame(r.processes.filter((p) => p.name === proc.name))).catch(() => setSame([]));
  }, [proc.name]);

  const me = same?.find((p) => p.pid === proc.pid);
  const isProtected = me?.protected ?? proc.protected;
  const totalMem = (same ?? []).reduce((a, p) => a + p.mem, 0);

  const run = async (mode: "close" | "force" | "all") => {
    setBusy(mode);
    setError(null);
    try {
      const r = await api.kill({ pid: proc.pid, name: proc.name, force: mode !== "close", all: mode === "all" });
      setResult(r);
      if (r.ended === r.results.length) setTimeout(onClose, mode === "close" ? 2200 : 1400);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const failed = result?.results.filter((r) => !r.ok) ?? [];

  return (
    <Modal title={<>Encerrar <span className="font-mono">{proc.name}</span>?</>} labelId="end-title" onClose={onClose}>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[["PID", String(proc.pid)], ["CPU", `${num(proc.cpu, 1)}%`], ["RAM", bytes(proc.mem, 0)]].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-muted px-2 py-2.5">
            <div className="text-[11px] text-muted-foreground">{k}</div>
            <div className="mt-0.5 font-mono text-sm tnum">{v}</div>
          </div>
        ))}
      </div>

      {result ? (
        <div className="mt-5 flex flex-col gap-2" role="status">
          {result.ended > 0 && (
            <p className="flex items-center gap-2 text-sm text-c-green">
              <Check className="size-4" />
              {result.force
                ? `${result.ended} ${result.ended === 1 ? "processo encerrado" : "processos encerrados"}.`
                : "Pedido de fechamento enviado. Se o programa perguntar se deseja salvar, responda no PC."}
            </p>
          )}
          {failed.length > 0 && (
            <p className="flex items-start gap-2 text-sm text-c-amber">
              <XCircle className="mt-0.5 size-4 shrink-0" />
              {failed.length > 1 ? `${failed.length} não encerrados: ` : ""}{failed[0].error}
            </p>
          )}
          {failed.length > 0 && !result.force && (
            <button type="button" className={cn(btn, "mt-2 bg-c-orange text-black hover:opacity-90")} onClick={() => run("force")}>
              <Skull className="size-4" />Forçar encerramento
            </button>
          )}
        </div>
      ) : isProtected ? (
        <p className="mt-5 flex items-start gap-2 text-sm text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0" />
          Este processo é essencial para o Windows ou é o próprio PC Monitor, e não pode ser encerrado por aqui.
        </p>
      ) : (
        <>
          <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
            <b className="text-foreground">Fechar</b> pede ao programa para fechar, como clicar no X; ele pode perguntar se você quer salvar.{" "}
            <b className="text-foreground">Forçar</b> encerra na hora, junto com os processos filhos. Trabalho não salvo será perdido.
          </p>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" disabled={!!busy} className={cn(btn, "border border-border bg-muted text-foreground hover:bg-border")} onClick={() => run("close")}>
              {busy === "close" ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}Fechar
            </button>
            <button type="button" disabled={!!busy} className={cn(btn, "bg-c-orange text-black hover:opacity-90")} onClick={() => run("force")}>
              {busy === "force" ? <Loader2 className="size-4 animate-spin" /> : <Skull className="size-4" />}Forçar
            </button>
          </div>
          {same && same.length > 1 && (
            <button type="button" disabled={!!busy} className={cn(btn, "mt-2 w-full border border-c-orange/40 text-c-orange hover:bg-c-orange/10")} onClick={() => run("all")}>
              {busy === "all" ? <Loader2 className="size-4 animate-spin" /> : <Skull className="size-4" />}
              Forçar todos os {same.length} «{proc.name}» · {bytes(totalMem, 1)}
            </button>
          )}
        </>
      )}
    </Modal>
  );
}

/* ---------------- every process, grouped by name ---------------- */

type Group = { name: string; procs: Proc[]; cpu: number; mem: number; protected: boolean };

export function AllProcessesDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = React.useState<Proc[] | null>(null);
  const [q, setQ] = React.useState("");
  const [sort, setSort] = React.useState<"mem" | "cpu" | "name">("mem");
  const [pick, setPick] = React.useState<Proc | null>(null);

  React.useEffect(() => {
    let alive = true;
    const load = () => api.processes().then((r) => { if (alive) setList(r.processes); }).catch(() => {});
    load();
    const t = setInterval(load, 2000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const groups = React.useMemo(() => {
    const m = new Map<string, Group>();
    for (const p of list ?? []) {
      const g = m.get(p.name) ?? { name: p.name, procs: [], cpu: 0, mem: 0, protected: true };
      g.procs.push(p); g.cpu += p.cpu; g.mem += p.mem; g.protected &&= !!p.protected;
      m.set(p.name, g);
    }
    const needle = q.trim().toLowerCase();
    return [...m.values()]
      .filter((g) => !needle || g.name.toLowerCase().includes(needle) || g.procs.some((p) => String(p.pid) === needle))
      .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : sort === "cpu" ? b.cpu - a.cpu : b.mem - a.mem));
  }, [list, q, sort]);

  return (
    <>
      <Modal title={`Todos os processos${list ? ` · ${list.length}` : ""}`} labelId="all-title" onClose={onClose} wide>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              placeholder="Buscar por nome ou PID"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Buscar processo"
            />
          </label>
          <div className="inline-flex rounded-lg bg-muted p-0.5 text-[11px] font-semibold" role="group" aria-label="Ordenar por">
            {([["mem", "RAM"], ["cpu", "CPU"], ["name", "Nome"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)}
                className={cn("rounded-md px-2.5 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring", sort === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 min-h-[200px] flex-1 overflow-y-auto">
          {!list ? (
            <div className="grid h-40 place-items-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <table className="w-full table-fixed border-collapse text-[13px]">
              <thead className="sticky top-0 bg-card">
                <tr className="text-xs text-muted-foreground">
                  <th className="pb-2 text-left font-medium">Nome</th>
                  <th className="w-16 pb-2 text-right font-medium">CPU</th>
                  <th className="w-20 pb-2 text-right font-medium">RAM</th>
                  <th className="w-12 pb-2" aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const top = [...g.procs].filter((p) => !p.protected).sort((a, b) => b.mem - a.mem)[0] ?? g.procs[0];
                  return (
                    <tr key={g.name} className="border-t border-border">
                      <td className="py-2 pr-2">
                        <div className="truncate">{g.name}{g.procs.length > 1 && <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">×{g.procs.length}</span>}</div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">PID {g.procs.map((p) => p.pid).slice(0, 4).join(", ")}{g.procs.length > 4 ? "…" : ""}</div>
                      </td>
                      <td className="py-2 text-right font-mono tnum" style={{ color: g.cpu > 10 ? "var(--c-orange)" : undefined }}>{num(g.cpu, 1)}%</td>
                      <td className="py-2 text-right font-mono tnum text-muted-foreground">{bytes(g.mem, 0)}</td>
                      <td className="py-2 text-right">
                        {g.protected ? (
                          <span className="inline-flex size-8 items-center justify-center text-muted-foreground/60" title="Protegido"><Lock className="size-3.5" /></span>
                        ) : (
                          <button type="button" onClick={() => setPick({ ...top, cpu: g.cpu, mem: top.mem })} aria-label={`Encerrar ${g.name}`}
                            className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-c-orange/10 hover:text-c-orange focus-visible:ring-2 focus-visible:ring-ring">
                            <XCircle className="size-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {groups.length === 0 && <tr><td colSpan={4} className="py-8 text-center text-muted-foreground">Nenhum processo encontrado.</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </Modal>
      {pick && <EndProcessDialog proc={pick} onClose={() => setPick(null)} />}
    </>
  );
}
