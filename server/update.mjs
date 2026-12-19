// Atualizações: consulta a release mais recente no GitHub, baixa o MSI conferindo o SHA-256 que o GitHub publica
// e guarda o pedido de instalação. Quem instala é a bandeja (PCMonitor.exe): o servidor roda dentro do job dela
// e morreria junto quando o MSI fecha o PC Monitor.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const REPO = "WattsBR/PC-Monitor";
export const FEED = `https://api.github.com/repos/${REPO}/releases/latest`;
export const CHECK_EVERY = 12 * 60 * 60 * 1000;
const FIRST_CHECK = 30 * 1000;
const MIN_FORCED_GAP = 30 * 1000; // "Buscar atualizações" clicado várias vezes seguidas faz uma consulta só
const ASSET = /^PCMonitor-(\d+\.\d+\.\d+)-x64\.msi$/;

/** [maior, menor, correção] de "1.6.0" ou "v1.6.0"; null se não for X.Y.Z. */
export function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? "").trim());
  return m ? m.slice(1).map(Number) : null;
}

/** -1, 0 ou 1; uma versão inválida conta como a menor de todas. */
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/**
 * Lê a resposta de /releases/latest. Só aceita o MSI com o nome esperado, da mesma versão da tag, com SHA-256
 * publicado e baixado de `assetPrefix` (o repositório oficial, ou o servidor de teste local). Lança erro com
 * mensagem para o usuário quando algo não confere.
 */
export function parseRelease(rel, assetPrefix) {
  if (!rel || typeof rel !== "object") throw new Error("Resposta inválida do GitHub.");
  if (rel.draft || rel.prerelease) throw new Error("A versão mais recente ainda não foi liberada.");
  const version = parseVersion(rel.tag_name)?.join(".");
  if (!version) throw new Error(`Versão publicada com nome inesperado: ${rel.tag_name}`);
  const assets = (Array.isArray(rel.assets) ? rel.assets : []).filter((a) => ASSET.test(a?.name ?? ""));
  if (assets.length !== 1) throw new Error(`A versão ${version} não tem um instalador (.msi) único.`);
  const a = assets[0];
  if (ASSET.exec(a.name)[1] !== version) throw new Error(`O instalador ${a.name} não é da versão ${version}.`);
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(a.digest ?? "")?.[1];
  if (!sha256) throw new Error("O GitHub não informou o código de verificação (SHA-256) do instalador.");
  const url = String(a.browser_download_url ?? "");
  if (!url.startsWith(assetPrefix)) throw new Error("O instalador não vem do repositório do PC Monitor.");
  const size = Number(a.size);
  if (!Number.isInteger(size) || size <= 0) throw new Error("Tamanho do instalador inválido.");
  return {
    version,
    notes: String(rel.body ?? "").slice(0, 4000),
    page: String(rel.html_url ?? `https://github.com/${REPO}/releases`),
    publishedAt: rel.published_at ?? null,
    asset: { name: a.name, size, sha256, url },
  };
}

/** Prefixo aceito para o download: o repositório oficial, ou a mesma origem de um feed de teste. */
export function assetPrefixFor(feed) {
  return feed === FEED ? `https://github.com/${REPO}/releases/download/` : `${new URL(feed).origin}/`;
}

async function sha256File(file) {
  const h = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(file), h);
  return h.digest("hex");
}

/**
 * @param {object} o
 * @param {string} o.current versão instalada
 * @param {string} o.dataDir pasta de dados (o MSI vai para <dataDir>/updates, a preferência para <dataDir>/update.json)
 * @param {string} [o.feed] URL de /releases/latest (PCMON_UPDATE_URL aponta para um servidor de teste)
 */
