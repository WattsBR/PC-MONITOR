import { api, isIOS, isStandalone } from "@/lib/api";

/**
 * O que este aparelho permite com os avisos (Web Push):
 * - insecure:    aberto por http (rede de casa ou Tailscale sem https); push só funciona em conexão segura
 * - ios-browser: aba do Safari no iPhone; lá o push só existe no app da Tela de Início
 * - unsupported: navegador sem push
 * - denied:      o usuário bloqueou as notificações deste site
 * - ready:       pode ligar (ou já está ligado)
 */
export type PushSupport = "insecure" | "ios-browser" | "unsupported" | "denied" | "ready";

export function pushSupport(env: {
  secure: boolean; ios: boolean; standalone: boolean; hasApi: boolean; permission: NotificationPermission | null;
}): PushSupport {
  if (!env.secure) return "insecure";
  if (env.ios && !env.standalone) return "ios-browser";
  if (!env.hasApi) return "unsupported";
  if (env.permission === "denied") return "denied";
  return "ready";
}

export function currentSupport(): PushSupport {
  const hasApi = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return pushSupport({
    secure: window.isSecureContext,
    ios: isIOS(),
    standalone: isStandalone(),
    hasApi,
    permission: "Notification" in window ? Notification.permission : null,
  });
}

/** Chave pública VAPID (base64url) no formato que pushManager.subscribe espera. */
export function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function registration() {
  // Em produção o main.tsx já registra; no npm run dev, não.
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  return reg;
}

/** Ligado de verdade: o servidor tem a inscrição e é a mesma que o navegador mantém. */
export async function pushIsOn(): Promise<boolean> {
  const [server, reg] = await Promise.all([api.push(), navigator.serviceWorker.getRegistration()]);
  if (!server.endpoint || !reg) return false;
  const sub = await reg.pushManager.getSubscription();
  return sub?.endpoint === server.endpoint;
}

/**
 * Liga os avisos. `permission` vem de Notification.requestPermission(), chamado direto no toque do usuário (o iPhone
 * só mostra o pedido de permissão dentro do gesto).
 */
export async function enablePush(permission: Promise<NotificationPermission>) {
  if ((await permission) !== "granted") throw new Error("Permissão de notificações não concedida.");
  const [{ publicKey }, reg] = await Promise.all([api.push(), registration()]);
  // Uma inscrição antiga pode ter sido feita com outra chave (outro PC, dados apagados): começa do zero.
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await api.setPush(sub.toJSON());
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe().catch(() => {});
  await api.pushOff();
}
