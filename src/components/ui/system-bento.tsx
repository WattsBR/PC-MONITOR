import * as React from "react";
import {
  ArrowDown, ArrowUp, BatteryCharging, BatteryFull, BatteryMedium, Cpu, Fan, HardDrive, Moon,
  ListTree, Maximize2, MemoryStick, Plug, QrCode, RefreshCw, Sun, Thermometer, Unlink, Users, Wifi, WifiOff, XCircle,
} from "lucide-react";
import { BigValue, Card, CardHeader, CardLabel, KV, Pill } from "@/components/ui/card";
import { AreaChart, CountUp, Meter, MirrorWave, Ring, heat, tempColor, useTip } from "@/components/ui/charts";
import { bits, bytes, clamp, cn, duration, num, rate } from "@/lib/utils";
import { QuotasCard } from "@/components/ui/quotas";
import { AllProcessesDialog, EndProcessDialog } from "@/components/ui/process-control";
import { api } from "@/lib/api";
import type { Me, Proc, Sensor, Snapshot, StaticInfo, Tick } from "@/types";

const pct = (v: number) => `${num(v, 0)}%`;
const ghz = (mhz: number) => `${num(mhz / 1000, 2)} GHz`;

const enterClass = (shown: boolean, i: number) =>
  cn(
    "transition-[opacity,transform] duration-700 [transition-timing-function:cubic-bezier(.2,.9,.25,1)] motion-reduce:transition-none",
    shown ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0",
    ["", "delay-75", "delay-150", "delay-200", "delay-300"][i % 5],
  );

/* ---------------- header ---------------- */

function useTheme() {
  const [dark, setDark] = React.useState(() => document.documentElement.classList.contains("dark"));
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("theme", next ? "dark" : "light"); } catch { /* private mode */ }
    setDark(next);
  };
  return { dark, toggle };
}

const iconBtn =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** Remote devices can unpair themselves; two clicks so a stray tap doesn't lock the phone out. */
function ForgetButton() {
  const [armed, setArmed] = React.useState(false);
  React.useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t); }, [armed]);
  return (
    <button
      type="button"
      className={cn(iconBtn, armed && "border-destructive/50 text-destructive")}
      onClick={() => (armed ? api.forget().finally(() => location.reload()) : setArmed(true))}
      title="Remove o pareamento deste aparelho"
    >
      <Unlink className="size-3.5" />
      {armed ? "Confirmar" : "Desparear"}
    </button>
  );
}

