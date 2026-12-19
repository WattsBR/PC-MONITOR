import { describe, expect, test } from "vitest";
import { keyBytes, pushSupport } from "@/lib/push";

const env = { secure: true, ios: false, standalone: false, hasApi: true, permission: "default" as NotificationPermission };

describe("pushSupport", () => {
  test("pelo http da rede de casa não dá: precisa do endereço seguro", () => {
    expect(pushSupport({ ...env, secure: false })).toBe("insecure");
    expect(pushSupport({ ...env, secure: false, ios: true, standalone: true })).toBe("insecure");
  });
  test("no Safari do iPhone, só pelo ícone da Tela de Início", () => {
    expect(pushSupport({ ...env, ios: true, hasApi: false })).toBe("ios-browser");
    expect(pushSupport({ ...env, ios: true, standalone: true })).toBe("ready");
  });
  test("navegador sem push e permissão bloqueada", () => {
    expect(pushSupport({ ...env, hasApi: false, permission: null })).toBe("unsupported");
    expect(pushSupport({ ...env, permission: "denied" })).toBe("denied");
    expect(pushSupport({ ...env, permission: "granted" })).toBe("ready");
  });
});

test("keyBytes decodifica a chave VAPID em base64url (65 bytes, começa em 0x04)", () => {
  const key = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
  const b = keyBytes(key);
  expect(b).toHaveLength(65);
  expect(b[0]).toBe(4);
  expect(Buffer.from(b).toString("base64url")).toBe(key);
});
