// PC Monitor server: runs the PowerShell sensor agent, keeps a short history
// and streams every sample over Server-Sent Events to this PC and to paired LAN devices.
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createAuth } from "./auth.mjs";
import { startQuotas } from "./quotas.mjs";
import { startPing } from "./ping.mjs";
import { createProcessControl } from "./processes.mjs";
import { createAlerts } from "./alerts.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(here, "../dist");
const PORT = Number(process.env.PORT ?? 5050);
const HOST = process.env.HOST ?? "0.0.0.0";
const LHM_URL = process.env.LHM_URL ?? "http://127.0.0.1:8085/data.json";
const HISTORY = 90;
const DATA_DIR = process.env.PCMON_DATA ?? path.join(process.env.LOCALAPPDATA ?? os.homedir(), "PC Monitor");
const VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(path.resolve(here, "../package.json"), "utf8")).version; } catch { return "?"; }
})();

const auth = createAuth(DATA_DIR);
const quotas = startQuotas(DATA_DIR, () => {});
const ping = startPing({
  host: process.env.PING_HOST ?? "1.1.1.1",
  port: Number(process.env.PING_PORT ?? 443),
});

const alerts = createAlerts({
  onRaise: (a) => console.log(`[alerta] ${a.title}. ${a.detail}`),
  onClear: (a) => console.log(`[alerta] normalizado: ${a.title}`),
});

const state = { static: null, latest: null, history: [], lhm: null, lhmOk: false, procs: { at: 0, list: [] }, agentPid: null };
// process.ppid is not cached on Windows (each read snapshots every process), so read it once.
const PARENT_PID = process.ppid;
const procControl = createProcessControl(() => state.procs, () => [process.pid, PARENT_PID, state.agentPid].filter(Boolean));
const clients = new Map(); // res -> { ip, since, deviceId }

/* ---------------- sensor agent ---------------- */

function startAgent() {
  const ps = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(here, "agent.ps1")],
    { windowsHide: true },
  );
  state.agentPid = ps.pid;
  readline.createInterface({ input: ps.stdout }).on("line", (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.type === "static") {
      state.static = msg.data;
      broadcast("snapshot", snapshot());
    } else if (msg.type === "tick") onTick(msg.data);
  });
  ps.stderr.on("data", (d) => process.stderr.write(`[agent] ${d}`));
  ps.on("exit", (code) => {
    console.warn(`[agent] saiu (código ${code}); reiniciando em 2s`);
    setTimeout(startAgent, 2000);
  });
}

function onTick(tick) {
  const now = Date.now();
  // The full process list stays on the server (for the "all processes" view); only the top lists are streamed.
  const { allProcs, ...t } = tick;
  if (Array.isArray(allProcs)) state.procs = { at: now, list: allProcs };
  const net = (t.net ?? []).reduce((a, n) => ({ rx: a.rx + n.rx, tx: a.tx + n.tx }), { rx: 0, tx: 0 });
  const sample = {
    ...t,
    at: now,
    uptime: os.uptime(),
    hostname: os.hostname(),
    sensors: state.lhmOk ? state.lhm : null,
    clients: clients.size,
    ping: ping(),
    quotas: quotas(),
  };
  sample.alerts = alerts.update(sample);
  state.latest = sample;
  state.history.push({
    at: now,
    cpu: t.cpu?.load ?? 0,
    mhz: t.cpu?.mhz ?? 0,
    mem: t.memory ? (1 - t.memory.available / t.memory.total) * 100 : 0,
    commit: t.memory?.commitLimit ? (t.memory.committed / t.memory.commitLimit) * 100 : 0,
    gpu: t.gpu?.load ?? 0,
    gpuBy: Object.fromEntries((t.gpuList ?? []).map((g) => [g.luid, g.load])),
    rx: net.rx,
    tx: net.tx,
    ping: sample.ping?.ms ?? null,
  });
  if (state.history.length > HISTORY) state.history.shift();
  broadcast("tick", sample);
}

/* ---------------- LibreHardwareMonitor (optional: fans, real temps, power) ---------------- */

const KIND_BY_UNIT = { RPM: "fan", "°C": "temperature", MHz: "clock", W: "power", V: "voltage", "%": "load" };

