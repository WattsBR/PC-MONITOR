import * as React from "react";
import { ArrowDown, ArrowUp, Expand, Minimize2, Shrink, SunMoon } from "lucide-react";
import { Card, CardLabel } from "@/components/ui/card";
import { AreaChart, CountUp, heat, tempColor } from "@/components/ui/charts";
import { ProviderQuota } from "@/components/ui/quotas";
import { AlertsBar } from "@/components/ui/alerts";
import { bits, bytes, cn, num } from "@/lib/utils";
import { lhmReadings } from "@/lib/sensors";
import { netTypeLabel, primaryAdapter } from "@/lib/net";
import type { Snapshot } from "@/types";

const pct = (v: number) => `${num(v, 0)}%`;

/** Keeps the screen on while the panel is shown. Needs a secure context (localhost or HTTPS). */
function useWakeLock(active: boolean) {
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator && window.isSecureContext;
  React.useEffect(() => {
    if (!active || !supported) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const take = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then((l) => { if (gone) l.release(); else lock = l; }).catch(() => {});
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => { gone = true; document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); };
  }, [active, supported]);
  return supported;
}

function useFullscreen() {
  const supported = typeof document !== "undefined" && !!document.fullscreenEnabled;
  const [on, setOn] = React.useState(() => !!document.fullscreenElement);
  React.useEffect(() => {
    const sync = () => setOn(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
  };
  return { supported, on, toggle };
}

function useClock() {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  return now;
}

function Tile({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("flex min-h-0 flex-col gap-2 rounded-[22px] p-4 sm:p-4", className)}>
      <CardLabel className="flex items-center justify-between gap-2">{label}</CardLabel>
      {children}
    </Card>
  );
}

const Big = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div className={cn("font-mono text-[34px] font-medium leading-none tracking-[-0.04em] tnum sm:text-[42px]", className)}>{children}</div>
);

