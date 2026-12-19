// Endereço seguro pelo Tailscale: https://<pc>.<tailnet>.ts.net, com certificado válido e sem porta, via Tailscale Serve.
// O Serve aponta para uma porta exclusiva (127.0.0.1:<servePort>), e tudo o que chega por ela é tratado como aparelho
// de fora (auth.mjs: viaProxy). Nunca para a porta principal: o Serve repassa o Host do aparelho, e "Host: localhost"
// vindo de 127.0.0.1 era "este PC".
import fs from "node:fs";
import { execFile } from "node:child_process";

export const ADMIN_DNS_URL = "https://login.tailscale.com/admin/dns";
const CACHE_MS = 30_000;

/** O tailscale.exe do instalador oficial, ou o do PATH. TAILSCALE_CLI troca (testes, instalação em outro lugar). */
export function findCli(env = process.env, exists = fs.existsSync) {
  if (env.TAILSCALE_CLI) return env.TAILSCALE_CLI;
  const win = "C:\\Program Files\\Tailscale\\tailscale.exe";
  return process.platform === "win32" && exists(win) ? win : "tailscale";
}

/** De `tailscale status --json`: ligado, nome do PC na tailnet e se o HTTPS (certificados) está liberado na conta. */
export function parseStatus(json) {
  const dnsName = String(json?.Self?.DNSName ?? "").replace(/\.$/, "").toLowerCase();
  const certs = (Array.isArray(json?.CertDomains) ? json.CertDomains : []).map((d) => String(d).toLowerCase());
  return {
    running: json?.BackendState === "Running",
    dnsName: dnsName || null,
    httpsEnabled: !!dnsName && certs.includes(dnsName),
  };
}

const proxyPort = (target) => {
  const m = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)\/?$/i.exec(String(target ?? "").trim());
  return m ? Number(m[1]) : null;
};

/**
 * De `tailscale serve status --json`, o que responde na porta 443 deste PC:
 * "off" (nada), "on" (o PC Monitor, pela porta exclusiva), "legacy" (o PC Monitor pela porta principal, configurado
 * à mão) ou "other" (outra coisa, que não mexemos).
 */
export function parseServe(json, dnsName, servePort, mainPort) {
  const tcp = json?.TCP?.["443"];
  if (!tcp) return "off";
  if (!tcp.HTTPS) return "other";
  const handlers = json?.Web?.[`${dnsName}:443`]?.Handlers ?? {};
  const paths = Object.keys(handlers);
  if (paths.length !== 1 || paths[0] !== "/") return "other";
  const port = proxyPort(handlers["/"]?.Proxy);
  return port === servePort ? "on" : port === mainPort ? "legacy" : "other";
}

function execCli(cli, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(cli, args, { windowsHide: true, timeout }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout ?? ""), stderr: String(stderr ?? "").trim(), missing: err?.code === "ENOENT" });
    });
  });
}

/**
 * @param {object} o
 * @param {number} o.servePort porta exclusiva que o Serve deve usar (127.0.0.1)
 * @param {number} o.mainPort porta principal do PC Monitor
 * @param {() => boolean} [o.servePortReady] se a porta exclusiva abriu (outro programa pode estar nela)
 */
export function createTailscale({ servePort, mainPort, servePortReady = () => true, cli = findCli(), run = execCli, now = Date.now, log = () => {} }) {
  let cache = null; // { at, info }

  async function read() {
    const st = await run(cli, ["status", "--json"]);
    if (st.missing) return { installed: false, running: false, dnsName: null, httpsEnabled: false, serve: "off" };
    let status;
    try { status = parseStatus(JSON.parse(st.stdout)); } catch { status = { running: false, dnsName: null, httpsEnabled: false }; }
    let serve = "off";
    if (status.running && status.dnsName) {
      const sv = await run(cli, ["serve", "status", "--json"]);
      try { serve = parseServe(JSON.parse(sv.stdout || "{}"), status.dnsName, servePort, mainPort); } catch { serve = "off"; }
    }
    return { installed: true, ...status, serve };
  }

  /** Situação do Tailscale neste PC, guardada por 30 s (cada consulta abre o tailscale.exe). */
  async function info({ force = false } = {}) {
    if (!force && cache && now() - cache.at < CACHE_MS) return cache.info;
    const i = await read();
    const info = {
      ...i,
      url: i.serve === "on" && i.dnsName ? `https://${i.dnsName}` : null,
      adminUrl: ADMIN_DNS_URL,
      servePortReady: servePortReady(),
    };
    cache = { at: now(), info };
    return info;
  }

  /** Liga o endereço seguro (ou corrige o configurado à mão). Lança erro com mensagem para o usuário. */
  async function enable() {
    const i = await info({ force: true });
    if (!i.installed) throw new Error("O Tailscale não está instalado neste PC.");
    if (!i.running) throw new Error("O Tailscale está desligado neste PC. Ligue-o e tente de novo.");
    if (!i.httpsEnabled) throw new Error("O HTTPS ainda não foi liberado na sua conta do Tailscale.");
    if (i.serve === "other") throw new Error("A porta 443 do Tailscale deste PC já é usada por outra configuração do Tailscale Serve.");
    if (!i.servePortReady) throw new Error(`A porta ${servePort} (exclusiva do endereço seguro) está ocupada por outro programa.`);
    if (i.serve !== "on") {
      const r = await run(cli, ["serve", "--bg", "--https=443", `http://127.0.0.1:${servePort}`], 60000);
      if (!r.ok) throw new Error(`O Tailscale recusou: ${r.stderr || "erro desconhecido"}`);
      log(`[tailscale] endereço seguro ligado: https://${i.dnsName}`);
    }
    return info({ force: true });
  }

  /** Desliga o endereço seguro, se for o do PC Monitor (não mexe em configurações de outros programas). */
  async function disable() {
    const i = await info({ force: true });
    if (i.serve === "on" || i.serve === "legacy") {
      const r = await run(cli, ["serve", "--https=443", "off"]);
      if (!r.ok) throw new Error(`O Tailscale recusou: ${r.stderr || "erro desconhecido"}`);
      log("[tailscale] endereço seguro desligado");
    }
    return info({ force: true });
  }

  return { info, enable, disable };
}