function Header({ snap, t, connected, me, onDesk, onPair }: { snap: Snapshot; t: Tick; connected: boolean; me: Me; onDesk: () => void; onPair: () => void }) {
  const s = snap.static;
  const { dark, toggle } = useTheme();
  const lan = snap.lan[0];
  return (
    <header className="flex flex-col gap-4 pb-2 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <span className={cn("relative inline-flex size-2 rounded-full", connected ? "bg-c-green" : "bg-destructive")}>
            {connected && <span className="absolute inset-0 animate-ping rounded-full bg-c-green opacity-60" />}
          </span>
          <h1 className="truncate text-[26px] font-semibold tracking-[-0.03em]">{t.hostname}</h1>
        </div>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {[s?.system.family || s?.system.model, s?.os.caption && `${s.os.caption.replace("Microsoft ", "")} ${s.os.build}`, `ligado há ${duration(t.uptime)}`]
            .filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {lan && (
          <Pill title="Abra este endereço em qualquer aparelho da mesma rede">
            <Wifi className="size-3.5 text-c-green" />
            {lan.url.replace("http://", "")}
          </Pill>
        )}
        <Pill>
          {connected ? <RefreshCw className="size-3.5 text-muted-foreground" /> : <WifiOff className="size-3.5 text-destructive" />}
          {connected ? "ao vivo · 1s" : "reconectando…"}
        </Pill>
        <Pill>
          <Users className="size-3.5 text-muted-foreground" />
          {t.clients} {t.clients === 1 ? "conectado" : "conectados"}
        </Pill>
        {me.local ? (
          <button type="button" className={cn(iconBtn, "text-foreground")} onClick={onPair}>
            <QrCode className="size-3.5 text-c-green" />
            Parear aparelho
          </button>
        ) : (
          <ForgetButton />
        )}
        <button type="button" className={iconBtn} onClick={onDesk} title="Tela cheia, compacta, ideal para um celular fixo na mesa">
          <Maximize2 className="size-3.5" />
          Modo painel
        </button>
        <button
          type="button"
          onClick={toggle}
          aria-label={dark ? "Usar tema claro" : "Usar tema escuro"}
          className="inline-flex size-8 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
      </div>
    </header>
  );
}

/* ---------------- CPU ---------------- */

function CpuCard({ s, t, history, className }: { s: StaticInfo | null; t: Tick; history: Snapshot["history"]; className?: string }) {
  return (
    <Card className={cn("flex flex-col", className)} aria-label="Processador">
      <div className="flex flex-1 flex-col gap-5 sm:flex-row">
        <div className="shrink-0 sm:w-[200px]">
          <CardLabel>Processador · uso total</CardLabel>
          <BigValue>
            <CountUp value={t.cpu.load} format={pct} />
            <span className="ml-2.5 align-[6px] text-sm font-semibold tracking-[-0.02em] text-c-green">
              <CountUp value={t.cpu.mhz} format={ghz} />
            </span>
          </BigValue>
          <div className="mt-2 truncate text-[13px] text-muted-foreground/80" title={s?.cpu.name}>{s?.cpu.name ?? "—"}</div>
          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Base <b className="font-mono font-medium text-foreground">{s ? ghz(s.cpu.maxMhz) : "—"}</b></span>
            <span>Núcleos <b className="font-mono font-medium text-foreground">{s ? `${s.cpu.cores}C/${s.cpu.threads}T` : "—"}</b></span>
            <span>Utilidade <b className="font-mono font-medium text-foreground">{pct(t.cpu.util)}</b></span>
            <span>L3 <b className="font-mono font-medium text-foreground">{s ? `${num(s.cpu.l3 / 1024)} MB` : "—"}</b></span>
            <span className="col-span-2">Processos <b className="font-mono font-medium text-foreground">{t.processCount}</b></span>
          </div>
        </div>
        <AreaChart
          values={history.map((h) => h.cpu)}
          max={100}
          colors={["var(--c-cyan)", "var(--c-green)"]}
          caption={`Últimos ${history.length}s`}
          label="CPU"
          format={pct}
        />
      </div>
    </Card>
  );
}

/* ---------------- memory ---------------- */

/** Pressure from what Windows can still hand out: free+standby (available) and the commit charge. */
function memPressure(m: Tick["memory"]) {
  const avail = (m.available / m.total) * 100;
  const commit = m.commitLimit ? (m.committed / m.commitLimit) * 100 : 0;
  if (avail < 5 || commit >= 95) return { label: "Crítica", color: "var(--c-orange)", hint: "quase sem memória livre: o Windows vai paginar para o disco ou fechar programas" };
  if (avail < 15 || commit >= 85) return { label: "Alta", color: "var(--c-amber)", hint: "pouca memória disponível; abrir mais programas deixará o PC lento" };
  return { label: "Normal", color: "var(--c-green)", hint: "memória suficiente para a carga atual" };
}

function MemoryCard({ s, t, history, className }: { s: StaticInfo | null; t: Tick; history: Snapshot["history"]; className?: string }) {
  const tip = useTip();
  const m = t.memory;
  const used = m.total - m.available;
  const inUse = Math.max(0, m.total - m.free - m.standby - m.modified);
  const segs = [
    { label: "Em uso", v: inUse, color: "var(--c-violet)", hint: "páginas ativas de processos, drivers e do sistema" },
    { label: "Modificada", v: m.modified, color: "var(--c-amber)", hint: "precisa ser gravada no disco antes de ser reaproveitada" },
    { label: "Em espera", v: m.standby, color: "var(--c-cyan)", hint: "cache de arquivos e programas; liberada na hora se alguém precisar" },
    { label: "Livre", v: m.free, color: "var(--muted-foreground)", hint: "sem nenhum uso" },
  ];
  const mods = s?.memory.modules ?? [];
  const reserved = s?.memory.installed ? s.memory.installed - m.total : 0;
  const commitPct = m.commitLimit ? (m.committed / m.commitLimit) * 100 : 0;
  const pf = m.pagefiles ?? [];
  const p = memPressure(m);

  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Memória">
      <div>
        <CardHeader>
          <CardLabel>Memória RAM · {pct((used / m.total) * 100)} em uso</CardLabel>
          <span
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold"
            style={{ color: p.color, background: `color-mix(in oklab, ${p.color} 14%, transparent)` }}
            title={p.hint}
          >
            <MemoryStick className="size-3.5" />
            Pressão {p.label.toLowerCase()}
          </span>
        </CardHeader>
        <BigValue>
          <CountUp value={used / 1024 ** 3} format={(v) => `${num(v, 1)} GB`} />
          <span className="ml-2.5 align-[6px] text-sm font-semibold text-muted-foreground">/ {bytes(m.total, 0)}</span>
        </BigValue>
      </div>

      <div className="flex h-3.5 w-full gap-[2px] overflow-hidden rounded-full bg-muted" role="img" aria-label={segs.map((g) => `${g.label} ${bytes(g.v)}`).join(", ")}>
        {segs.map((g) => (
          <div
            key={g.label}
            className="h-full transition-[width] duration-700 first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(Math.max(0, g.v) / m.total) * 100}%`, background: g.color, opacity: g.label === "Livre" ? 0.25 : 1 }}
            onPointerMove={(e) => tip.show(e.clientX, e.clientY, {
              title: g.hint,
              rows: [{ label: g.label, value: `${bytes(g.v)} · ${pct((g.v / m.total) * 100)}`, color: g.color }],
            })}
            onPointerLeave={tip.hide}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-xs text-muted-foreground">
        {segs.map((g) => (
          <span key={g.label} className="inline-flex items-center gap-1.5" title={g.hint}>
            <i className="size-2 rounded-[2px]" style={{ background: g.color, opacity: g.label === "Livre" ? 0.4 : 1 }} />
            {g.label} <b className="font-mono font-medium text-foreground">{bytes(g.v)}</b>
          </span>
        ))}
      </div>

      <AreaChart
        values={history.map((h) => h.mem)}
        max={100}
        colors={["var(--c-cyan)", "var(--c-violet)"]}
        caption={`Uso · últimos ${history.length}s`}
        label="Memória"
        format={pct}
        className="h-[96px] min-h-[96px] flex-none"
      />

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between text-[13px]">
          <span className="text-muted-foreground" title="Tudo que os programas reservaram (RAM + arquivo de paginação). Se chegar ao limite, novos pedidos de memória falham.">
            Comprometida
          </span>
          <span className="font-mono tracking-[-0.03em] tnum">{bytes(m.committed)} / {bytes(m.commitLimit)}</span>
        </div>
        <Meter value={commitPct} color={heat(commitPct)} height={6} />
      </div>

      <div className="mt-auto">
        <KV k="Disponível" v={`${bytes(m.available)} · ${pct((m.available / m.total) * 100)}`} />
        <KV k="Comprimida" v={m.compressed ? bytes(m.compressed) : "—"} />
        <KV k="Pool paginado / não paginado" v={`${bytes(m.poolPaged)} / ${bytes(m.poolNonpaged)}`} />
        <KV k="Cache do sistema" v={bytes(m.cache)} />
        <KV
          k="Paginação · falhas"
          v={`${num(m.pagesPerSec)} pág/s · ${num(m.faultsPerSec)}/s`}
        />
        <KV
          k="Arquivo de paginação"
          v={pf.length ? `${bytes(pf.reduce((a, x) => a + x.used, 0))} / ${bytes(pf.reduce((a, x) => a + x.size, 0), 0)} · pico ${bytes(Math.max(...pf.map((x) => x.peak)))}` : `${num(m.pagefileUse, 1)}%`}
        />
        <KV
          k="Módulos"
          v={mods.length ? `${mods.map((x) => bytes(x.capacity, 0)).join(" + ")} · ${mods[0].type ?? ""} ${mods[0].configured} MT/s` : "—"}
        />
        {reserved > 0 && <KV k="Reservada p/ hardware" v={bytes(reserved)} />}
      </div>
    </Card>
  );
}

/* ---------------- battery ---------------- */

function BatteryCard({ s, t, className }: { s: StaticInfo | null; t: Tick; className?: string }) {
  const b = t.battery, sb = s?.battery;
  if (!b) {
    return (
      <Card className={cn("flex flex-col gap-3", className)} aria-label="Bateria">
        <CardLabel>Bateria</CardLabel>
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center text-sm text-muted-foreground">
          <Plug className="size-6" />
          Nenhuma bateria detectada — alimentação pela tomada.
        </div>
      </Card>
    );
  }
  const charging = b.charging || b.chargeRateMw > 0;
  const watts = (charging ? b.chargeRateMw : b.dischargeRateMw) / 1000;
  const full = sb?.fullChargeCapacity ?? 0;
  const health = sb?.designCapacity && full ? (full / sb.designCapacity) * 100 : null;
  const etaMin = charging
    ? b.chargeRateMw > 0 && full ? ((full - b.remainingMwh) / b.chargeRateMw) * 60 : null
    : b.runtimeMin ?? (b.dischargeRateMw > 0 ? (b.remainingMwh / b.dischargeRateMw) * 60 : null);
  const status = charging ? "Carregando" : b.online ? "Na tomada" : "Na bateria";
  const Icon = charging ? BatteryCharging : b.percent > 60 ? BatteryFull : BatteryMedium;
  const color = b.percent <= 20 ? "var(--c-orange)" : b.percent <= 40 ? "var(--c-amber)" : "var(--c-green)";
  const cells = 20, lit = Math.round((b.percent / 100) * cells);

  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Bateria">
      <CardHeader>
        <CardLabel>Bateria · {sb?.name ?? "—"}</CardLabel>
        <span
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold"
          style={{ color, background: `color-mix(in oklab, ${color} 14%, transparent)` }}
        >
          <Icon className="size-3.5" />
          {status}{watts > 0 && ` · ${num(watts, 1)} W`}
        </span>
      </CardHeader>
      <BigValue>
        <CountUp value={b.percent} format={pct} />
        <span className="ml-2.5 align-[6px] text-sm font-semibold text-muted-foreground">
          {etaMin != null && Number.isFinite(etaMin) ? `${duration(etaMin * 60)} ${charging ? "p/ 100%" : "restantes"}` : ""}
        </span>
      </BigValue>
      <div className="flex h-7 gap-[3px]" role="img" aria-label={`Carga ${b.percent}%`}>
        {Array.from({ length: cells }, (_, i) => (
          <div
            key={i}
            className={cn("flex-1 rounded-[4px] transition-colors duration-500", i >= lit && "bg-muted")}
            style={i < lit ? { background: color, opacity: 0.35 + (i / cells) * 0.65 } : undefined}
          />
        ))}
      </div>
      <div>
        <KV k="Saúde" v={health != null ? `${num(health, 1)}% · desgaste ${num(100 - health, 1)}%` : "—"} />
        <KV k="Capacidade atual / projeto" v={sb?.designCapacity ? `${num(full / 1000, 1)} / ${num(sb.designCapacity / 1000, 1)} Wh` : "—"} />
        <KV k="Energia restante" v={`${num(b.remainingMwh / 1000, 1)} Wh`} />
        <KV k="Ciclos de carga" v={sb?.cycleCount ?? "—"} />
        <KV k="Tensão" v={`${num(b.voltageMv / 1000, 2)} V`} />
        <KV k="Química · fabricante" v={[sb?.chemistry, sb?.manufacturer].filter(Boolean).join(" · ") || "—"} />
        <KV k="Plano de energia" v={t.powerPlan ?? "—"} />
      </div>
    </Card>
  );
}

/* ---------------- thermals & fans ---------------- */

function ThermalsCard({ t, lhmUrl, className }: { t: Tick; lhmUrl: string; className?: string }) {
  const tip = useTip();
  const sensors = t.sensors ?? [];
  const lhmTemps = sensors.filter((x) => x.kind === "temperature" && x.value > 0);
  const fans = sensors.filter((x) => x.kind === "fan");
  const maxRpm = React.useRef(4000);
  for (const f of fans) maxRpm.current = Math.max(maxRpm.current, f.value);

  const temps = [
    ...lhmTemps.slice(0, 7).map((x) => ({ key: `${x.hardware}/${x.name}`, name: x.name, sub: x.hardware, c: x.value })),
    ...t.thermal.filter((z) => z.celsius > 0).map((z) => ({ key: z.name, name: `Zona ACPI ${z.name}`, sub: "Windows", c: z.celsius })),
  ];

  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Temperaturas e coolers">
      <CardHeader>
        <CardLabel>Temperaturas & coolers</CardLabel>
        <Thermometer className="size-4 text-muted-foreground" />
      </CardHeader>
      <div className="flex flex-col gap-3">
        {temps.length === 0 && <p className="text-sm text-muted-foreground">Nenhum sensor de temperatura disponível.</p>}
        {temps.map((x) => (
          <div
            key={x.key}
            className="flex items-center gap-3"
            onPointerMove={(e) => tip.show(e.clientX, e.clientY, { title: x.sub, rows: [{ label: x.name, value: `${num(x.c, 1)} °C`, color: tempColor(x.c) }] })}
            onPointerLeave={tip.hide}
          >
            <span className="w-[120px] shrink-0 truncate text-[13px] text-muted-foreground">{x.name}</span>
            <Meter value={(x.c / 100) * 100} color={tempColor(x.c)} />
            <span className="w-[62px] shrink-0 text-right font-mono text-[13px] tnum">{num(x.c, 1)} °C</span>
          </div>
        ))}
      </div>
      {fans.length > 0 ? (
        <div className="mt-auto grid grid-cols-1 gap-3 sm:grid-cols-3">
          {fans.map((f: Sensor) => (
            <div key={`${f.hardware}/${f.name}`} className="flex items-center gap-3 rounded-[18px] border border-border bg-muted/40 p-3.5 dark:bg-muted/30">
              <Ring value={f.value / maxRpm.current} color="var(--c-cyan)">
                <Fan className={cn("size-4", f.value > 0 && "animate-spin")} style={{ animationDuration: `${Math.max(0.3, 2400 / Math.max(f.value, 1))}s` }} />
              </Ring>
              <div className="min-w-0">
                <div className="font-mono text-base font-medium tnum">{num(f.value)} RPM</div>
                <div className="truncate text-xs text-muted-foreground">{f.name}</div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-auto flex items-start gap-3 rounded-[18px] border border-dashed border-border p-3.5 text-xs leading-relaxed text-muted-foreground">
          <Fan className="mt-0.5 size-4 shrink-0" />
          <span>
            O Windows não expõe a rotação dos coolers sem driver. Rode o <b className="text-foreground">LibreHardwareMonitor</b> como
            administrador com <i>Options → Remote Web Server</i> ativo; o servidor lê <span className="font-mono">{lhmUrl}</span> e mostra RPM,
            temperatura real do CPU/GPU/SSD e potência aqui.
          </span>
        </div>
      )}
    </Card>
  );
}

/* ---------------- GPU ---------------- */

function GpuCard({ s, t, history, className }: { s: StaticInfo | null; t: Tick; history: Snapshot["history"]; className?: string }) {
  const g = s?.gpus[0];
  const engines = React.useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(t.gpu?.engines ?? {})) {
      const base = k.replace(/\s+\d+$/, "").replace(/^High Priority /, "");
      out[base] = Math.max(out[base] ?? 0, v);
    }
    const order = ["3D", "Compute", "Video Decode", "Video Encode", "Video Codec", "Copy"];
    return order.filter((k) => k in out).map((k) => ({ name: k, v: out[k] })).slice(0, 5);
  }, [t.gpu]);
  const lhmGpu = (t.sensors ?? []).filter((x) => /gpu/i.test(x.hardware) && (x.kind === "temperature" || x.kind === "power" || x.kind === "clock"));

  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="GPU">
      <div>
        <CardLabel className="truncate" title={g?.name}>GPU · {g?.name?.replace(/\(TM\)|\(R\)/g, "") ?? "—"}</CardLabel>
        <BigValue>
          <CountUp value={t.gpu?.load ?? 0} format={pct} />
        </BigValue>
      </div>
      <AreaChart values={history.map((h) => h.gpu)} max={100} colors={["var(--c-violet)", "var(--c-pink)"]} label="GPU" format={pct} axis={false} className="h-[70px] min-h-[70px] flex-none" />
      <div className="flex flex-col gap-2.5">
        {engines.map((e) => (
          <div key={e.name} className="flex items-center gap-3 text-xs">
            <span className="w-[88px] shrink-0 truncate text-muted-foreground">{e.name}</span>
            <Meter value={e.v} color="var(--c-violet)" height={6} />
            <span className="w-10 shrink-0 text-right font-mono tnum">{pct(e.v)}</span>
          </div>
        ))}
      </div>
      <div className="mt-auto">
        <KV k="Memória dedicada" v={bytes(t.gpu?.dedicated)} />
        <KV k="Compartilhada" v={bytes(t.gpu?.shared)} />
        {lhmGpu.slice(0, 3).map((x) => <KV key={x.name} k={x.name} v={`${num(x.value, 1)} ${x.unit}`} />)}
        <KV k="Driver" v={g?.driver ?? "—"} />
        <KV k="Tela" v={g ? `${g.width}×${g.height} @ ${g.refresh} Hz` : "—"} />
      </div>
    </Card>
  );
}

