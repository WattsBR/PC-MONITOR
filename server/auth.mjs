// Device pairing: the PC itself (loopback + localhost Host header, not through a proxy) is always trusted;
// any other device must pair once with a short-lived 6-digit code shown on the PC,
// then carries a random key in an HttpOnly cookie. Only a SHA-256 of the key is stored.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const COOKIE = "pcm_key";
const CODE_TTL_MS = 5 * 60_000;
const CODE_MAX_TRIES = 5;
const IP_WINDOW_MS = 60_000;
const IP_MAX_TRIES = 10;

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
/** Nome de aparelho: uma linha, sem caracteres de controle, até 60 caracteres. */
const cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

// Cabeçalhos que um proxy põe no pedido. O Tailscale Serve sempre acrescenta x-forwarded-* e tailscale-*, e repassa o
// Host que o aparelho mandar: sem esta checagem, um aparelho da tailnet com "Host: localhost" passaria por "este PC".
const PROXY_HEADERS = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "tailscale-headers-info", "tailscale-user-login"];

/**
 * O pedido veio por um proxy: pela porta exclusiva do Tailscale Serve (req.viaTailscale, marcado em index.mjs) ou com
 * cabeçalhos de proxy (o Serve configurado à mão apontando para a porta principal). Nunca é "este PC".
 */
export const viaProxy = (req) => req.viaTailscale === true || PROXY_HEADERS.some((h) => h in (req.headers ?? {}));

/**
 * Endereço de quem pediu. Pela porta do Tailscale Serve, o socket é sempre 127.0.0.1; o endereço real do aparelho
 * (100.x) vem no X-Forwarded-For, que o Serve sempre escreve (e reescreve, se o aparelho mandou um falso).
 */
export function clientIp(req) {
  if (req.viaTailscale) {
    const xff = String(req.headers?.["x-forwarded-for"] ?? "").split(",").pop().trim();
    if (xff) return xff.replace(/^::ffff:/, "");
  }
  return (req.socket?.remoteAddress ?? "").replace(/^::ffff:/, "");
}

export function createAuth(dataDir) {
  const file = path.join(dataDir, "devices.json");
  let devices = [];
  try { devices = JSON.parse(fs.readFileSync(file, "utf8")).devices ?? []; } catch { /* first run */ }
  let pending = null; // { code, expiresAt, tries }
  const ipTries = new Map(); // ip -> [timestamps]
  let saveTimer = null;

  // Atomic write: temp file then rename, so a crash never leaves a half-written list.
  function save() {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ devices }, null, 2));
    fs.renameSync(tmp, file);
  }
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 5000); };

  /** Loopback socket AND a localhost Host header (a rebinding DNS name would fail the second check), not via a proxy. */
  function isLocal(req) {
    if (viaProxy(req)) return false;
    const ip = clientIp(req);
    if (ip !== "127.0.0.1" && ip !== "::1") return false;
    const host = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  }

  /** Rejects cross-site state changes: an Origin, when sent, must match the Host we were reached on. */
  function sameOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  }

  function cookieKey(req) {
    const m = (req.headers.cookie ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{20,})`));
    return m?.[1] ?? null;
  }

  /** Who is asking: { local: true } | { device } | null */
  function identify(req) {
    if (isLocal(req)) return { local: true };
    const key = cookieKey(req);
    if (!key) return null;
    const h = sha(key);
    const device = devices.find((d) => d.hash === h);
    if (!device) return null;
    device.lastSeen = Date.now();
    device.ip = clientIp(req);
    saveSoon();
    return { device };
  }

  function startPairing() {
    pending = { code: String(crypto.randomInt(0, 1_000_000)).padStart(6, "0"), expiresAt: Date.now() + CODE_TTL_MS, tries: 0 };
    return { code: pending.code, expiresAt: pending.expiresAt };
  }

  function cancelPairing() { pending = null; }

  function throttled(ip) {
    const now = Date.now();
    const list = (ipTries.get(ip) ?? []).filter((t) => now - t < IP_WINDOW_MS);
    list.push(now);
    ipTries.set(ip, list);
    return list.length > IP_MAX_TRIES;
  }

  /** Returns { ok, cookie?, device?, error? } */
  function pair(req, code, name) {
    const ip = clientIp(req);
    if (throttled(ip)) return { ok: false, status: 429, error: "Muitas tentativas. Espere um minuto." };
    if (!pending || Date.now() > pending.expiresAt) {
      pending = null;
      return { ok: false, status: 400, error: "Nenhum código ativo. Gere um novo no PC." };
    }
    const a = Buffer.from(String(code ?? "").replace(/\D/g, "").padEnd(6, "x"));
    const b = Buffer.from(pending.code);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      if (++pending.tries >= CODE_MAX_TRIES) pending = null;
      return { ok: false, status: 403, error: pending ? "Código incorreto." : "Código incorreto. Gere um novo no PC." };
    }
    pending = null;
    const key = crypto.randomBytes(32).toString("base64url");
    const device = {
      id: crypto.randomBytes(6).toString("hex"),
      name: cleanName(name) || "Aparelho",
      hash: sha(key),
      created: Date.now(),
      lastSeen: Date.now(),
      ip,
    };
    devices.push(device);
    save();
    // Pelo endereço seguro (HTTPS do Tailscale) o cookie só viaja criptografado.
    const secure = req.viaTailscale ? "; Secure" : "";
    return { ok: true, device, cookie: `${COOKIE}=${key}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure}` };
  }

  // A inscrição de avisos (endpoint e chaves) não sai do servidor: a lista mostra só se está ligada.
  function list() {
    return devices.map(({ hash, push, ...d }) => ({ ...d, push: !!push }));
  }

  /**
   * Liga (inscrição já conferida por push.mjs) ou desliga (null) os avisos de um aparelho. Uma inscrição é de um
   * aparelho só: o mesmo navegador pareado de novo vira outro aparelho, e o registro antigo não pode avisar em dobro.
   */
  function setPush(id, sub) {
    const device = devices.find((d) => d.id === id);
    if (!device) return false;
    if (sub) {
      for (const d of devices) if (d !== device && d.push?.endpoint === sub.endpoint) delete d.push;
      device.push = sub;
    } else delete device.push;
    save();
    return true;
  }

  /** Aparelhos com avisos ligados: [{ id, name, push }]. */
  const pushTargets = () => devices.filter((d) => d.push).map(({ id, name, push }) => ({ id, name, push }));

  /** Novo nome para um aparelho pareado: { ok, device? , error? }. */
  function rename(id, name) {
    const device = devices.find((d) => d.id === id);
    if (!device) return { ok: false, status: 404, error: "Aparelho não encontrado." };
    const clean = cleanName(name);
    if (!clean) return { ok: false, status: 400, error: "Digite um nome." };
    const before = device.name;
    device.name = clean;
    save();
    return { ok: true, before, name: clean };
  }

  function revoke(id) {
    const before = devices.length;
    devices = devices.filter((d) => d.id !== id);
    if (devices.length !== before) save();
    return devices.length !== before;
  }

  return {
    identify, isLocal, sameOrigin, startPairing, cancelPairing, pair, list, rename, revoke, setPush, pushTargets,
    pairingActive: () => !!pending && Date.now() < pending.expiresAt,
    clearCookie: `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`,
  };
}
