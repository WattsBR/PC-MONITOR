import * as React from "react";
import qrcode from "qrcode-generator";
import { Check, Laptop, Loader2, RefreshCw, ShieldCheck, Smartphone, Trash2, X } from "lucide-react";
import { api, guessDeviceName } from "@/lib/api";
import { defaultPairIndex, deviceVia } from "@/lib/net";
import { cn } from "@/lib/utils";
import type { Device } from "@/types";

const Logo = () => (
  <svg viewBox="0 0 32 32" className="size-10" aria-hidden="true">
    <rect width="32" height="32" rx="9" fill="#12b863" />
    <path d="M7 19l5-6 4 4 5-8 4 5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const field =
  "h-11 w-full rounded-xl border border-border bg-background px-3.5 text-[15px] outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";
const primaryBtn =
  "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-c-green px-5 text-sm font-semibold text-black outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const ghostBtn =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-[13px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/* ---------------- unpaired device: enter the code ---------------- */

export function PairScreen({ onPaired }: { onPaired: () => void }) {
  const fromLink = React.useMemo(() => new URLSearchParams(location.search).get("pair")?.replace(/\D/g, "").slice(0, 6) ?? "", []);
  const [code, setCode] = React.useState(fromLink);
  const [name, setName] = React.useState(guessDeviceName);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const tried = React.useRef(false);

  const submit = React.useCallback(async (c: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.pair(c, name);
      history.replaceState(null, "", location.pathname);
      onPaired();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }, [name, onPaired]);

  // Opened from the QR code: the code is in the link, pair right away.
  React.useEffect(() => {
    if (fromLink.length === 6 && !tried.current) { tried.current = true; submit(fromLink); }
  }, [fromLink, submit]);

  return (
    <div className="mx-auto flex min-h-[80vh] w-full max-w-[380px] flex-col justify-center gap-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <Logo />
        <h1 className="text-2xl font-semibold tracking-[-0.03em]">Parear este aparelho</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          No computador, abra o PC Monitor e clique em <b className="text-foreground">Parear aparelho</b>. Depois leia o QR code
          com a câmera ou digite o código de 6 dígitos abaixo.
        </p>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => { e.preventDefault(); if (code.length === 6) submit(code); }}
      >
        <label className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
          Código
          <input
            className={cn(field, "h-14 text-center font-mono text-[28px] tracking-[0.35em] text-foreground")}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            autoFocus={!fromLink}
            aria-invalid={!!error}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
          Nome deste aparelho
          <input className={cn(field, "text-foreground")} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="submit" className={cn(primaryBtn, "mt-1")} disabled={busy || code.length !== 6}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
          {busy ? "Pareando…" : "Parear"}
        </button>
      </form>
      <p className="text-center text-xs leading-relaxed text-muted-foreground">
        O pareamento é feito uma vez por aparelho e pode ser revogado no PC a qualquer momento.
      </p>
    </div>
  );
}

/* ---------------- on the PC: show the code, QR and paired devices ---------------- */