/* ---------------- cores ---------------- */

function CoresCard({ s, t, history, className }: { s: StaticInfo | null; t: Tick; history: Snapshot["history"]; className?: string }) {
  const tip = useTip();
  const peak = Math.max(0, ...t.cpu.cores.map((c) => c.mhz));
  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Núcleos">
      <CardHeader>
        <CardLabel>Núcleos lógicos · uso / frequência</CardLabel>
        <span className="font-mono text-xs text-muted-foreground">pico {ghz(peak)}</span>
      </CardHeader>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {t.cpu.cores.map((c) => {
          const parked = c.mhz === 0;
          return (
            <div
              key={c.id}
              className="flex flex-col gap-2 rounded-[14px] bg-muted p-3"
              onPointerMove={(e) => tip.show(e.clientX, e.clientY, {
                title: `Thread #${c.id}${s ? ` · núcleo ${Math.floor(c.id / (s.cpu.threads / s.cpu.cores))}` : ""}`,
                rows: [
                  { label: "Uso", value: pct(c.load), color: heat(c.load) },
                  { label: "Utilidade", value: pct(c.util) },
                  { label: "Frequência", value: parked ? "estacionado" : ghz(c.mhz) },
                ],
              })}
              onPointerLeave={tip.hide}
            >
              <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
                <span>#{c.id}</span>
                <span>{parked ? "zz" : `${num(c.mhz / 1000, 2)}G`}</span>
              </div>
              <div className={cn("font-mono text-xl font-medium leading-none tracking-[-0.04em] tnum", parked && "text-muted-foreground")}>
                {pct(c.load)}
              </div>
              <Meter value={c.load} color={heat(c.load)} height={4} className="bg-border" />
            </div>
          );
        })}
      </div>
      <AreaChart
        values={history.map((h) => h.mhz)}
        max={s ? Math.max(s.cpu.maxMhz * 1.4, peak) : undefined}
        colors={["var(--c-amber)", "var(--c-orange)"]}
        caption="Frequência média"
        label="Frequência"
        format={ghz}
        className="min-h-[120px]"
      />
    </Card>
  );
}

