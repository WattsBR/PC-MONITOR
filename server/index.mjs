// PC Monitor server: runs the PowerShell sensor agent, keeps a short history
// and streams every sample over Server-Sent Events to this PC and to paired LAN devices.
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { clientIp, createAuth } from "./auth.mjs";
import { startQuotas } from "./quotas.mjs";
import { startPing } from "./ping.mjs";
import { createProcessControl } from "./processes.mjs";
import { createAlerts } from "./alerts.mjs";
import { flattenLhm } from "./lhm.mjs";
import { lanAddresses as lanList } from "./lan.mjs";
import { readJson, staticPath } from "./http.mjs";
import { FEED, createUpdater } from "./update.mjs";
import { createTailscale } from "./tailscale.mjs";
import { createPush, validSubscription } from "./push.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(here, "../dist");
const PORT = Number(process.env.PORT ?? 5050);
// Porta exclusiva do Tailscale Serve (endereço seguro), só em 127.0.0.1: tudo o que chega por ela é aparelho de fora.
const TS_PORT = Number(process.env.TS_PORT ?? PORT + 1000);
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

// Avisos no celular: aparelhos pareados que ligaram "Avisos" recebem cada alerta novo como notificação.
const push = createPush({
  dataDir: DATA_DIR,
  targets: () => auth.pushTargets(),
  drop: (id) => auth.setPush(id, null),
  log: (m) => console.log(m),
});

const alerts = createAlerts({
  onRaise: (a) => {
    console.log(`[alerta] ${a.title}. ${a.detail}`);
    push.notify(a, os.hostname()).catch(() => {});
  },
  onClear: (a) => console.log(`[alerta] normalizado: ${a.title}`),
});

// PCMON_UPDATE_URL aponta a busca de atualizações para um servidor de teste em vez do GitHub.
let tsPortReady = false;
const tailscale = createTailscale({
  servePort: TS_PORT,
  mainPort: PORT,
  servePortReady: () => tsPortReady,
  log: (m) => console.log(m),
});

const updater = createUpdater({
  current: VERSION,
  dataDir: DATA_DIR,
  feed: process.env.PCMON_UPDATE_URL || FEED,
  log: (m) => console.log(m),
});
updater.start();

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

const lanAddresses = () => lanList(PORT);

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