export function createUpdater({ current, dataDir, feed = FEED, fetch = globalThis.fetch, now = Date.now, log = () => {} }) {
  const dir = path.join(dataDir, "updates");
  const settingsFile = path.join(dataDir, "update.json");
  const prefix = assetPrefixFor(feed);
  const settings = (() => {
    try { return { autoCheck: true, ...JSON.parse(fs.readFileSync(settingsFile, "utf8")) }; } catch { return { autoCheck: true }; }
  })();

  let release = null;     // parseRelease() da última consulta bem-sucedida
  let checkedAt = null;
  let lastNetworkCheck = 0;
  let checkError = null;
  let checking = null;    // Promise da consulta em andamento
  let dl = { status: "idle", version: null, received: 0, total: 0, error: null, file: null, readyAt: null };
  let downloading = null;
  let install = null;     // { version, requestedAt, launchedAt }
  let timer = null;

  const available = () => !!release && compareVersions(release.version, current) > 0;

  function state({ local = false } = {}) {
    return {
      current,
      latest: release?.version ?? null,
      available: available(),
      notes: release?.notes ?? "",
      page: release?.page ?? `https://github.com/${REPO}/releases`,
      publishedAt: release?.publishedAt ?? null,
      checkedAt,
      checking: !!checking,
      error: checkError,
      autoCheck: settings.autoCheck,
      download: {
        status: dl.status, version: dl.version, received: dl.received, total: dl.total, error: dl.error, readyAt: dl.readyAt,
        // Caminho e SHA-256 só para este PC: é o que a bandeja confere antes de abrir o instalador.
        ...(local && dl.status === "ready" ? { file: dl.file, sha256: release?.asset.sha256 ?? null } : {}),
      },
      install,
    };
  }

  async function doCheck() {
    lastNetworkCheck = now();
    try {
      const res = await fetch(feed, {
        headers: { accept: "application/vnd.github+json", "user-agent": `PC-Monitor/${current}` },
        signal: AbortSignal.timeout(15000),
      });
      if (res.status === 404) throw new Error("Nenhuma versão publicada ainda.");
      if (res.status === 403 || res.status === 429) throw new Error("O GitHub limitou as consultas; tente mais tarde.");
      if (!res.ok) throw new Error(`O GitHub respondeu ${res.status}.`);
      const next = parseRelease(await res.json(), prefix);
      if (release?.version !== next.version && dl.version !== next.version) dl = { status: "idle", version: null, received: 0, total: 0, error: null, file: null, readyAt: null };
      release = next;
      checkError = null;
      if (available()) log(`[update] versão ${next.version} disponível (instalada: ${current})`);
    } catch (e) {
      checkError = e?.name === "TimeoutError" ? "Sem resposta do GitHub." : e?.message || "Falha ao consultar o GitHub.";
      if (e?.cause?.code) checkError = "Sem conexão com o GitHub.";
      log(`[update] consulta falhou: ${checkError}`);
    } finally {
      checkedAt = now();
      checking = null;
    }
  }

  /** Consulta o GitHub. Sem `force`, respeita o intervalo de 12 h; com `force`, no máximo uma vez a cada 30 s. */
  function check({ force = false } = {}) {
    if (checking) return checking;
    const gap = now() - lastNetworkCheck;
    // A busca automática tolera 1 min de folga, para o timer de 12 h nunca ser recusado por chegar um pouco antes.
    if (lastNetworkCheck && gap < (force ? MIN_FORCED_GAP : CHECK_EVERY - 60000)) return Promise.resolve();
    checking = doCheck();
    return checking;
  }

  async function doDownload() {
    const { asset, version } = release;
    const file = path.join(dir, asset.name);
    dl = { status: "downloading", version, received: 0, total: asset.size, error: null, file: null, readyAt: null };
    try {
      fs.mkdirSync(dir, { recursive: true });
      // Um download anterior completo e íntegro não precisa ser baixado de novo.
      if (fs.existsSync(file) && fs.statSync(file).size === asset.size && (await sha256File(file)) === asset.sha256) {
        dl = { ...dl, status: "ready", received: asset.size, file, readyAt: now() };
        return;
      }
      const res = await fetch(asset.url, { headers: { "user-agent": `PC-Monitor/${current}` }, signal: AbortSignal.timeout(30 * 60 * 1000) });
      if (!res.ok || !res.body) throw new Error(`O download respondeu ${res.status}.`);
      const part = `${file}.part`;
      const hash = crypto.createHash("sha256");
      const body = Readable.fromWeb(res.body);
      body.on("data", (c) => {
        hash.update(c);
        dl.received += c.length;
        if (dl.received > asset.size) body.destroy(new Error("O instalador veio maior que o esperado."));
      });
      await pipeline(body, fs.createWriteStream(part));
      if (dl.received !== asset.size || hash.digest("hex") !== asset.sha256) {
        fs.rmSync(part, { force: true });
        throw new Error("O instalador baixado não confere com o publicado (SHA-256). Nada foi instalado.");
      }
      fs.renameSync(part, file);
      // Instaladores de versões anteriores não servem mais.
      for (const f of fs.readdirSync(dir)) if (f !== asset.name && /\.msi(\.part)?$/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
      dl = { ...dl, status: "ready", file, readyAt: now() };
      log(`[update] ${asset.name} baixado e conferido`);
    } catch (e) {
      dl = { ...dl, status: "error", error: e?.message || "Falha no download." };
      log(`[update] download falhou: ${dl.error}`);
    } finally {
      downloading = null;
    }
  }

  function download() {
    if (!available()) return Promise.reject(new Error("Não há versão nova para baixar."));
    if (downloading) return downloading;
    if (dl.status === "ready" && dl.version === release.version && fs.existsSync(dl.file)) return Promise.resolve();
    downloading = doDownload();
    return downloading;
  }

  /** Pedido de "Instalar agora": baixa (se preciso) e deixa o pedido para a bandeja abrir o instalador. */
  function requestInstall() {
    if (!available()) throw new Error("Não há versão nova para instalar.");
    install = { version: release.version, requestedAt: now(), launchedAt: null };
    download().catch(() => {});
    return state({ local: true });
  }

  /**
   * A bandeja avisa que abriu o instalador (o Windows pede a confirmação de administrador em seguida), ou, com
   * `error`, que se recusou a abri-lo (o painel mostra o motivo e oferece tentar de novo).
   */
  function markLaunched(requestedAt, error) {
    if (!install || install.requestedAt !== requestedAt) return false;
    if (error) {
      dl = { ...dl, status: "error", error: String(error).slice(0, 300) };
      log(`[update] a bandeja não abriu o instalador: ${dl.error}`);
      return false;
    }
    install = { ...install, launchedAt: now() };
    return true;
  }

  function setAutoCheck(on) {
    settings.autoCheck = !!on;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
    } catch (e) { log(`[update] não foi possível salvar a preferência: ${e.message}`); }
    if (settings.autoCheck) check();
  }

  /** Consulta 30 s depois de ligar e depois a cada 12 h, se a busca automática estiver ligada. */
  function start({ first = FIRST_CHECK, every = CHECK_EVERY } = {}) {
    const tick = () => { if (settings.autoCheck) check(); };
    timer = setTimeout(function run() { tick(); timer = setTimeout(run, every); timer.unref?.(); }, first);
    timer.unref?.();
  }

  function stop() { clearTimeout(timer); }

  return { state, check, download, requestInstall, markLaunched, setAutoCheck, start, stop };
}