/* ---------------- storage ---------------- */

function DisksCard({ s, t, className }: { s: StaticInfo | null; t: Tick; className?: string }) {
  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Armazenamento">
      <CardHeader>
        <CardLabel>Armazenamento</CardLabel>
        <HardDrive className="size-4 text-muted-foreground" />
      </CardHeader>
      {t.volumes.map((v) => {
        const used = v.size - v.free;
        const io = t.disk.find((d) => d.name.includes(v.id));
        return (
          <div key={v.id} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="truncate">{v.id} {v.label && <span className="text-muted-foreground">· {v.label}</span>}</span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{bytes(used, 0)} / {bytes(v.size, 0)}</span>
            </div>
            <Meter value={(used / v.size) * 100} color="linear-gradient(90deg, var(--c-violet), var(--c-cyan))" />
            <div className="font-mono text-[11px] text-muted-foreground">
              {io ? `L ${rate(io.read)} · E ${rate(io.write)} · ativo ${pct(io.busy)}` : `${v.fs} · livre ${bytes(v.free)}`}
            </div>
          </div>
        );
      })}
      {s?.disks.map((d) => (
        <KV key={d.model} k={[d.media, d.bus].filter(Boolean).join(" · ") || "Disco"} v={`${d.model} · ${d.health ?? ""}`} className="mt-auto" />
      ))}
    </Card>
  );
}

