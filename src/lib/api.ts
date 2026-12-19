import type { Device, KillResult, LanAddress, Me, Proc, TailscaleInfo, UpdateState } from "@/types";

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
  tailscale: () => call<TailscaleInfo>("/api/tailscale"),
  setTailscaleServe: (on: boolean) => call<TailscaleInfo>("/api/tailscale/serve", { method: "POST", body: JSON.stringify({ on }) }),
  push: () => call<{ publicKey: string; endpoint: string | null }>("/api/push"),
  setPush: (subscription: PushSubscriptionJSON) => call<{ endpoint: string }>("/api/push", { method: "POST", body: JSON.stringify({ subscription }) }),
  pushOff: () => call<{ endpoint: null }>("/api/push", { method: "POST", body: JSON.stringify({ off: true }) }),
  pushTest: () => call<{ ok: true }>("/api/push/test", { method: "POST", body: "{}" }),
  renameDevice: (id: string, name: string) => call<{ ok: true; name: string }>(`/api/devices/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  revoke: (id: string) => call<{ ok: boolean }>(`/api/devices/${id}`, { method: "DELETE", body: "{}" }),
};

/** Aberto como app (ícone na Tela de Início), não numa aba do navegador. */
export function isStandalone() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia("(display-mode: standalone)").matches;
}

/** iPhone ou iPad (o iPad se apresenta como Mac, mas tem tela de toque). */
export function isIOS(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints) {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/**
 * Nome sugerido para este aparelho. Aberto pelo ícone da Tela de Início, ganha "(Tela de Início)": no iPhone o ícone
 * tem pareamento próprio, separado do Safari, e assim os dois ficam distinguíveis na lista do PC.
 */
export function guessDeviceName(ua = navigator.userAgent, standalone = isStandalone()) {
  const base = baseDeviceName(ua);
  return standalone ? `${base} (Tela de Início)` : base;
}

function baseDeviceName(ua: string) {
  const model = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/)?.[1];
  if (model && !/^K$/.test(model)) return model.trim();
  if (/iPad/.test(ua)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Celular Android";
  if (/Windows/.test(ua)) return "PC com Windows";
  if (/Mac OS X/.test(ua)) return "Mac";
  return "Aparelho";
}
