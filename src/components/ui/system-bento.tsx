import * as React from "react";
import {
  ArrowDown, ArrowUp, BatteryCharging, BatteryFull, BatteryMedium, Cpu, Fan, HardDrive, Moon,
  ListTree, Maximize2, MemoryStick, Plug, QrCode, RefreshCw, Sun, Thermometer, Unlink, Users, Wifi, WifiOff, XCircle,
} from "lucide-react";
import { BigValue, Card, CardHeader, CardLabel, KV, Pill } from "@/components/ui/card";
import { lhmReadings } from "@/lib/sensors";
import { linkSpeed, netTypeIcon, netTypeLabel, primaryAdapter, wifiSummary } from "@/lib/net";
import { AreaChart, CountUp, Meter, MirrorWave, Ring, heat, tempColor, useTip } from "@/components/ui/charts";
import { bits, bytes, clamp, cn, duration, num, rate, versionLabel } from "@/lib/utils";
import { QuotasCard } from "@/components/ui/quotas";
import { AlertsBar } from "@/components/ui/alerts";
import { NotifyControl } from "@/components/ui/notify";
import { UpdateBar, UpdateCheck, useUpdate } from "@/components/ui/update";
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

const OEM_JUNK = /to be filled|system product name|default string|not applicable|^system$|^none$|^o\.?e\.?m\.?$/i;

/** Model shown under the hostname; home-built PCs carry placeholder text, so fall back to the motherboard. */
function systemName(s: StaticInfo | null) {
  const ok = (x?: string) => (x && !OEM_JUNK.test(x.trim()) ? x.trim() : "");
  return ok(s?.system.family) || ok(s?.system.model) || (s?.system.board ? `Placa-mãe ${s.system.board}` : "");
}