/* ---------------- network ---------------- */

function NetworkCard({ t, history, lan, className }: { t: Tick; history: Snapshot["history"]; lan: Snapshot["lan"]; className?: string }) {
  const active = [...t.net].sort((a, b) => b.rx + b.tx - (a.rx + a.tx) || b.bandwidth - a.bandwidth)[0];
  const rx = t.net.reduce((a, n) => a + n.rx, 0), tx = t.net.reduce((a, n) => a + n.tx, 0);
  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Rede">
      <CardHeader>
        <CardLabel className="truncate" title={active?.name}>Rede · {active ? `${num(active.bandwidth / 1e6)} Mb/s link` : "—"}</CardLabel>
        <span className="shrink-0 font-mono text-xs text-muted-foreground">{lan[0]?.address ?? ""}</span>
      </CardHeader>
      <div className="grid grid-cols-2 gap-4">
        {[
          { icon: ArrowDown, v: rx, label: "Download", color: "text-c-cyan" },
          { icon: ArrowUp, v: tx, label: "Upload", color: "text-c-pink" },
        ].map(({ icon: I, v, label, color }) => (
          <div key={label} className="flex items-center gap-2.5">
            <I className={cn("size-[18px] shrink-0", color)} />
            <div className="min-w-0">
              <div className="truncate font-mono text-xl font-medium tracking-[-0.04em] tnum"><CountUp value={v} format={bits} /></div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </div>
          </div>
        ))}
      </div>
      {t.ping && (
        <div
          className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-xs text-muted-foreground"
          title={`Tempo para abrir uma conexão com ${t.ping.target} · jitter ${num(t.ping.jitter, 0)} ms`}
        >
          <span>Latência</span>
          <span className="whitespace-nowrap font-mono tnum">
            <b className="text-[13px] font-medium" style={{ color: t.ping.ms == null ? "var(--c-orange)" : t.ping.ms > 150 ? "var(--c-amber)" : "var(--foreground)" }}>
              {t.ping.ms == null ? "sem resposta" : `${num(t.ping.ms, 0)} ms`}
            </b>
            {" · "}perda {num(t.ping.loss, 0)}%
          </span>
        </div>
      )}
      <MirrorWave
        up={history.map((h) => h.rx)}
        down={history.map((h) => h.tx)}
        labels={["Download", "Upload"]}
        colors={{ up: ["var(--c-violet)", "var(--c-cyan)"], down: ["var(--c-amber)", "var(--c-pink)"] }}
        format={bits}
        className="min-h-[96px]"
      />
    </Card>
  );
}