export function DeskView({ snap, connected, onExit }: { snap: Snapshot; connected: boolean; onExit: () => void }) {
  const t = snap.latest!;
  const h = snap.history;
  const now = useClock();
  const wake = useWakeLock(true);
  const fs = useFullscreen();
  const m = t.memory;
  const ramPct = ((m.total - m.available) / m.total) * 100;
  const temps = [...lhmReadings(t.sensors ?? []).map((x) => x.value), ...t.thermal.map((z) => z.celsius).filter((c) => c > 0)];
  const tmax = temps.length ? Math.max(...temps) : null;
  const rx = t.net.reduce((a, n) => a + n.rx, 0), tx = t.net.reduce((a, n) => a + n.tx, 0);
  const pa = primaryAdapter(t, snap.lan);
  // With several GPUs, show the one with the most VRAM (the dedicated card), which is the one doing heavy work.
  const mainGpu = (snap.static?.gpus ?? []).filter((g) => g.luid).sort((a, b) => (b.vram ?? 0) - (a.vram ?? 0))[0];
  const p = t.ping;

  return (
    <div className="flex min-h-[100dvh] flex-col gap-3 p-3 sm:p-4">
      <header className="flex items-center justify-between gap-3 px-1">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={cn("size-2 shrink-0 rounded-full", connected ? "bg-c-green" : "bg-destructive")} />
          <span className="truncate text-lg font-semibold tracking-[-0.03em]">{t.hostname}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-2xl font-medium tracking-[-0.04em] tnum">
            {now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          </span>
          {fs.supported && (
            <button
              type="button"
              onClick={fs.toggle}
              aria-label={fs.on ? "Sair da tela cheia" : "Tela cheia"}
              title={fs.on ? "Sair da tela cheia" : "Tela cheia (o navegador mostra um aviso por alguns segundos)"}
              className="inline-flex size-9 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {fs.on ? <Shrink className="size-4" /> : <Expand className="size-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            aria-label="Sair do modo painel"
            className="inline-flex size-9 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Minimize2 className="size-4" />
          </button>
        </div>
      </header>

      {/* Compact: one line per alert, so the tiles keep their room on a phone. */}
      <AlertsBar alerts={t.alerts} compact />

      <div className="grid flex-1 auto-rows-fr grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="CPU" className="col-span-2">
          <div className="flex items-baseline gap-3">
            <Big><CountUp value={t.cpu.load} format={pct} /></Big>
            <span className="font-mono text-sm text-c-green">{num(t.cpu.mhz / 1000, 2)} GHz</span>
          </div>
          <AreaChart values={h.map((x) => x.cpu)} max={100} colors={["var(--c-cyan)", "var(--c-green)"]} label="CPU" format={pct} axis={false} className="min-h-[60px]" />
        </Tile>
        <Tile label={<>RAM <span className="font-mono text-xs">{bytes(m.total - m.available)} / {bytes(m.total, 0)}</span></>}>
          <Big><span style={{ color: ramPct >= 85 ? heat(ramPct) : undefined }}><CountUp value={ramPct} format={pct} /></span></Big>
          <AreaChart values={h.map((x) => x.mem)} max={100} colors={["var(--c-cyan)", "var(--c-violet)"]} label="RAM" format={pct} axis={false} className="min-h-[50px]" />
        </Tile>
        <Tile label={<>GPU {mainGpu && <span className="truncate text-xs">{mainGpu.name.replace(/\((TM|R)\)/gi, "").replace(/^(NVIDIA|AMD|Intel)\s+/i, "")}</span>}</>}>
          <Big><CountUp value={mainGpu ? (t.gpuList?.find((x) => x.luid === mainGpu.luid)?.load ?? 0) : (t.gpu?.load ?? 0)} format={pct} /></Big>
          <AreaChart values={h.map((x) => (mainGpu ? x.gpuBy?.[mainGpu.luid!] ?? 0 : x.gpu))} max={100} colors={["var(--c-violet)", "var(--c-pink)"]} label="GPU" format={pct} axis={false} className="min-h-[50px]" />
        </Tile>
        {tmax != null && (
          <Tile label="Temperatura máx.">
            <Big><span style={{ color: tempColor(tmax) }}>{num(tmax, 0)}°</span></Big>
            <span className="mt-auto text-xs text-muted-foreground">{temps.length} sensor{temps.length === 1 ? "" : "es"}</span>
          </Tile>
        )}
        {/* Without temperature sensors, network takes the free slot so the grid has no hole. */}
        <Tile label={<>Rede {pa && <span className="text-xs">{pa.wifi?.ssid ? `Wi-Fi · ${pa.wifi.ssid}` : netTypeLabel[pa.type]}</span>}</>} className={tmax == null ? "col-span-2" : undefined}>
          <div className="flex flex-col gap-1.5 font-mono text-lg font-medium tracking-[-0.04em] tnum sm:text-xl">
            <span className="flex items-center gap-2"><ArrowDown className="size-4 text-c-cyan" />{bits(rx)}</span>
            <span className="flex items-center gap-2"><ArrowUp className="size-4 text-c-pink" />{bits(tx)}</span>
          </div>
        </Tile>
        <Tile label={<>Latência <span className="font-mono text-xs">{p?.target.replace(/:443$/, "")}</span></>}>
          <Big>{p?.ms != null ? <>{num(p.ms, 0)}<span className="ml-1 text-base text-muted-foreground">ms</span></> : <span className="text-c-orange">sem resposta</span>}</Big>
          <span className="mt-auto font-mono text-xs text-muted-foreground">
            média {p?.avg != null ? `${num(p.avg, 0)} ms` : "—"} · perda {num(p?.loss ?? 0, 0)}%
          </span>
        </Tile>
        {t.battery ? (
          <Tile label={<>Bateria <span className="text-xs">{t.battery.charging || t.battery.chargeRateMw > 0 ? "carregando" : t.battery.online ? "na tomada" : "na bateria"}</span></>}>
            <Big><span style={{ color: t.battery.percent <= 20 ? "var(--c-orange)" : undefined }}>{t.battery.percent}%</span></Big>
            <div className="mt-auto h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-c-green transition-[width] duration-700" style={{ width: `${t.battery.percent}%` }} />
            </div>
          </Tile>
        ) : (
          <Tile label="Disco">
            <Big>{num(Math.max(0, ...t.disk.map((d) => d.busy)), 0)}%</Big>
            <span className="mt-auto font-mono text-xs text-muted-foreground">
              {t.volumes[0] ? `${t.volumes[0].id} livre ${bytes(t.volumes[0].free, 0)}` : "atividade"}
            </span>
          </Tile>
        )}
        {t.quotas && (
          <>
            <div className="col-span-2 min-h-0 md:col-span-2"><ProviderQuota id="claude" name="Claude" q={t.quotas.claude} compact /></div>
            <div className="col-span-2 min-h-0 md:col-span-2"><ProviderQuota id="codex" name="Codex" q={t.quotas.codex} compact /></div>
          </>
        )}
      </div>

      {!wake && (
        <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-muted-foreground">
          <SunMoon className="size-3.5" />
          Para a tela não apagar, aumente o tempo de tela do aparelho (o navegador só mantém a tela acesa em conexões seguras).
        </p>
      )}
    </div>
  );
}