function Header({ snap, t, connected, me, update, onDesk, onPair }: { snap: Snapshot; t: Tick; connected: boolean; me: Me; update: ReturnType<typeof useUpdate>; onDesk: () => void; onPair: () => void }) {
  const s = snap.static;
  const { dark, toggle } = useTheme();
  const lan = snap.lan[0];
  const primary = primaryAdapter(t, snap.lan);
  const NetIcon = primary ? netTypeIcon[primary.type] : Wifi;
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
          {[systemName(s), s?.os.caption && `${s.os.caption.replace("Microsoft ", "")} ${s.os.build}`, `ligado há ${duration(t.uptime)}`]
            .filter(Boolean).join(" · ")}
        </p>
        <p className="mt-0.5 text-[12px] text-muted-foreground/70" title="Versão do PC Monitor e data em que ela foi gerada">
          {versionLabel(me.version, __BUILD_DATE__)}
          {me.local && <UpdateCheck update={update} />}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {lan && (
          <Pill
            title={`Endereço IP deste computador (o PC monitorado)${primary ? ` via ${netTypeLabel[primary.type]}` : ""}. Abra-o em qualquer aparelho da mesma rede.`}
          >
            <NetIcon className="size-3.5 text-c-green" />
            <span className="font-sans text-muted-foreground">IP do PC monitorado</span>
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
          <>
            <NotifyControl buttonClass={iconBtn} />
            <ForgetButton />
          </>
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
          <dl className="mt-3 flex flex-col gap-1.5 text-xs text-muted-foreground">
            {([
              ["Base", s ? ghz(s.cpu.maxMhz) : "—"],
              ["Núcleos", s ? `${s.cpu.cores}C/${s.cpu.threads}T` : "—"],
              ["Utilidade", pct(t.cpu.util)],
              ["Cache L3", s ? `${num(s.cpu.l3 / 1024)} MB` : "—"],
              ["Processos", t.processCount],
            ] as const).map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-3">
                <dt>{k}</dt>
                <dd className="font-mono font-medium text-foreground tnum">{v}</dd>
              </div>
            ))}
          </dl>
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
  const slots = s?.memory.slots ?? null;
  const freeSlots = slots != null ? Math.max(0, slots - mods.length) : null;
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
          k="Slots de memória"
          v={slots != null
            ? `${slots} no total · ${mods.length} ${mods.length === 1 ? "ocupado" : "ocupados"} · ${freeSlots} ${freeSlots === 1 ? "livre" : "livres"}`
            : `${mods.length} ${mods.length === 1 ? "pente" : "pentes"} instalados`}
        />
        <KV
          k="Pentes instalados"
          v={mods.length ? `${mods.length} · ${mods.map((x) => bytes(x.capacity, 0)).join(" + ")} = ${bytes(s?.memory.installed ?? 0, 0)}` : "—"}
        />
        {mods.map((x, i) => {
          const where = [x.bank?.replace(/^P\d+\s+/i, "").replace(/channel/i, "Canal"), x.slot].filter(Boolean).join(" · ") || `Pente ${i + 1}`;
          const speed = x.speed && x.configured && x.speed !== x.configured ? `${x.configured} MT/s (suporta ${x.speed})` : `${x.configured || x.speed} MT/s`;
          return (
            <KV
              key={i}
              wrap
              k={<span className="pl-3">{where}</span>}
              v={<span title={[x.manufacturer, x.partNumber, x.formFactor].filter(Boolean).join(" · ")}>
                {[`${bytes(x.capacity, 0)} ${x.type ?? ""}`.trim(), speed, x.partNumber].filter(Boolean).join(" · ")}
              </span>}
            />
          );
        })}
        <KV
          k={<span title="Valor informado pela BIOS (tabela SMBIOS). Em alguns PCs ele é conservador ou impreciso; confira no manual da placa-mãe ou do notebook.">Capacidade máxima suportada</span>}
          v={s?.memory.maxCapacity ? bytes(s.memory.maxCapacity, 0) : "—"}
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

/**
 * ACPI thermal zones are named by the BIOS maker (TZ01, TZS0, CPUZ…) with no standard meaning.
 * Translate the conventions that do exist and call the rest what they are: sensors on the motherboard.
 */
const ZONE_NAMES: [RegExp, string][] = [
  [/cpu|proc/i, "Processador"], [/gfx|gpu|vga/i, "Placa de vídeo"], [/bat/i, "Bateria"],
  [/skin|skn/i, "Superfície do notebook"], [/chg|chrg/i, "Carregador"], [/pch|chip/i, "Chipset"],
  [/ssd|nvm|hdd|dsk/i, "Disco"], [/wlan|wifi/i, "Wi-Fi"], [/mem|dimm|ddr/i, "Memória"],
  [/ext|amb|loc/i, "Ar interno"], [/fan/i, "Ventoinha"],
];
const LHM_NAMES: [RegExp, string][] = [
  [/^cpu package$/i, "Processador (encapsulamento)"], [/tctl|tdie|^core \(|^cpu core$/i, "Processador"],
  [/^gpu vr soc$/i, "Placa de vídeo (regulador de tensão)"], [/^gpu vr mem$/i, "Placa de vídeo (regulador da memória)"],
  [/^core max$/i, "Processador (núcleo mais quente)"], [/^core average$/i, "Processador (média dos núcleos)"],
  [/^gpu core$/i, "Placa de vídeo (núcleo)"], [/hot ?spot/i, "Placa de vídeo (ponto mais quente)"],
  [/^gpu memory|memory junction/i, "Memória da placa de vídeo"], [/^temperature( #?\d+)?$/i, ""],
];

function zoneLabels(zones: Tick["thermal"]) {
  let n = 0;
  return zones.map((z) => {
    const hit = ZONE_NAMES.find(([re]) => re.test(z.name));
    return hit ? hit[1] : `Sensor da placa-mãe ${++n}`;
  });
}

function sensorLabel(x: Sensor) {
  const dimm = x.name.match(/^DIMM #?(\d+)$/i);
  if (dimm) return `Memória RAM · pente ${Number(dimm[1]) + 1}`;
  if (/composite/i.test(x.name)) return `Disco · ${x.hardware}`;
  const hit = LHM_NAMES.find(([re]) => re.test(x.name));
  if (!hit) return x.name;
  // Generic names ("Temperature") take the hardware's name instead, e.g. the SSD model.
  return hit[1] || x.hardware;
}

function ThermalsCard({ t, lhmUrl, lhmOn, className }: { t: Tick; lhmUrl: string; lhmOn: boolean; className?: string }) {
  const tip = useTip();
  const sensors = t.sensors ?? [];
  const lhmTemps = lhmReadings(sensors);
  const fans = sensors.filter((x) => x.kind === "fan");
  const maxRpm = React.useRef(4000);
  for (const f of fans) maxRpm.current = Math.max(maxRpm.current, f.value);

  const zones = t.thermal.filter((z) => z.celsius > 0);
  const zoneNames = zoneLabels(zones);
  const temps = [
    ...lhmTemps.slice(0, 7).map((x) => ({ key: `${x.hardware}/${x.name}`, name: sensorLabel(x), sub: `${x.hardware} · ${x.name}`, c: x.value })),
    ...zones.map((z, i) => ({
      key: z.name, name: zoneNames[i], c: z.celsius,
      sub: `Zona térmica ACPI "${z.name}", definida pelo fabricante da placa-mãe; o Windows não informa onde ela fica.`,
    })),
  ];
  const hottest = temps.reduce<(typeof temps)[number] | null>((a, x) => (!a || x.c > a.c ? x : a), null);

  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Temperaturas e coolers">
      <div>
        <CardHeader>
          <CardLabel>Temperaturas{fans.length > 0 && " & coolers"}</CardLabel>
          <Thermometer className="size-4 text-muted-foreground" />
        </CardHeader>
        {hottest ? (
          <>
            <BigValue><span style={{ color: tempColor(hottest.c) }}>{num(hottest.c, 0)}°C</span></BigValue>
            <div className="mt-1 truncate text-xs text-muted-foreground">mais quente · {hottest.name}</div>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Nenhum sensor de temperatura disponível.</p>
        )}
      </div>
      <div className="flex flex-col gap-3">
        {temps.map((x) => (
          <div
            key={x.key}
            className="flex flex-col gap-1.5"
            onPointerMove={(e) => tip.show(e.clientX, e.clientY, { title: x.sub, rows: [{ label: x.name, value: `${num(x.c, 1)} °C`, color: tempColor(x.c) }] })}
            onPointerLeave={tip.hide}
          >
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="truncate text-muted-foreground">{x.name}</span>
              <span className="shrink-0 font-mono tnum">{num(x.c, 0)} °C</span>
            </div>
            <Meter value={x.c} color={tempColor(x.c)} height={5} />
          </div>
        ))}
      </div>
      {fans.length > 0 ? (
        <div className="mt-auto grid grid-cols-1 gap-3 sm:grid-cols-2">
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
      ) : lhmOn ? (
        <p className="mt-auto flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <Fan className="mt-0.5 size-3.5 shrink-0" />
          <span>LibreHardwareMonitor conectado. Nenhum cooler informado, o que é comum em notebooks, onde o fabricante controla as ventoinhas.</span>
        </p>
      ) : (
        <p
          className="mt-auto flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"
          title={`Rode o LibreHardwareMonitor como administrador com Options → Remote Web Server ativo; o PC Monitor lê ${lhmUrl}.`}
        >
          <Fan className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Coolers e temperatura real de CPU, GPU e SSD: instale o{" "}
            <a
              href="https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/latest"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
            >
              LibreHardwareMonitor
            </a>
            , rode como administrador e ative <i>Options → Remote Web Server</i>.
          </span>
        </p>
      )}
    </Card>
  );
}

/* ---------------- GPU ---------------- */

const ENGINE_ORDER = ["3D", "Compute", "Cuda", "Video Decode", "Video Encode", "Video Codec", "Copy"];
const ENGINE_LABEL: Record<string, string> = { Cuda: "CUDA" };
const gpuName = (n?: string) => n?.replace(/\((TM|R)\)/gi, "").replace(/\s+/g, " ").trim() ?? "";

type GpuView = {
  key: string; name: string; vendor?: string; vram?: number; driver?: string; display?: string;
  load: number; engines: Record<string, number>; dedicated: number; shared: number; history: number[];
};

/** One entry per physical GPU when the agent reports LUIDs; otherwise the old single, aggregated view. */
function useGpus(s: StaticInfo | null, t: Tick, history: Snapshot["history"]): GpuView[] {
  const display = (g: StaticInfo["gpus"][number]) => (g.width ? `${g.width}×${g.height} @ ${g.refresh} Hz` : undefined);
  const live = new Set((t.gpuList ?? []).map((x) => x.luid));
  // Windows can list one card twice (e.g. in a Remote Desktop session); keep the copy that has counters.
  const list = (s?.gpus ?? []).filter((g, _, all) =>
    g.luid && (live.has(g.luid) || !all.some((o) => o !== g && o.name === g.name && o.luid && live.has(o.luid))));
  if (list.length && t.gpuList) {
    return list
      .map((g) => {
        const live = t.gpuList!.find((x) => x.luid === g.luid);
        return {
          key: g.luid!, name: gpuName(g.name), vendor: g.vendor, vram: g.vram, driver: g.driver, display: display(g),
          load: live?.load ?? 0, engines: live?.engines ?? {}, dedicated: live?.dedicated ?? 0, shared: live?.shared ?? 0,
          history: history.map((h) => h.gpuBy?.[g.luid!] ?? 0),
        };
      })
      .sort((a, b) => (b.vram ?? 0) - (a.vram ?? 0));
  }
  const g = s?.gpus[0];
  return [{
    key: "all", name: gpuName(g?.name) || "—", driver: g?.driver, display: g ? display(g) : undefined,
    load: t.gpu?.load ?? 0, engines: t.gpu?.engines ?? {}, dedicated: t.gpu?.dedicated ?? 0, shared: t.gpu?.shared ?? 0,
    history: history.map((h) => h.gpu),
  }];
}

function GpuPanel({ g, t, single }: { g: GpuView; t: Tick; single: boolean }) {
  const engines = React.useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(g.engines)) {
      // AMD/Intel say "Compute 0" / "Video Decode"; NVIDIA says "Compute_0" / "VideoDecode".
      const base = k.replace(/[\s_]+\d+$/, "").replace(/^High Priority /, "").replace(/^Video(?=[A-Z])/, "Video ");
      out[base] = Math.max(out[base] ?? 0, v);
    }
    return ENGINE_ORDER.filter((k) => k in out).map((k) => ({ name: ENGINE_LABEL[k] ?? k, v: out[k] })).slice(0, 6);
  }, [g.engines]);
  const norm = (x: string) => gpuName(x).toLowerCase();
  const lhm = (t.sensors ?? []).filter((x) =>
    (x.kind === "temperature" || x.kind === "power" || x.kind === "clock") &&
    (single ? /gpu|radeon|geforce|nvidia|arc|graphics/i.test(x.hardware) : norm(x.hardware).includes(norm(g.name)) || norm(g.name).includes(norm(x.hardware))));

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div>
        <CardLabel className="truncate" title={g.name}>
          {single ? "GPU · " : ""}{g.name}
          {g.vendor && !single && <span className="ml-1.5 text-muted-foreground/70">· {g.vram ? `${bytes(g.vram, 0)} VRAM` : g.vendor}</span>}
        </CardLabel>
        <BigValue>
          <CountUp value={g.load} format={pct} />
        </BigValue>
      </div>
      <AreaChart values={g.history} max={100} colors={["var(--c-violet)", "var(--c-pink)"]} label={g.name} format={pct} axis={false} className="h-[70px] min-h-[70px] flex-none" />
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
        <KV k="Memória dedicada" v={g.vram ? `${bytes(g.dedicated)} / ${bytes(g.vram, 0)}` : bytes(g.dedicated)} />
        <KV k="Compartilhada" v={bytes(g.shared)} />
        {lhm.slice(0, 3).map((x) => <KV key={x.name} k={x.name} v={`${num(x.value, 1)} ${x.unit}`} />)}
        <KV k="Driver" v={g.driver ?? "—"} />
        <KV k="Tela" v={g.display ?? "sem monitor ligado"} />
      </div>
    </div>
  );
}