/* ---------------- processes ---------------- */

function ProcessesCard({ t, className }: { t: Tick; className?: string }) {
  const [by, setBy] = React.useState<"cpu" | "mem">("cpu");
  const [pick, setPick] = React.useState<Proc | null>(null);
  const [all, setAll] = React.useState(false);
  const list = by === "cpu" ? t.processes : t.topMem ?? [];
  const total = t.memory.total;
  return (
    <Card className={cn("flex flex-col gap-3", className)} aria-label="Processos">
      <CardHeader>
        <CardLabel>Processos · top {by === "cpu" ? "CPU" : "RAM"}</CardLabel>
        <div className="inline-flex rounded-lg bg-muted p-0.5 text-[11px] font-semibold" role="tablist" aria-label="Ordenar processos por">
          {([["cpu", "CPU", Cpu], ["mem", "RAM", MemoryStick]] as const).map(([k, label, I]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={by === k}
              onClick={() => setBy(k)}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                by === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <I className="size-3.5" />
              {label}
            </button>
          ))}
        </div>
      </CardHeader>
      <table className="w-full table-fixed border-collapse text-[13px]">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="pb-2 text-left font-medium">Nome</th>
            <th className="w-16 pb-2 text-right font-medium">CPU</th>
            <th className="w-20 pb-2 text-right font-medium">RAM</th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.pid} className="group cursor-pointer border-t border-border hover:bg-muted/50" onClick={() => setPick(p)}>
              <td className="py-[9px] pr-2" title={`PID ${p.pid} · clique para encerrar`}>
                <button
                  type="button"
                  className="flex w-full min-w-0 items-center gap-1.5 text-left outline-none focus-visible:underline"
                  onClick={(e) => { e.stopPropagation(); setPick(p); }}
                  aria-label={`Encerrar ${p.name} (PID ${p.pid})`}
                >
                  <span className="truncate">{p.name}</span>
                  <XCircle className="size-3.5 shrink-0 text-c-orange opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" />
                </button>
                {by === "mem" && <Meter value={(p.mem / Math.max(1, list[0]?.mem ?? 1)) * 100} color="var(--c-violet)" height={3} className="mt-1" />}
              </td>
              <td className="py-[9px] text-right font-mono tnum" style={{ color: p.cpu > 10 ? "var(--c-orange)" : undefined }}>{num(p.cpu, 1)}%</td>
              <td
                className={cn("py-[9px] text-right font-mono tnum", by === "cpu" && "text-muted-foreground")}
                title={`${pct((p.mem / total) * 100)} da RAM`}
              >
                {bytes(p.mem, 0)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        onClick={() => setAll(true)}
        className="mt-auto inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border text-[13px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ListTree className="size-3.5" />
        Todos os {t.processCount} processos · encerrar
      </button>
      {pick && <EndProcessDialog proc={pick} onClose={() => setPick(null)} />}
      {all && <AllProcessesDialog onClose={() => setAll(false)} />}
    </Card>
  );
}

