// AI usage quotas.
// - Claude: reads the OAuth sign-in that Claude Code keeps in ~/.claude/.credentials.json and asks
//   api.anthropic.com/api/oauth/usage (the endpoint behind Claude Code's /usage). Read-only: the
//   token is never refreshed, stored or sent anywhere else; Claude Code renews it on its own.
// - Codex: no network at all; reads the latest `rate_limits` the Codex CLI wrote to its session logs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLAUDE_URL = "https://api.anthropic.com/api/oauth/usage";
const CLAUDE_OK_MS = 3 * 60_000;
const CLAUDE_LIMITED_MS = 5 * 60_000;
const CLAUDE_REFUSED_MS = 30 * 60_000;
const CLAUDE_TOKEN_RECHECK_MS = 60_000;
const CODEX_CHECK_MS = 30_000;

const WINDOW_LABELS = {
  five_hour: ["Sessão (5 h)", 300],
  seven_day: ["Semanal", 10080],
  seven_day_opus: ["Semanal · Opus", 10080],
  seven_day_sonnet: ["Semanal · Sonnet", 10080],
  seven_day_oauth_apps: ["Semanal · apps", 10080],
};

export function windowLabel(minutes) {
  if (minutes === 300) return "Sessão (5 h)";
  if (minutes === 10080) return "Semanal";
  if (minutes % 1440 === 0) return `${minutes / 1440} dias`;
  return `${Math.round(minutes / 60)} h`;
}

const toMs = (v) => {
  if (v == null) return null;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/* ---------------- Claude ---------------- */

function claudeDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
}

function readClaudeLogin() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(claudeDir(), ".credentials.json"), "utf8"));
    const o = j.claudeAiOauth;
    if (!o?.accessToken) return null;
    return { token: o.accessToken, expiresAt: Number(o.expiresAt) || 0, plan: o.subscriptionType ?? null, tier: o.rateLimitTier ?? null };
  } catch {
    return null;
  }
}

/** Accepts both the keyed shape ({ five_hour: { utilization, resets_at } }) and list-style limits. */
export function parseClaude(body) {
  const keyed = [], listed = [];
  for (const [key, v] of Object.entries(body ?? {})) {
    if (v && typeof v === "object" && typeof v.utilization === "number" && key !== "extra_usage") {
      const [label, minutes] = WINDOW_LABELS[key] ?? [key.replace(/_/g, " "), null];
      keyed.push({ id: key, label, used: v.utilization, resetsAt: toMs(v.resets_at), windowMin: minutes });
    }
  }
  const lists = Object.values(body ?? {}).filter(Array.isArray).flat();
  for (const v of lists) {
    const used = v?.utilization ?? v?.used_percent ?? v?.percent;
    if (typeof used !== "number") continue;
    const kind = v.kind ?? v.type ?? "limite";
    const model = v.scope?.model?.display_name;
    const label = kind === "session" ? "Sessão (5 h)" : /weekly/.test(kind) ? `Semanal${model ? ` · ${model}` : ""}` : String(kind);
    const minutes = kind === "session" ? 300 : /weekly/.test(kind) ? 10080 : null;
    listed.push({ id: `${kind}:${model ?? ""}`, label, used, resetsAt: toMs(v.resets_at), windowMin: minutes });
  }
  // Newer responses carry both shapes; the list one also has per-model windows.
  const windows = listed.length ? listed : keyed;
  const extra = body?.extra_usage;
  const spend = extra?.is_enabled && typeof extra.utilization === "number"
    ? { used: extra.utilization, usedCredits: extra.used_credits ?? null, limit: extra.monthly_limit ?? null }
    : null;
  return { windows, spend };
}

