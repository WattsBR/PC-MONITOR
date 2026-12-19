import type { Device, KillResult, LanAddress, Me, Proc, UpdateState } from "@/types";

async function call<T>(url: string, init?: RequestInit & { body?: string }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  return data as T;
}

export const api = {
  me: () => call<Me>("/api/me"),
  pair: (code: string, name: string) => call<{ ok: true; device: string }>("/api/pair", { method: "POST", body: JSON.stringify({ code, name }) }),
  forget: () => call<{ ok: true }>("/api/forget", { method: "POST", body: "{}" }),
  startPairing: () => call<{ code: string; expiresAt: number; lan: LanAddress[] }>("/api/pair/start", { method: "POST", body: "{}" }),
  cancelPairing: () => call<{ ok: true }>("/api/pair/cancel", { method: "POST", body: "{}" }),
  devices: () => call<{ devices: Device[] }>("/api/devices"),
  processes: () => call<{ at: number; processes: Proc[] }>("/api/processes"),
  kill: (p: { pid: number; name: string; force: boolean; all?: boolean }) =>
    call<KillResult>("/api/processes/kill", { method: "POST", body: JSON.stringify(p) }),
  update: () => call<UpdateState>("/api/update"),
  checkUpdate: () => call<UpdateState>("/api/update/check", { method: "POST", body: "{}" }),
  installUpdate: () => call<UpdateState>("/api/update/install", { method: "POST", body: "{}" }),
  revoke: (id: string) => call<{ ok: boolean }>(`/api/devices/${id}`, { method: "DELETE", body: "{}" }),
};

/** A friendly default name for this device, from the user agent. */
export function guessDeviceName() {
  const ua = navigator.userAgent;
  const model = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/)?.[1];
  if (model && !/^K$/.test(model)) return model.trim();
  if (/iPad/.test(ua)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Celular Android";
  if (/Windows/.test(ua)) return "PC com Windows";
  if (/Mac OS X/.test(ua)) return "Mac";
  return "Aparelho";
}