/* ---------------- system strip ---------------- */

function SystemStrip({ s, t, snap, version, className }: { s: StaticInfo | null; t: Tick; snap: Snapshot; version: string; className?: string }) {
  const items = [
    ["Fabricante", s ? `${s.system.manufacturer} ${s.system.model}` : "—"],
    ["BIOS", s?.system.bios ?? "—"],
    ["Sistema", s ? `${s.os.version} · ${s.os.arch}` : "—"],
    ["Último boot", s ? new Date(s.os.boot).toLocaleString("pt-BR") : "—"],
    ["Socket", s?.cpu.socket ?? "—"],
    ["Amostragem", `${t.sampleMs} ms · PC Monitor ${version}`],
    ["LibreHardwareMonitor", snap.lhm.connected ? "conectado" : "não detectado"],
    ["Endereços", snap.lan.map((a) => a.address).join(", ") || "—"],
  ];
  return (
    <Card className={cn("grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4", className)} aria-label="Sistema">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <div className="text-xs text-muted-foreground">{k}</div>
          <div className="mt-1 truncate font-mono text-[13px] tracking-[-0.03em]" title={v}>{v}</div>
        </div>
      ))}
    </Card>
  );
}

/* ---------------- the bento ---------------- */

export function SystemBento({ snap, connected, me, onDesk, onPair }: { snap: Snapshot; connected: boolean; me: Me; onDesk: () => void; onPair: () => void }) {
  const t = snap.latest!;
  const s = snap.static;
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => { const r = requestAnimationFrame(() => setShown(true)); return () => cancelAnimationFrame(r); }, []);
  const e = (i: number) => enterClass(shown, i);

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <Header snap={snap} t={t} connected={connected} me={me} onDesk={onDesk} onPair={onPair} />
      <div className="mt-4 grid grid-cols-12 gap-4">
        <CpuCard s={s} t={t} history={snap.history} className={cn("col-span-12 lg:col-span-7", e(0))} />
        <MemoryCard s={s} t={t} history={snap.history} className={cn("col-span-12 lg:col-span-5", e(1))} />
        <BatteryCard s={s} t={t} className={cn("col-span-12 md:col-span-6 xl:col-span-4", e(2))} />
        <ThermalsCard t={t} lhmUrl={snap.lhm.url} className={cn("col-span-12 md:col-span-6 xl:col-span-5", e(3))} />
        <GpuCard s={s} t={t} history={snap.history} className={cn("col-span-12 md:col-span-6 xl:col-span-3", e(4))} />
        <CoresCard s={s} t={t} history={snap.history} className={cn("col-span-12 md:col-span-6 xl:col-span-5", e(0))} />
        <div className={cn("col-span-12 flex flex-col gap-4 md:col-span-6 xl:col-span-3", e(1))}>
          <DisksCard s={s} t={t} />
          <NetworkCard t={t} history={snap.history} lan={snap.lan} className="flex-1" />
        </div>
        <ProcessesCard t={t} className={cn("col-span-12 md:col-span-6 xl:col-span-4", e(2))} />
        <QuotasCard t={t} className={cn("col-span-12", e(3))} />
        <SystemStrip s={s} t={t} snap={snap} version={me.version} className={cn("col-span-12", e(4))} />
      </div>
    </div>
  );
}

export default SystemBento;