function serveStatic(req, res, pathname) {
  const target = staticPath(DIST, pathname);
  if (target.status) return res.writeHead(target.status).end();
  let file = target.file;
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  if (!fs.existsSync(file)) {
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
    return res.end("Frontend não compilado. Rode: npm run build");
  }
  res.writeHead(200, {
    "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
    "cache-control": file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
  });
  // A file removed between the check and the read (e.g. during `npm run build`) must not take the server down.
  fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

/** The JSON body, or null after answering 413/400 itself (body too big, or the client went away). */
async function bodyOf(req, res) {
  const r = await readJson(req);
  if ("body" in r) return r.body;
  json(res, r.status, { error: r.status === 413 ? "Pedido grande demais." : "Pedido incompleto." }, { connection: "close" });
  return null;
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
    const body = await bodyOf(req, res);
    if (!body) return;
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

  // Aparelhos pareados veem se há versão nova; buscar, baixar e instalar só no próprio PC (abaixo).
  if (pathname === "/api/update" && req.method === "GET") return json(res, 200, updater.state({ local: who.local }));

  // Avisos no celular, ligados pelo próprio aparelho. Neste PC os alertas já aparecem na bandeja do Windows.
  if (pathname === "/api/push" && req.method === "GET") {
    return json(res, 200, { publicKey: push.publicKey, endpoint: who.device?.push?.endpoint ?? null });
  }
  if (pathname.startsWith("/api/push") && req.method === "POST" && !who.device) {
    return json(res, 403, { error: "Neste PC os alertas aparecem na bandeja do Windows." });
  }
  if (pathname === "/api/push" && req.method === "POST") {
    const body = await bodyOf(req, res);
    if (!body) return;
    if (body.off) {
      auth.setPush(who.device.id, null);
      console.log(`[avisos] desligados em ${who.device.name}`);
      return json(res, 200, { endpoint: null });
    }
    const sub = validSubscription(body.subscription);
    if (!sub) return json(res, 400, { error: "Inscrição de avisos inválida." });
    auth.setPush(who.device.id, sub);
    console.log(`[avisos] ligados em ${who.device.name} (${new URL(sub.endpoint).hostname})`);
    return json(res, 200, { endpoint: sub.endpoint });
  }
  if (pathname === "/api/push/test" && req.method === "POST") {
    if (!who.device.push) return json(res, 409, { error: "Os avisos não estão ligados neste aparelho." });
    const r = await push.test(who.device, os.hostname());
    if (r === "ok") return json(res, 200, { ok: true });
    return json(res, r === "gone" ? 410 : 502, {
      error: r === "gone" ? "O aparelho cancelou a inscrição. Ligue os avisos de novo." : "O serviço de push não aceitou o aviso. Veja o log do PC.",
    });
  }

  if (pathname === "/api/stream") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    res.write(`retry: 2000\nevent: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`);
    clients.set(res, { ip: clientIp(req), since: Date.now(), deviceId: who.device?.id ?? null });
    req.on("close", () => clients.delete(res));
    return;
  }

  if (pathname === "/api/processes" && req.method === "GET") return json(res, 200, procControl.list());

  if (pathname === "/api/processes/kill" && req.method === "POST") {
    const body = await bodyOf(req, res);
    if (!body) return;
    const r = await procControl.kill(body);
    const who2 = who.local ? "este PC" : `${who.device.name} (${who.device.ip})`;
    if (r.status === 200) {
      console.log(`[processos] ${who2} ${r.force ? "forçou o encerramento de" : "pediu para fechar"} ${r.name}: ${r.ended}/${r.results.length} encerrado(s)`);
    }
    return json(res, r.status, r);
  }

  // ---- this PC only ----
  if (!who.local) return json(res, 403, { error: "Disponível só no próprio PC." });

  if (pathname === "/api/update/check" && req.method === "POST") {
    await updater.check({ force: true });
    return json(res, 200, updater.state({ local: true }));
  }
  if (pathname === "/api/update/install" && req.method === "POST") {
    try { return json(res, 200, updater.requestInstall()); } catch (e) { return json(res, 409, { error: e.message }); }
  }
  if (pathname === "/api/update/launched" && req.method === "POST") {
    const body = await bodyOf(req, res);
    if (!body) return;
    return json(res, 200, { ok: updater.markLaunched(Number(body.requestedAt), typeof body.error === "string" ? body.error : null) });
  }
  if (pathname === "/api/update/settings" && req.method === "POST") {
    const body = await bodyOf(req, res);
    if (!body) return;
    if (typeof body.autoCheck === "boolean") updater.setAutoCheck(body.autoCheck);
    return json(res, 200, updater.state({ local: true }));
  }

  if (pathname === "/api/pair/start" && req.method === "POST") {
    // O endereço seguro do Tailscale, quando ligado, vem primeiro: funciona em casa e na rua e vira app no iPhone.
    const ts = await tailscale.info().catch(() => null);
    const secure = ts?.url ? [{ name: "Tailscale", address: ts.dnsName, url: ts.url, kind: "tailscale-https" }] : [];
    return json(res, 200, { ...auth.startPairing(), lan: [...secure, ...lanAddresses()] });
  }
  if (pathname === "/api/tailscale" && req.method === "GET") {
    return json(res, 200, await tailscale.info({ force: true }));
  }
  if (pathname === "/api/tailscale/serve" && req.method === "POST") {
    const body = await bodyOf(req, res);
    if (!body) return;
    try { return json(res, 200, await (body.on ? tailscale.enable() : tailscale.disable())); }
    catch (e) { return json(res, 409, { error: e.message }); }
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
  if (m && req.method === "PATCH") {
    const body = await bodyOf(req, res);
    if (!body) return;
    const r = auth.rename(m[1], body.name);
    if (!r.ok) return json(res, r.status, { error: r.error });
    console.log(`[pareamento] aparelho renomeado: ${r.before} → ${r.name}`);
    return json(res, 200, { ok: true, name: r.name });
  }
  if (m && req.method === "DELETE") {
    const ok = auth.revoke(m[1]);
    dropDevice(m[1]);
    return json(res, ok ? 200 : 404, { ok });
  }

  return json(res, 404, { error: "Não encontrado." });
}

function handle(req, res) {
  let pathname;
  try { pathname = new URL(req.url, "http://x").pathname; } catch { return res.writeHead(400).end(); } // e.g. "GET http://[/"
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");

  if (pathname.startsWith("/api/")) {
    api(req, res, pathname).catch((e) => { console.error(e); if (!res.headersSent) json(res, 500, { error: "Erro interno." }); });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
  serveStatic(req, res, pathname);
}

// Last line of defense: one bad request answers 500 instead of crashing the server for every device.
const guarded = (viaTailscale) => (req, res) => {
  try {
    if (viaTailscale) req.viaTailscale = true; // auth.mjs: nunca "este PC"; endereço real no X-Forwarded-For
    handle(req, res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500).end();
    else res.destroy();
  }
};
const server = http.createServer(guarded(false));

// Entrada do Tailscale Serve (https://<pc>.<tailnet>.ts.net). Só em 127.0.0.1, e o Serve aponta para cá, nunca para PORT.
const tsServer = http.createServer(guarded(true));
tsServer.on("error", (e) => console.log(`[tailscale] porta ${TS_PORT} indisponível (${e.code}); endereço seguro desativado`));
tsServer.listen(TS_PORT, "127.0.0.1", () => { tsPortReady = true; });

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
