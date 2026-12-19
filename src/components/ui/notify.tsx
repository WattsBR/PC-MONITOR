import * as React from "react";
import { Bell, BellOff, BellRing, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { currentSupport, disablePush, enablePush, pushIsOn, type PushSupport } from "@/lib/push";
import { cn } from "@/lib/utils";

const HINT: Record<Exclude<PushSupport, "ready">, string> = {
  insecure:
    "Os avisos precisam do endereço seguro (https). No PC, abra Parear aparelho, ligue o endereço seguro e pareie este aparelho por ele.",
  "ios-browser":
    "No iPhone os avisos chegam só pelo app: no Safari, toque em Compartilhar → Adicionar à Tela de Início, abra pelo ícone e pareie por ele.",
  unsupported: "Este navegador não recebe notificações de sites.",
  denied:
    "As notificações estão bloqueadas para o PC Monitor. Libere nos ajustes do aparelho (no iPhone: Ajustes → Notificações → PC Monitor) e volte aqui.",
};

/**
 * "Avisos" no cabeçalho de um aparelho pareado: liga as notificações dos alertas do PC neste aparelho.
 * O painel abre numa linha própria abaixo dos botões, que cabe na tela do celular.
 */
export function NotifyControl({ buttonClass }: { buttonClass: string }) {
  const [support, setSupport] = React.useState<PushSupport>(() => currentSupport());
  const [on, setOn] = React.useState<boolean | null>(null);
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ text: string; error?: boolean } | null>(null);

  React.useEffect(() => {
    if (support !== "ready") { setOn(false); return; }
    pushIsOn().then(setOn, () => setOn(false));
  }, [support]);

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ text });
    } catch (e) {
      setMsg({ text: (e as Error).message, error: true });
    } finally {
      setSupport(currentSupport());
      setBusy(false);
    }
  };

  // Notification.requestPermission() precisa ser chamado direto no toque: o iPhone ignora o pedido fora do gesto.
  const turnOn = () => {
    const permission = Notification.requestPermission();
    run(async () => {
      await enablePush(permission);
      setOn(true);
      await api.pushTest().catch(() => {});
      return "Avisos ligados. Mandei um aviso de teste para este aparelho.";
    });
  };
  const turnOff = () => run(async () => { await disablePush(); setOn(false); });
  const test = () => run(async () => { await api.pushTest(); return "Aviso de teste enviado."; });

  const Icon = on ? BellRing : support === "ready" ? Bell : BellOff;
  return (
    <>
      <button
        type="button"
        className={cn(buttonClass, on && "text-foreground")}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Notificações dos alertas do PC neste aparelho"
      >
        <Icon className={cn("size-3.5", on && "text-c-green")} />
        {on ? "Avisos ligados" : "Avisos"}
      </button>
      {open && (
        <div className="w-full rounded-2xl border border-border bg-card px-4 py-3 text-[12px] text-muted-foreground order-last">
          {support !== "ready" ? (
            <p>{HINT[support]}</p>
          ) : on === null ? (
            <p className="inline-flex items-center gap-2"><Loader2 className="size-3.5 animate-spin" /> Verificando…</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              <p>
                {on
                  ? "Este aparelho recebe uma notificação quando o PC esquentar, ficar sem memória ou sem espaço em disco, ou a cota de IA chegar perto do limite."
                  : "Receba uma notificação neste aparelho quando o PC esquentar, ficar sem memória ou sem espaço em disco, ou a cota de IA chegar perto do limite. Chega mesmo com o app fechado."}
              </p>
              <div className="flex flex-wrap gap-2">
                {on ? (
                  <>
                    <button type="button" className={buttonClass} onClick={test} disabled={busy}>Enviar teste</button>
                    <button type="button" className={buttonClass} onClick={turnOff} disabled={busy}>Desligar</button>
                  </>
                ) : (
                  <button type="button" className={cn(buttonClass, "text-foreground")} onClick={turnOn} disabled={busy}>
                    {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Bell className="size-3.5 text-c-green" />}
                    Ligar avisos
                  </button>
                )}
              </div>
            </div>
          )}
          {msg && <p className={cn("mt-2", msg.error ? "text-destructive" : "text-c-green")}>{msg.text}</p>}
        </div>
      )}
    </>
  );
}
