import { afterEach, beforeEach, describe, expect, test } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPEAT_MS, SUBJECT, createPush, encrypt, validSubscription, vapidAuth, vapidFromJwk } from "./push.mjs";

const b64u = (b) => Buffer.from(b).toString("base64url");
const unb64u = (s) => Buffer.from(s, "base64url");
const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();

/** O lado do celular: decifra uma mensagem aes128gcm (RFC 8188/8291) com a chave privada e o segredo do aparelho. */
function decrypt(buf, uaEcdh, authSecret) {
  const salt = buf.subarray(0, 16);
  const idlen = buf[20];
  const asPublic = buf.subarray(21, 21 + idlen);
  const body = buf.subarray(21 + idlen);
  const shared = uaEcdh.computeSecret(asPublic);
  const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from("WebPush: info\0"), uaEcdh.getPublicKey(), asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
  const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(body.subarray(body.length - 16));
  const plain = Buffer.concat([d.update(body.subarray(0, body.length - 16)), d.final()]);
  expect(plain[plain.length - 1]).toBe(2); // último registro
  return plain.subarray(0, -1).toString();
}

function phone() {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, sub: { endpoint: "https://web.push.apple.com/QGuQyavXutnMUNsP", keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } } };
}

describe("encrypt (RFC 8291)", () => {
  test("reproduz o exemplo do Apêndice A da RFC 8291", () => {
    const out = encrypt("When I grow up, I want to be a watermelon", {
      p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      auth: "BTBZMqHH6r4Tts7J_aSIgg",
    }, {
      salt: unb64u("DGv6ra1nlYgDCS1FRnbzlw"),
      senderKey: unb64u("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
    });
    expect(b64u(out)).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  test("o celular decifra o que o PC cifrou, com acentos", () => {
    const p = phone();
    const msg = JSON.stringify({ title: "Temperatura alta: 93 °C", body: "Processador passou de 90 °C." });
    expect(decrypt(encrypt(msg, p.sub.keys), p.ecdh, p.auth)).toBe(msg);
  });

  test("cada envio usa sal e chave novos", () => {
    const p = phone();
    expect(b64u(encrypt("x", p.sub.keys))).not.toBe(b64u(encrypt("x", p.sub.keys)));
  });
});

describe("vapidAuth", () => {
  test("JWT ES256 com aud do serviço de push, validade de 12 h e assinatura que confere com a chave pública", () => {
    const jwk = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
    const vapid = vapidFromJwk(jwk);
    const now = 1_766_000_000_000;
    const h = vapidAuth(vapid, "https://web.push.apple.com/abc?x=1", now);
    const [, t, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
    expect(k).toBe(vapid.publicKey);
    expect(unb64u(k)).toHaveLength(65);
    const [head, claims, sig] = t.split(".");
    expect(JSON.parse(unb64u(head))).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(unb64u(claims))).toEqual({ aud: "https://web.push.apple.com", exp: now / 1000 + 12 * 3600, sub: SUBJECT });
    const pub = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" });
    expect(crypto.verify("sha256", Buffer.from(`${head}.${claims}`), { key: pub, dsaEncoding: "ieee-p1363" }, unb64u(sig))).toBe(true);
  });
});

describe("validSubscription", () => {
  const keys = phone().sub.keys;
  test.each([
    "https://web.push.apple.com/QGuQ",
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
    "https://wns2-bl2p.notify.windows.com/w/?token=BQYAAA",
  ])("aceita o serviço de push %s", (endpoint) => {
    expect(validSubscription({ endpoint, keys, extra: 1 })).toEqual({ endpoint, keys });
  });

  test.each([
    "http://web.push.apple.com/x", // sem https
    "https://192.168.0.1/admin", // roteador
    "https://localhost:5050/api/devices",
    "https://evilpush.apple.com.attacker.net/x",
    "https://web.push.apple.com:8443/x", // porta
    "https://user:pw@web.push.apple.com/x",
    "nada",
  ])("recusa %s", (endpoint) => {
    expect(validSubscription({ endpoint, keys })).toBeNull();
  });

  test("recusa chaves com tamanho errado ou ausentes", () => {
    const endpoint = "https://web.push.apple.com/x";
    expect(validSubscription({ endpoint, keys: { ...keys, auth: b64u(Buffer.alloc(8)) } })).toBeNull();
    expect(validSubscription({ endpoint, keys: { ...keys, p256dh: b64u(Buffer.alloc(65)) } })).toBeNull();
    expect(validSubscription({ endpoint })).toBeNull();
    expect(validSubscription(null)).toBeNull();
  });
});

describe("createPush", () => {
  let dir, clock, calls, status, devices, dropped, logs;
  const p = phone();
  const alert = { id: "temp", level: "critical", title: "Temperatura alta: 93 °C", detail: "Processador passou de 90 °C." };
  const fakeFetch = async (url, init) => { calls.push({ url, init }); return new Response("", { status }); };
  const make = () => createPush({
    dataDir: dir, targets: () => devices.filter((d) => d.push), drop: (id) => dropped.push(id),
    fetch: fakeFetch, now: () => clock, log: (m) => logs.push(m),
  });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pcmon-push-"));
    clock = 1_766_000_000_000;
    calls = []; status = 201; dropped = []; logs = [];
    devices = [{ id: "a1", name: "iPhone (Tela de Início)", push: p.sub }, { id: "b2", name: "Notebook", push: null }];
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test("gera as chaves VAPID uma vez e as reaproveita depois de reiniciar", () => {
    const a = make();
    expect(unb64u(a.publicKey)).toHaveLength(65);
    expect(make().publicKey).toBe(a.publicKey);
  });

  test("avisa só os aparelhos inscritos, cifrado, com urgência alta para alerta crítico", async () => {
    expect(await make().notify(alert, "FLEURY-AMD")).toEqual(["ok"]);
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0];
    expect(url).toBe(p.sub.endpoint);
    expect(init.headers).toMatchObject({ "content-encoding": "aes128gcm", ttl: "3600", urgency: "high" });
    expect(init.headers.authorization).toMatch(/^vapid t=.+, k=/);
    expect(JSON.parse(decrypt(init.body, p.ecdh, p.auth))).toEqual({
      title: "Temperatura alta: 93 °C", body: "FLEURY-AMD: Processador passou de 90 °C.", tag: "temp", url: "/",
    });
  });

  test("o mesmo alerta não é avisado de novo dentro de uma hora, nem depois de reiniciar", async () => {
    await make().notify(alert, "PC");
    clock += REPEAT_MS - 1000;
    expect(await make().notify(alert, "PC")).toEqual([]);
    expect(calls).toHaveLength(1);
    clock += 2000;
    await make().notify(alert, "PC");
    expect(calls).toHaveLength(2);
  });

  test("outro alerta é avisado na hora", async () => {
    const push = make();
    await push.notify(alert, "PC");
    await push.notify({ ...alert, id: "disk:C:", level: "warning" }, "PC");
    expect(calls.map((c) => c.init.headers.urgency)).toEqual(["high", "normal"]);
  });

  test("sem aparelhos inscritos não envia nada nem gasta o intervalo do alerta", async () => {
    const saved = devices;
    devices = [];
    const push = make();
    await push.notify(alert, "PC");
    devices = saved;
    expect(await push.notify(alert, "PC")).toEqual(["ok"]);
  });

  test("inscrição encerrada (410) desliga os avisos daquele aparelho", async () => {
    status = 410;
    expect(await make().test(devices[0], "PC")).toBe("gone");
    expect(dropped).toEqual(["a1"]);
  });

  test("recusa do serviço ou falha de rede não derrubam nada e ficam no log", async () => {
    status = 403;
    expect(await make().test(devices[0], "PC")).toBe("error");
    const broken = createPush({ dataDir: dir, targets: () => devices, drop: () => {}, fetch: async () => { throw new Error("sem rede"); }, log: (m) => logs.push(m) });
    expect(await broken.test(devices[0], "PC")).toBe("error");
    expect(dropped).toEqual([]);
    expect(logs.join("\n")).toMatch(/403[\s\S]*sem rede/);
  });
});
