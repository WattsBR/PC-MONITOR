// Alerts: checked on the server at every sample, so they fire even with no page open.
// Each rule has a raise threshold, a lower clear threshold (so a value hovering at the limit
// doesn't flap) and, where spikes are normal, a time it must stay over the limit first.
// Thresholds are fixed for now; the dashboard and the tray app only display the result.

const GB = 1024 ** 3;

export const LIMITS = {
  temp: { raise: 90, clear: 85, delayMs: 10_000 },
  // Same rule as the "Pressão crítica" badge of the memory card (src/components/ui/system-bento.tsx).
  memory: { availPct: 5, commitPct: 95, clearAvailPct: 8, clearCommitPct: 92, delayMs: 5_000 },
  // Free space below 10% of the drive, capped at 20 GB so a big HDD doesn't alert with hundreds of GB free.
  disk: { pct: 10, capBytes: 20 * GB, clearFactor: 1.2 },
  quota: { raise: 90, clear: 85 },
};

const nf = (d) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const num = (v, d = 0) => nf(d).format(v);
const bytes = (b) => (b >= 1000 * GB ? `${num(b / 1024 / GB, 1)} TB` : `${num(b / GB, b >= 100 * GB ? 0 : 1)} GB`);
const when = (ms) => new Date(ms).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" });

/** LHM also publishes alarm limits and sensor resolution in °C; mirrors src/lib/sensors.ts. */
const NOT_A_READING = /limit|resolution|warning|critical|threshold|tj ?max|distance/i;

function temperatures(sample) {
  const lhm = (sample.sensors ?? []).filter((x) => x.kind === "temperature" && x.value > 0 && !NOT_A_READING.test(x.name));
  const composite = new Set(lhm.filter((x) => /composite/i.test(x.name)).map((x) => x.hardware));
  return [
    ...lhm
      .filter((x) => !(composite.has(x.hardware) && /^temperature #?\d+$/i.test(x.name)))
      .map((x) => ({ name: [x.hardware, x.name].filter(Boolean).join(" · "), celsius: x.value })),
    ...(sample.thermal ?? []).filter((z) => z.celsius > 0).map((z) => ({ name: z.name, celsius: z.celsius })),
  ];
}

/* Each rule returns candidates: { id, kind, level, title, detail, over, hold, delayMs }.
   over = past the raise threshold; hold = still past the clear threshold. */

function tempRule(sample) {
  const hottest = temperatures(sample).sort((a, b) => b.celsius - a.celsius)[0];
  if (!hottest) return [];
  const L = LIMITS.temp;
  return [{
    id: "temp",
    kind: "temp",
    level: "critical",
    title: `Temperatura alta: ${num(hottest.celsius)} °C`,
    detail: `${hottest.name} passou de ${L.raise} °C.`,
    over: hottest.celsius >= L.raise,
    hold: hottest.celsius >= L.clear,
    delayMs: L.delayMs,
  }];
}

function memoryRule(sample) {
  const m = sample.memory;
  if (!m?.total) return [];
  const L = LIMITS.memory;
  const avail = (m.available / m.total) * 100;
  const commit = m.commitLimit ? (m.committed / m.commitLimit) * 100 : 0;
  return [{
    id: "memory",
    kind: "memory",
    level: "critical",
    title: "Memória RAM quase esgotada",
    detail: `${bytes(m.available)} livres de ${bytes(m.total)}; memória comprometida em ${num(commit)}%. O Windows vai usar o disco e o PC fica lento.`,
    over: avail < L.availPct || commit >= L.commitPct,
    hold: avail < L.clearAvailPct || commit >= L.clearCommitPct,
    delayMs: L.delayMs,
  }];
}

function diskRule(sample) {
  const L = LIMITS.disk;
  return (sample.volumes ?? []).filter((v) => v.size > 0).map((v) => {
    const limit = Math.min(v.size * (L.pct / 100), L.capBytes);
    return {
      id: `disk:${v.id}`,
      kind: "disk",
      level: "warning",
      title: `Disco ${v.id} quase cheio`,
      detail: `${v.label ? `${v.label}: ` : ""}${bytes(v.free)} livres de ${bytes(v.size)} (${num((v.free / v.size) * 100)}%).`,
      over: v.free < limit,
      hold: v.free < limit * L.clearFactor,
      delayMs: 0,
    };
  });
}

function quotaRule(sample, now) {
  const L = LIMITS.quota;
  const out = [];
  for (const [key, name] of [["claude", "Claude"], ["codex", "Codex"]]) {
    const q = sample.quotas?.[key];
    if (q?.status !== "ok") continue;
    for (const w of q.windows ?? []) {
      // Codex numbers come from its last log: once the window has renewed they no longer apply.
      if (w.resetsAt && w.resetsAt < now) continue;
      out.push({
        id: `quota:${key}:${w.id}`,
        kind: "quota",
        level: w.used >= 100 ? "critical" : "warning",
        title: `${name} · ${w.label}: ${num(w.used)}% usado`,
        detail: w.resetsAt ? `Renova ${when(w.resetsAt)}.` : "Perto do limite.",
        over: w.used >= L.raise,
        hold: w.used >= L.clear,
        delayMs: 0,
      });
    }
  }
  return out;
}

const RULES = [tempRule, memoryRule, diskRule, quotaRule];

/**
 * @param onRaise  (alert) => void, called once when an alert starts
 * @param onClear  (alert) => void, called once when it ends
 * @returns update(sample) => active alerts, most severe first
 */
export function createAlerts({ onRaise = () => {}, onClear = () => {}, now = Date.now } = {}) {
  const active = new Map(); // id -> alert
  const pending = new Map(); // id -> first time over the limit
  let last = [];

  function update(sample) {
    const t = now();
    const seen = new Set();
    for (const rule of RULES) {
      let candidates;
      try { candidates = rule(sample, t); } catch { continue; } // one bad reading must not stop the others
      for (const { over, hold, delayMs, ...c } of candidates) {
        seen.add(c.id);
        const cur = active.get(c.id);
        if (cur) {
          if (over || hold) active.set(c.id, { ...c, since: cur.since });
          else { active.delete(c.id); onClear(cur); }
          continue;
        }
        if (!over) { pending.delete(c.id); continue; }
        const first = pending.get(c.id) ?? t;
        pending.set(c.id, first);
        if (t - first >= delayMs) {
          pending.delete(c.id);
          const alert = { ...c, since: t };
          active.set(c.id, alert);
          onRaise(alert);
        }
      }
    }
    // A sensor, drive or quota window that disappeared takes its alert with it.
    for (const [id, a] of active) if (!seen.has(id)) { active.delete(id); onClear(a); }
    for (const id of pending.keys()) if (!seen.has(id)) pending.delete(id);

    last = [...active.values()].sort((a, b) => (a.level === b.level ? a.since - b.since : a.level === "critical" ? -1 : 1));
    return last;
  }

  return { update, active: () => last };
}