function flattenLhm(node, trail = [], out = []) {
  for (const child of node.Children ?? []) {
    const m = typeof child.Value === "string" && child.Value.match(/^(-?[\d.,]+)\s*(.+)$/);
    if (m && !child.Children?.length) {
      const unit = m[2].trim();
      const kind = (child.Type ?? "").toLowerCase() || KIND_BY_UNIT[unit];
      if (kind) {
        out.push({
          hardware: trail[1] ?? trail[0] ?? "",
          group: trail[trail.length - 1] ?? "",
          name: child.Text,
          value: Number(m[1].replace(",", ".")),
          unit,
          kind,
        });
      }
    } else {
      flattenLhm(child, [...trail, child.Text], out);
    }
  }
  return out;
}

async function pollLhm() {
  try {
    const res = await fetch(LHM_URL, { signal: AbortSignal.timeout(800) });
    state.lhm = flattenLhm(await res.json());
    state.lhmOk = true;
  } catch {
    state.lhmOk = false;
  }
}

/* ---------------- http ---------------- */

/** Tailscale gives each device a 100.64.0.0/10 address on an adapter named "Tailscale". The name check keeps out
 *  a PC plugged straight into an ISP modem with a carrier-grade NAT address from the same range. */
const isTailscale = (a) => {
  const [o1, o2] = a.address.split(".").map(Number);
  return o1 === 100 && o2 >= 64 && o2 <= 127 && /tailscale/i.test(a.name);
};

// Private ranges, home-LAN style first (192.168 > 10 > 172.16/12); physical adapters before virtual ones.
// Tailscale comes last: the first address is the one shown at the top and copied from the tray.
function lanRank(a) {
  if (isTailscale(a)) return 10;
  const [o1, o2] = a.address.split(".").map(Number);
  const range = o1 === 192 && o2 === 168 ? 0 : o1 === 10 ? 1 : o1 === 172 && o2 >= 16 && o2 <= 31 ? 2 : -1;
  if (range < 0) return -1;
  return range * 2 + (/wi-?fi|wlan|ethernet|eth\d|en\d/i.test(a.name) ? 0 : 1);
}

function lanAddresses() {
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).map((a) => ({ name, ...a })))
    .filter((a) => a.family === "IPv4" && !a.internal && lanRank(a) >= 0)
    .sort((a, b) => lanRank(a) - lanRank(b))
    .map((a) => ({ name: a.name, address: a.address, url: `http://${a.address}:${PORT}`, kind: isTailscale(a) ? "tailscale" : "lan" }));
}

function snapshot() {
  return {
    static: state.static,
    latest: state.latest,
    history: state.history,
    lan: lanAddresses(),
    lhm: { url: LHM_URL, connected: state.lhmOk },
  };
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients.keys()) res.write(payload);
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".ico": "image/x-icon", ".png": "image/png", ".woff2": "font/woff2" };

function serveStatic(req, res) {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = path.join(DIST, url);
  if (!file.startsWith(DIST)) return res.writeHead(403).end();
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  if (!fs.existsSync(file)) {
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
    return res.end("Frontend não compilado. Rode: npm run build");
  }
  res.writeHead(200, {
    "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
    "cache-control": file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
  });
  fs.createReadStream(file).pipe(res);
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => { raw += c; if (raw.length > 4096) req.destroy(); });
    req.on("end", () => { try { resolve(JSON.parse(raw || "{}")); } catch { resolve({}); } });
    req.on("error", () => resolve({}));
  });
}

function dropDevice(id) {
  for (const [res, c] of clients) if (c.deviceId === id) { res.end(); clients.delete(res); }
}