function GpuCard({ s, t, history, className }: { s: StaticInfo | null; t: Tick; history: Snapshot["history"]; className?: string }) {
  const gpus = useGpus(s, t, history);
  const single = gpus.length === 1;
  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="GPU">
      {!single && <CardLabel>Placas de vídeo · {gpus.length}</CardLabel>}
      <div className={cn("grid flex-1 gap-6", !single && "sm:grid-cols-2")}>
        {gpus.map((g) => <GpuPanel key={g.key} g={g} t={t} single={single} />)}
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
        className="min-h-[160px] flex-1"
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
      {s?.disks.map((d, i) => (
        <KV key={`${d.model}-${i}`} k={[d.media, d.bus].filter(Boolean).join(" · ") || "Disco"} v={`${d.model} · ${d.health ?? ""}`} className={i === 0 ? "mt-auto" : undefined} />
      ))}
    </Card>
  );
}

/* ---------------- network ---------------- */

function NetworkCard({ t, history, lan, className }: { t: Tick; history: Snapshot["history"]; lan: Snapshot["lan"]; className?: string }) {
  const active = [...t.net].sort((a, b) => b.rx + b.tx - (a.rx + a.tx) || b.bandwidth - a.bandwidth)[0];
  const rx = t.net.reduce((a, n) => a + n.rx, 0), tx = t.net.reduce((a, n) => a + n.tx, 0);
  const pa = primaryAdapter(t, lan);
  const Icon = pa ? netTypeIcon[pa.type] : null;
  const others = (t.adapters ?? []).filter((a) => a !== pa && a.type !== "virtual" && a.type !== "bluetooth");
  const ip = pa?.ipv4[0] ?? lan[0]?.address;
  return (
    <Card className={cn("flex flex-col gap-4", className)} aria-label="Rede">
      <CardHeader>
        <CardLabel className="flex min-w-0 items-center gap-1.5" title={pa?.description ?? active?.name}>
          {Icon && <Icon className="size-3.5 shrink-0 text-c-green" />}
          <span className="truncate">Rede · {pa ? netTypeLabel[pa.type] : "—"}</span>
        </CardLabel>
        <span className="shrink-0 font-mono text-xs text-muted-foreground" title="Velocidade do link">
          {pa ? linkSpeed(pa.speed) : active ? `${num(active.bandwidth / 1e6)} Mb/s` : ""}
        </span>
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
      <div>
        {pa && <KV wrap k="Adaptador" v={<span title={[pa.name, pa.mac && `MAC ${pa.mac}`].filter(Boolean).join(" · ")}>{pa.description}</span>} />}
        {pa?.wifi && <KV wrap k="Wi-Fi" v={<span title={[pa.wifi.channel && `canal ${pa.wifi.channel}`, pa.wifi.rssi != null && `RSSI ${pa.wifi.rssi} dBm`].filter(Boolean).join(" · ")}>{wifiSummary(pa.wifi)}</span>} />}
        <KV k={<span title="Endereço deste computador na rede local">IP deste PC</span>} v={ip ? `${ip}${pa?.prefix != null ? `/${pa.prefix}` : ""}${pa?.dhcp ? " · DHCP" : pa?.dhcp === false ? " · fixo" : ""}` : "—"} />
        <KV k={<span title="Roteador por onde este PC sai para a internet">Gateway</span>} v={pa?.gateway.join(", ") || "—"} />
        {pa && <KV wrap k="DNS" v={pa.dns.join(", ") || "—"} />}
        {others.length > 0 && (
          <KV wrap k="Outros adaptadores" v={others.map((a) => `${netTypeLabel[a.type].replace(" (cabo)", "")} ${a.up ? "conectado" : "desconectado"}`).join(" · ")} />
        )}
      </div>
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
    ["Fabricante", [s?.system.manufacturer, s?.system.model].filter((x) => x && !OEM_JUNK.test(x)).join(" ") || "—"],
    ["Placa-mãe", s?.system.board || "—"],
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
  const update = useUpdate();

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <Header snap={snap} t={t} connected={connected} me={me} update={update} onDesk={onDesk} onPair={onPair} />
      <UpdateBar update={update} local={me.local} className="mt-4" />
      <AlertsBar alerts={t.alerts} className="mt-4" />
      <div className="mt-4 grid grid-cols-12 gap-4">
        {/* Left: everything about the processor, then the GPU. When this column is the shorter one, the spare height
            goes 3:2 to the usage and frequency charts; when it is the taller one, storage stretches on the right. */}
        <div className="col-span-12 flex flex-col gap-4 lg:col-span-7">
          <CpuCard s={s} t={t} history={snap.history} className={cn("min-h-[300px] grow-[3]", e(0))} />
          <CoresCard s={s} t={t} history={snap.history} className={cn("grow-[2]", e(1))} />
          <GpuCard s={s} t={t} history={snap.history} className={e(2)} />
        </div>
        {/* Right: memory, processes, storage. */}
        <div className="col-span-12 flex flex-col gap-4 lg:col-span-5">
          <MemoryCard s={s} t={t} history={snap.history} className={e(1)} />
          <ProcessesCard t={t} className={e(2)} />
          <DisksCard s={s} t={t} className={cn("flex-1", e(3))} />
        </div>
        {/* Other hardware. */}
        {/* Desktops have no battery: network and temperatures split the row instead of leaving an empty card. */}
        <NetworkCard t={t} history={snap.history} lan={snap.lan} className={cn("col-span-12 md:col-span-6", t.battery ? "xl:col-span-5" : "xl:col-span-7", e(3))} />
        {t.battery && <BatteryCard s={s} t={t} className={cn("col-span-12 md:col-span-6 xl:col-span-4", e(4))} />}
        <ThermalsCard t={t} lhmUrl={snap.lhm.url} lhmOn={snap.lhm.connected} className={cn("col-span-12", t.battery ? "xl:col-span-3" : "md:col-span-6 xl:col-span-5", e(4))} />
        <QuotasCard t={t} className={cn("col-span-12", e(0))} />
        <SystemStrip s={s} t={t} snap={snap} version={me.version} className={cn("col-span-12", e(4))} />
      </div>
    </div>
  );
}

export default SystemBento;