function createClaude(cache, onChange) {
  let state = cache ?? { status: "loading" };
  let nextAt = cache?.updatedAt ? cache.updatedAt + CLAUDE_OK_MS : 0;
  let refusedToken = null;

  async function poll() {
    const login = readClaudeLogin();
    if (!login) {
      if (state.status !== "no-login") { state = { status: "no-login" }; onChange(); }
      return;
    }
    // Expired token or one the server refused: wait until Claude Code writes a new one.
    if ((login.expiresAt && login.expiresAt < Date.now() + 60_000) || login.token === refusedToken) {
      if (state.status === "ok" || state.status === "loading") { state = { ...state, status: "expired" }; onChange(); }
      return;
    }
    if (Date.now() < nextAt) return;
    try {
      const res = await fetch(CLAUDE_URL, {
        headers: {
          authorization: `Bearer ${login.token}`,
          "anthropic-beta": "oauth-2025-04-20",
          "user-agent": "pc-monitor",
          accept: "application/json",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401 || res.status === 403) {
        refusedToken = login.token;
        nextAt = Date.now() + CLAUDE_REFUSED_MS;
        state = { ...state, status: "expired" };
      } else if (res.status === 429 || res.status >= 500) {
        const retry = Number(res.headers.get("retry-after"));
        nextAt = Date.now() + (retry > 0 ? retry * 1000 : CLAUDE_LIMITED_MS);
        state = { ...state, status: state.windows ? "ok" : "error", error: `Servidor respondeu ${res.status}; tentando de novo mais tarde.` };
      } else if (!res.ok) {
        nextAt = Date.now() + CLAUDE_LIMITED_MS;
        state = { ...state, status: "error", error: `Resposta inesperada (${res.status}).` };
      } else {
        const parsed = parseClaude(await res.json());
        nextAt = Date.now() + CLAUDE_OK_MS;
        state = { status: "ok", plan: login.plan, ...parsed, updatedAt: Date.now() };
      }
    } catch (e) {
      nextAt = Date.now() + CLAUDE_LIMITED_MS;
      state = { ...state, status: state.windows ? "ok" : "error", error: "Sem conexão com a Anthropic." };
    }
    onChange();
  }

  return { poll, get: () => state };
}

/* ---------------- Codex ---------------- */

function codexSessionsDir() {
  return path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
}

/** Newest rollout file: sessions/YYYY/MM/DD/rollout-*.jsonl, walking the newest folders first. */
function newestCodexLog() {
  const root = codexSessionsDir();
  const desc = (dir) => { try { return fs.readdirSync(dir).sort().reverse(); } catch { return []; } };
  let best = null;
  for (const y of desc(root)) {
    for (const m of desc(path.join(root, y))) {
      for (const d of desc(path.join(root, y, m))) {
        const day = path.join(root, y, m, d);
        for (const f of desc(day)) {
          if (!f.endsWith(".jsonl")) continue;
          const p = path.join(day, f);
          const mtime = fs.statSync(p).mtimeMs;
          if (!best || mtime > best.mtime) best = { path: p, mtime };
        }
        if (best) return best; // newest day that has logs
      }
    }
  }
  return best;
}

export function lastRateLimits(file) {
  const size = fs.statSync(file).size;
  const len = Math.min(size, 512 * 1024);
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString("utf8").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"rate_limits"')) continue;
      try {
        const o = JSON.parse(lines[i]);
        const rl = o.payload?.rate_limits ?? o.rate_limits;
        if (rl) return { rl, at: toMs(o.timestamp) };
      } catch { /* partial first line */ }
    }
  } finally {
    fs.closeSync(fd);
  }
  return null;
}

function createCodex(onChange) {
  let state = { status: "loading" };
  let seen = null;

  function poll() {
    let log;
    try { log = newestCodexLog(); } catch { log = null; }
    if (!log) {
      if (state.status !== "no-login") { state = { status: "no-login" }; onChange(); }
      return;
    }
    const key = `${log.path}|${log.mtime}`;
    if (key === seen) return;
    seen = key;
    let found = null;
    try { found = lastRateLimits(log.path); } catch { /* unreadable */ }
    if (!found) return;
    state = parseCodex(found.rl, found.at ?? log.mtime);
    onChange();
  }

  return { poll, get: () => state };
}

/** The `rate_limits` object of a Codex log line, as the dashboard shows it. */
export function parseCodex(rl, updatedAt) {
  const windows = ["primary", "secondary"].map((k) => rl[k]).filter(Boolean).map((w, i) => ({
    id: i ? "secondary" : "primary",
    label: windowLabel(w.window_minutes),
    used: w.used_percent,
    resetsAt: toMs(w.resets_at),
    windowMin: w.window_minutes,
  }));
  return {
    status: "ok",
    plan: rl.plan_type ?? null,
    windows,
    credits: rl.credits?.unlimited ? "ilimitados" : rl.credits?.has_credits ? `saldo ${rl.credits.balance}` : null,
    limitReached: !!rl.rate_limit_reached_type,
    updatedAt,
    fromLog: true,
  };
}

/* ---------------- both ---------------- */

export function startQuotas(dataDir, onChange) {
  const cacheFile = path.join(dataDir, "quota-cache.json");
  let cache = null;
  try { cache = JSON.parse(fs.readFileSync(cacheFile, "utf8")).claude; } catch { /* none yet */ }

  const persist = () => {
    const c = claude.get();
    if (c.status !== "ok") return;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(`${cacheFile}.tmp`, JSON.stringify({ claude: c }));
      fs.renameSync(`${cacheFile}.tmp`, cacheFile);
    } catch { /* cache is best effort */ }
  };
  const claude = createClaude(cache, () => { persist(); onChange(); });
  const codex = createCodex(onChange);

  claude.poll();
  codex.poll();
  setInterval(() => claude.poll(), CLAUDE_TOKEN_RECHECK_MS);
  setInterval(() => codex.poll(), CODEX_CHECK_MS);

  return () => ({ claude: claude.get(), codex: codex.get() });
}