async function api(req, res, pathname) {
  const who = auth.identify(req);
  const write = req.method !== "GET" && req.method !== "HEAD";
  // State-changing calls must come from our own page: blocks other sites posting to localhost.
  if (write && (!auth.sameOrigin(req) || !/^application\/json/.test(req.headers["content-type"] ?? ""))) {
    return json(res, 403, { error: "Origem não permitida." });
  }

  if (pathname === "/api/me") {
    return json(res, 200, { local: !!who?.local, paired: !!who, device: who?.device?.name ?? null, version: VERSION, pairing: auth.pairingActive() });
  }

  if (pathname === "/api/pair" && req.method === "POST") {
    const body = await readJson(req);
    const r = auth.pair(req, body.code, body.name);
    if (!r.ok) return json(res, r.status, { error: r.error });
    console.log(`[pareamento] aparelho autorizado: ${r.device.name} (${r.device.ip})`);
    return json(res, 200, { ok: true, device: r.device.name }, { "set-cookie": r.cookie });
  }

  if (pathname === "/api/forget" && req.method === "POST" && who?.device) {
    auth.revoke(who.device.id);
    dropDevice(who.device.id);
    return json(res, 200, { ok: true }, { "set-cookie": auth.clearCookie });
  }

  if (!who) return json(res, 401, { error: "Aparelho não pareado." });

  if (pathname === "/api/snapshot") return json(res, 200, snapshot());

  // Small and stable, for the tray app's Windows notifications (it polls every few seconds).
  if (pathname === "/api/alerts" && req.method === "GET") return json(res, 200, { alerts: alerts.active() });

  if (pathname === "/api/stream") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    res.write(`retry: 2000\nevent: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`);
    clients.set(res, { ip: req.socket.remoteAddress?.replace("::ffff:", ""), since: Date.now(), deviceId: who.device?.id ?? null });
    req.on("close", () => clients.delete(res));
    return;
  }

  if (pathname === "/api/processes" && req.method === "GET") return json(res, 200, procControl.list());

  if (pathname === "/api/processes/kill" && req.method === "POST") {
    const body = await readJson(req);
    const r = await procControl.kill(body);
    const who2 = who.local ? "este PC" : `${who.device.name} (${who.device.ip})`;
    if (r.status === 200) {
      console.log(`[processos] ${who2} ${r.force ? "forçou o encerramento de" : "pediu para fechar"} ${r.name}: ${r.ended}/${r.results.length} encerrado(s)`);
    }
    return json(res, r.status, r);
  }

  // ---- this PC only ----
  if (!who.local) return json(res, 403, { error: "Disponível só no próprio PC." });

  if (pathname === "/api/pair/start" && req.method === "POST") {
    return json(res, 200, { ...auth.startPairing(), lan: lanAddresses() });
  }
  if (pathname === "/api/pair/cancel" && req.method === "POST") {
    auth.cancelPairing();
    return json(res, 200, { ok: true });
  }
  if (pathname === "/api/devices" && req.method === "GET") {
    const online = new Set([...clients.values()].map((c) => c.deviceId).filter(Boolean));
    return json(res, 200, { devices: auth.list().map((d) => ({ ...d, online: online.has(d.id) })) });
  }
  const m = pathname.match(/^\/api\/devices\/([0-9a-f]+)$/);
  if (m && req.method === "DELETE") {
    const ok = auth.revoke(m[1]);
    dropDevice(m[1]);
    return json(res, ok ? 200 : 404, { ok });
  }

  return json(res, 404, { error: "Não encontrado." });
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://x");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");

  if (pathname.startsWith("/api/")) {
    api(req, res, pathname).catch((e) => { console.error(e); if (!res.headersSent) json(res, 500, { error: "Erro interno." }); });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
  serveStatic(req, res);
});

// Keeps proxies and idle connections from dropping the stream.
setInterval(() => { for (const res of clients.keys()) res.write(": ping\n\n"); }, 15000);
setInterval(pollLhm, 2000);
pollLhm();
startAgent();

server.listen(PORT, HOST, () => {
  console.log(`\n  PC Monitor rodando em:`);
  console.log(`  - local:  http://localhost:${PORT}`);
  for (const a of lanAddresses()) console.log(`  - rede:   ${a.url}   (${a.name})`);
  console.log(`\n  Outros aparelhos precisam ser pareados uma vez: abra o painel neste PC e clique em "Parear aparelho".`);
  console.log(`  Dados (aparelhos pareados, cache de cotas): ${DATA_DIR}`);
  console.log(`\n  Coolers/temperaturas extras: LibreHardwareMonitor em ${LHM_URL} (opcional)\n`);
});