function Qr({ text }: { text: string }) {
  const svg = React.useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    return q.createSvgTag({ scalable: true, margin: 2 });
  }, [text]);
  return (
    <div
      className="aspect-square w-[200px] overflow-hidden rounded-2xl bg-white p-1 [&_svg]:block [&_svg]:size-full"
      role="img"
      aria-label={`QR code para ${text}`}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

const ago = (t: number) => {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return "agora";
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return new Date(t).toLocaleDateString("pt-BR");
};

export function PairDialog({ onClose }: { onClose: () => void }) {
  const [pairing, setPairing] = React.useState<Awaited<ReturnType<typeof api.startPairing>> | null>(null);
  // null = automático: o Tailscale, se o PC tiver (defaultPairIndex); um número = o que o usuário escolheu em "Rede".
  const [lanChoice, setLanChoice] = React.useState<number | null>(null);
  const [devices, setDevices] = React.useState<Device[] | null>(null);
  const [justPaired, setJustPaired] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(Date.now());
  const known = React.useRef<Set<string> | null>(null);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);

  const start = React.useCallback(() => {
    setJustPaired(null);
    setError(null);
    api.startPairing().then(setPairing).catch((e) => setError((e as Error).message));
  }, []);

  const loadDevices = React.useCallback(() => {
    api.devices().then(({ devices }) => {
      if (known.current) {
        const added = devices.find((d) => !known.current!.has(d.id));
        if (added) { setJustPaired(added.name); setPairing(null); }
      }
      known.current = new Set(devices.map((d) => d.id));
      setDevices(devices);
    }).catch(() => {});
  }, []);

  React.useEffect(() => {
    start();
    loadDevices();
    closeRef.current?.focus();
    const poll = setInterval(loadDevices, 2500);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
      window.removeEventListener("keydown", esc);
      api.cancelPairing().catch(() => {});
    };
  }, [start, loadDevices, onClose]);

  const lan = pairing?.lan ?? [];
  const lanIdx = lanChoice !== null && lanChoice < lan.length ? lanChoice : defaultPairIndex(lan);
  const hasTailscale = lan.some((a) => a.kind === "tailscale");
  const url = lan[lanIdx] && pairing ? `${lan[lanIdx].url}/?pair=${pairing.code}` : null;
  const viaTailscale = lan[lanIdx]?.kind === "tailscale";
  const left = pairing ? Math.max(0, Math.round((pairing.expiresAt - now) / 1000)) : 0;
  const expired = !!pairing && left === 0;

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="pair-title" className="max-h-[92vh] w-full max-w-[720px] overflow-y-auto rounded-[28px] border border-border bg-card p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="pair-title" className="text-xl font-semibold tracking-[-0.03em]">Parear aparelho</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">Só aparelhos pareados veem o painel pela rede. Neste PC o acesso é sempre livre.</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar" className={cn(ghostBtn, "size-9 px-0")}>
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-5 grid gap-6 sm:grid-cols-[auto_1fr]">
          <div className="flex flex-col items-center gap-3">
            {justPaired ? (
              <div className="grid size-[200px] place-items-center rounded-2xl bg-muted text-center">
                <div className="flex flex-col items-center gap-2 px-4">
                  <span className="grid size-12 place-items-center rounded-full bg-c-green/15 text-c-green"><Check className="size-6" /></span>
                  <b className="text-sm">{justPaired}</b>
                  <span className="text-xs text-muted-foreground">pareado com sucesso</span>
                </div>
              </div>
            ) : url && !expired ? (
              <Qr text={url} />
            ) : (
              <div className="grid size-[200px] place-items-center rounded-2xl bg-muted text-center text-xs text-muted-foreground">
                {error ?? (expired ? "Código expirado" : lan.length === 0 && pairing ? "Nenhuma rede local encontrada" : <Loader2 className="size-5 animate-spin" />)}
              </div>
            )}
            {(expired || justPaired) && (
              <button type="button" className={ghostBtn} onClick={start}><RefreshCw className="size-3.5" />{justPaired ? "Parear outro" : "Gerar novo código"}</button>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <ol className="flex flex-col gap-2 text-[13px] leading-relaxed text-muted-foreground">
              {viaTailscale ? (
                <li>
                  <b className="text-foreground">1.</b> Ligue o Tailscale no celular, na mesma conta deste PC. Assim o painel abre
                  em casa e na rua, com um pareamento só.
                </li>
              ) : (
                <li>
                  <b className="text-foreground">1.</b> Conecte o celular na mesma rede Wi-Fi deste PC.
                  {hasTailscale && " Por este endereço o painel só abre em casa; para usar também na rua, escolha Tailscale em Rede."}
                </li>
              )}
              <li><b className="text-foreground">2.</b> Aponte a câmera para o QR code e abra o link.</li>
              <li><b className="text-foreground">3.</b> Ou abra <span className="font-mono text-foreground">{lan[lanIdx]?.url.replace("http://", "") ?? "…"}</span> e digite o código:</li>
            </ol>
            <div className="flex items-baseline gap-3">
              <span className={cn("font-mono text-[40px] font-medium leading-none tracking-[0.12em] tnum", (expired || justPaired) && "text-muted-foreground line-through")}>
                {pairing ? `${pairing.code.slice(0, 3)} ${pairing.code.slice(3)}` : "––– –––"}
              </span>
              {pairing && !expired && !justPaired && (
                <span className="font-mono text-xs text-muted-foreground">expira em {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
              )}
            </div>
            {lan.length > 1 && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Rede
                <select className="h-8 rounded-lg border border-border bg-background px-2 font-mono text-xs text-foreground" value={lanIdx} onChange={(e) => setLanChoice(Number(e.target.value))}>
                  {lan.map((a, i) => (
                    <option key={a.address} value={i}>
                      {a.kind === "tailscale" ? `Tailscale · em casa e na rua · ${a.address}` : `Só em casa · ${a.address} · ${a.name}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        <div className="mt-6">
          <div className="mb-1 text-[13px] text-muted-foreground">Aparelhos pareados</div>
          {devices === null ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : devices.length === 0 ? (
            <p className="border-t border-border py-3 text-[13px] text-muted-foreground">Nenhum aparelho pareado ainda.</p>
          ) : (
            <ul>
              {devices.map((d) => {
                const Icon = /PC|Mac|Windows/i.test(d.name) ? Laptop : Smartphone;
                return (
                  <li key={d.id} className="flex items-center gap-3 border-t border-border py-2.5">
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 truncate text-[13px]">
                        {d.name}
                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {deviceVia(d.ip) === "tailscale" ? "Tailscale" : "rede de casa"}
                        </span>
                        {d.online && <span className="rounded-md bg-c-green/15 px-1.5 py-0.5 text-[10px] font-semibold text-c-green">conectado</span>}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">{d.ip} · visto {ago(d.lastSeen)} · pareado em {new Date(d.created).toLocaleDateString("pt-BR")}</div>
                    </div>
                    <button
                      type="button"
                      className={cn(ghostBtn, "hover:border-destructive/50 hover:text-destructive")}
                      onClick={() => api.revoke(d.id).then(loadDevices)}
                      aria-label={`Revogar ${d.name}`}
                    >
                      <Trash2 className="size-3.5" />Revogar
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
