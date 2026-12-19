// Avisos no celular (Web Push), sem dependências: só o crypto do Node.
// - O aparelho pareado se inscreve no serviço de push do navegador dele (Apple, Google, Mozilla, Microsoft) e manda a
//   inscrição para cá; ela fica junto do aparelho em devices.json e some quando ele é revogado.
// - Quando surge um alerta, o servidor cifra a mensagem para aquele aparelho (RFC 8291, aes128gcm) e a entrega ao
//   serviço de push, que só vê bytes cifrados. Ele se identifica com um par de chaves próprio (VAPID, RFC 8292),
//   gerado na primeira vez e guardado em push.json.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const b64u = (buf) => Buffer.from(buf).toString("base64url");
const unb64u = (s) => Buffer.from(String(s), "base64url");
const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest();

// Contato exigido pelo VAPID (a Apple recusa localhost); é o endereço do projeto, nada sobre quem usa.
export const SUBJECT = "https://github.com/WattsBR/PC-Monitor";
// O mesmo alerta (mesmo id) não é avisado de novo nesse intervalo, nem depois de o servidor reiniciar.
export const REPEAT_MS = 60 * 60_000;
// Quanto tempo o serviço de push guarda o aviso se o celular estiver desligado ou sem rede.
const TTL_S = 60 * 60;

// Só os serviços de push dos navegadores: um aparelho pareado não consegue fazer o PC mandar pedidos para outro lugar
// (o roteador, por exemplo).
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

/** A inscrição que o navegador gerou ({ endpoint, keys: { p256dh, auth } }), conferida e reduzida ao necessário; ou null. */
export function validSubscription(sub) {
  if (!sub || typeof sub !== "object") return null;
  let url;
  try { url = new URL(String(sub.endpoint)); } catch { return null; }
  if (url.protocol !== "https:" || url.port || url.username || url.password || !PUSH_HOSTS.test(url.hostname)) return null;
  if (url.href.length > 1000) return null;
  const p256dh = unb64u(sub.keys?.p256dh ?? "");
  const auth = unb64u(sub.keys?.auth ?? "");
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) return null;
  return { endpoint: url.href, keys: { p256dh: b64u(p256dh), auth: b64u(auth) } };
}

/**
 * Cifra a mensagem para um aparelho (RFC 8291, um único registro aes128gcm).
 * `salt` e `senderKey` (chave privada efêmera, 32 bytes) só são passados nos testes, para usar os vetores da RFC.
 */
export function encrypt(payload, keys, { salt = crypto.randomBytes(16), senderKey } = {}) {
  const uaPublic = unb64u(keys.p256dh);
  const authSecret = unb64u(keys.auth);
  const ecdh = crypto.createECDH("prime256v1");
  if (senderKey) ecdh.setPrivateKey(senderKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);

  const prkKey = hmac(authSecret, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02: delimitador do último (e único) registro, sem preenchimento.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** Par de chaves VAPID: { publicKey (base64url, 65 bytes), privateKey (KeyObject) }. */
export function vapidFromJwk(jwk) {
  const privateKey = crypto.createPrivateKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d }, format: "jwk" });
  return { publicKey: b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)])), privateKey };
}

/** Cabeçalho Authorization do VAPID para o serviço de push de `endpoint` (JWT ES256 válido por 12 h). */
export function vapidAuth(vapid, endpoint, nowMs, subject = SUBJECT) {
  const header = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject }));
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${claims}`), { key: vapid.privateKey, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${vapid.publicKey}`;
}

/**
 * @param dataDir  onde fica push.json (chaves VAPID e quando cada alerta foi avisado)
 * @param targets  () => [{ id, name, push }] aparelhos com avisos ligados
 * @param drop     (id) => void, chamado quando o serviço de push diz que a inscrição não existe mais
 */
export function createPush({ dataDir, targets, drop, fetch = globalThis.fetch, now = Date.now, log = () => {} }) {
  const file = path.join(dataDir, "push.json");
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* primeira vez */ }
  if (!saved.vapid?.d) {
    saved.vapid = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
    saved.sent = {};
    save();
  }
  const vapid = vapidFromJwk(saved.vapid);
  const sent = saved.sent ?? {};

  function save() {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ vapid: saved.vapid, sent: saved.sent ?? {} }, null, 2));
    fs.renameSync(tmp, file);
  }

  /** Entrega um aviso a um aparelho. Resolve com "ok" | "gone" | "error" (nunca rejeita). */
  async function send(device, message, { urgency = "normal" } = {}) {
    const sub = device.push;
    try {
      const res = await fetch(sub.endpoint, {
        method: "POST",
        headers: {
          authorization: vapidAuth(vapid, sub.endpoint, now()),
          "content-encoding": "aes128gcm",
          "content-type": "application/octet-stream",
          ttl: String(TTL_S),
          urgency,
        },
        body: encrypt(JSON.stringify(message), sub.keys),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return "ok";
      // 404/410: o aparelho desligou os avisos ou desinstalou o app. A inscrição não volta a valer.
      if (res.status === 404 || res.status === 410) {
        drop(device.id);
        const why = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 120);
        log(`[avisos] ${device.name}: inscrição encerrada pelo serviço de push (${res.status}${why ? ` ${why}` : ""}); avisos desligados nesse aparelho`);
        return "gone";
      }
      log(`[avisos] ${device.name}: o serviço de push recusou (${res.status} ${(await res.text().catch(() => "")).slice(0, 120)})`);
      return "error";
    } catch (e) {
      log(`[avisos] ${device.name}: falha ao enviar (${e.message})`);
      return "error";
    }
  }

  /** Avisa todos os aparelhos inscritos sobre um alerta novo, a menos que o mesmo alerta tenha sido avisado há pouco. */
  async function notify(alert, hostname) {
    const list = targets();
    if (!list.length) return [];
    const t = now();
    if (sent[alert.id] && t - sent[alert.id] < REPEAT_MS) return [];
    sent[alert.id] = t;
    for (const [id, at] of Object.entries(sent)) if (t - at > 24 * REPEAT_MS) delete sent[id];
    saved.sent = sent;
    try { save(); } catch { /* sem disco, avisa assim mesmo */ }
    const message = { title: alert.title, body: `${hostname}: ${alert.detail}`, tag: alert.id, url: "/" };
    return Promise.all(list.map((d) => send(d, message, { urgency: alert.level === "critical" ? "high" : "normal" })));
  }

  /** Aviso de teste para um aparelho, pedido por ele mesmo. */
  const test = (device, hostname) =>
    send(device, { title: "Teste do PC Monitor", body: `Os avisos de ${hostname} vão chegar neste aparelho.`, tag: "teste", url: "/" });

  return { publicKey: vapid.publicKey, notify, test };
}
