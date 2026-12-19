import * as React from "react";
import qrcode from "qrcode-generator";
import { BellRing, Check, ExternalLink, Pencil, Laptop, Loader2, Lock, RefreshCw, Share, ShieldCheck, Smartphone, Trash2, TriangleAlert, X } from "lucide-react";
import { api, guessDeviceName, isIOS, isStandalone } from "@/lib/api";
import { defaultPairIndex, deviceVia } from "@/lib/net";
import { cn } from "@/lib/utils";
import type { Device, TailscaleInfo } from "@/types";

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
  // No Safari do iPhone, o ícone da Tela de Início tem pareamento próprio: parear aqui sozinho gastaria o código.
  const iosBrowser = React.useMemo(() => isIOS() && !isStandalone(), []);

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
    if (fromLink.length === 6 && !tried.current && !iosBrowser) { tried.current = true; submit(fromLink); }
  }, [fromLink, submit, iosBrowser]);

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
      {iosBrowser && (
        <div className="rounded-2xl border border-c-green/40 bg-c-green/10 p-4 text-[13px] leading-relaxed text-muted-foreground">
          <div className="mb-1 flex items-center gap-2 font-semibold text-foreground"><Share className="size-4 text-c-green" />Vai usar como app?</div>
          Toque em <b className="text-foreground">Compartilhar</b> → <b className="text-foreground">Adicionar à Tela de Início</b>, abra o
          PC Monitor pelo ícone novo e digite lá o código{fromLink.length === 6 && <> <b className="font-mono text-foreground">{fromLink}</b></>}.
          O ícone não aproveita o pareamento feito no Safari. Para usar só no Safari, toque em <b className="text-foreground">Parear</b>.
        </div>
      )}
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
  const [ts, setTs] = React.useState<TailscaleInfo | null>(null);
  const [tsBusy, setTsBusy] = React.useState(false);
  const [tsError, setTsError] = React.useState<string | null>(null);
  const [renaming, setRenaming] = React.useState<string | null>(null); // id do aparelho com o nome em edição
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

  const loadTs = React.useCallback(() => { api.tailscale().then(setTs).catch(() => {}); }, []);

  /** Liga ou desliga o endereço seguro; depois gera um código novo, para o QR code já usar o endereço certo. */
  const setServe = async (on: boolean) => {
    setTsBusy(true);
    setTsError(null);
    try {
      setTs(await api.setTailscaleServe(on));
      setLanChoice(null);
      start();
    } catch (e) {
      setTsError((e as Error).message);
    } finally { setTsBusy(false); }
  };

  React.useEffect(() => {
    start();
    loadDevices();
    loadTs();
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
  }, [start, loadDevices, loadTs, onClose]);

  const lan = pairing?.lan ?? [];
  const lanIdx = lanChoice !== null && lanChoice < lan.length ? lanChoice : defaultPairIndex(lan);
  const hasTailscale = lan.some((a) => a.kind === "tailscale");
  const url = lan[lanIdx] && pairing ? `${lan[lanIdx].url}/?pair=${pairing.code}` : null;
  const kind = lan[lanIdx]?.kind;
  const viaTailscale = kind === "tailscale" || kind === "tailscale-https";
  const left = pairing ? Math.max(0, Math.round((pairing.expiresAt - now) / 1000)) : 0;
  const expired = !!pairing && left === 0;

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-safe-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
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
                  {kind === "tailscale-https" && (
                    <> No <b className="text-foreground">iPhone</b>, para usar como app: abra o endereço no Safari, toque em
                    Compartilhar → Adicionar à Tela de Início e digite o código <b className="text-foreground">no ícone</b> (ele tem
                    pareamento próprio).</>
                  )}
                </li>
              ) : (
                <li>
                  <b className="text-foreground">1.</b> Conecte o celular na mesma rede Wi-Fi deste PC.
                  {hasTailscale && " Por este endereço o painel só abre em casa; para usar também na rua, escolha Tailscale em Rede."}
                </li>
              )}
              <li><b className="text-foreground">2.</b> Aponte a câmera para o QR code e abra o link.</li>
              <li><b className="text-foreground">3.</b> Ou abra <span className="font-mono text-foreground">{lan[lanIdx]?.url.replace(/^https?:\/\//, "") ?? "…"}</span> e digite o código:</li>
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
              <label className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                Rede
                <select className="h-8 min-w-0 flex-1 truncate rounded-lg border border-border bg-background px-2 font-mono text-xs text-foreground" value={lanIdx} onChange={(e) => setLanChoice(Number(e.target.value))}>
                  {lan.map((a, i) => (
                    <option key={a.address} value={i}>
                      {a.kind === "tailscale-https" ? `Seguro (https) · em casa e na rua · ${a.address}`
                        : a.kind === "tailscale" ? `Tailscale · em casa e na rua · ${a.address}` : `Só em casa · ${a.address} · ${a.name}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <SecureAddress ts={ts} busy={tsBusy} error={tsError} onServe={setServe} onRecheck={loadTs} />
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
                    {renaming === d.id ? (
                      <RenameField
                        initial={d.name}
                        onCancel={() => setRenaming(null)}
                        onSave={async (name) => { await api.renameDevice(d.id, name); setRenaming(null); loadDevices(); }}
                      />
                    ) : (
                    <>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 truncate text-[13px]">
                        {d.name}
                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {deviceVia(d.ip) === "tailscale" ? "Tailscale" : "rede de casa"}
                        </span>
                        {d.online && <span className="rounded-md bg-c-green/15 px-1.5 py-0.5 text-[10px] font-semibold text-c-green">conectado</span>}
                        {d.push && <span title="Recebe os alertas como notificação"><BellRing className="size-3.5 text-c-green" aria-label="avisos ligados" /></span>}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">{d.ip} · visto {ago(d.lastSeen)} · pareado em {new Date(d.created).toLocaleDateString("pt-BR")}</div>
                    </div>
                    <button type="button" className={ghostBtn} onClick={() => setRenaming(d.id)} aria-label={`Renomear ${d.name}`}>
                      <Pencil className="size-3.5" />Renomear
                    </button>
                    <button
                      type="button"
                      className={cn(ghostBtn, "hover:border-destructive/50 hover:text-destructive")}
                      onClick={() => api.revoke(d.id).then(loadDevices)}
                      aria-label={`Revogar ${d.name}`}
                    >
                      <Trash2 className="size-3.5" />Revogar
                    </button>
                    </>
                    )}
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

/** Nome de um aparelho pareado em edição: Enter salva, Esc cancela (sem fechar a janela). */
function RenameField({ initial, onSave, onCancel }: { initial: string; onSave: (name: string) => Promise<void>; onCancel: () => void }) {
  const [value, setValue] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async () => {
    const name = value.trim();
    if (!name) return setError("Digite um nome.");
    if (name === initial) return onCancel();
    setBusy(true);
    try { await onSave(name); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <form className="flex min-w-0 flex-1 flex-col gap-1" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="flex min-w-0 items-center gap-2">
        <input
          autoFocus
          className={cn(field, "h-9 min-w-0 flex-1 text-[13px] text-foreground")}
          value={value}
          maxLength={60}
          aria-label="Novo nome do aparelho"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => { setValue(e.target.value); setError(null); }}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
        />
        <button type="submit" className={cn(ghostBtn, "text-foreground")} disabled={busy}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5 text-c-green" />}Salvar
        </button>
        <button type="button" className={ghostBtn} onClick={onCancel} disabled={busy}>Cancelar</button>
      </div>
      {error && <p role="alert" className="text-[12px] text-destructive">{error}</p>}
    </form>
  );
}

/**
 * O endereço seguro do Tailscale (https://<pc>.<tailnet>.ts.net): ligar, corrigir, desligar, ou o que falta na conta.
 * Não aparece quando o PC não tem Tailscale ligado.
 */
function SecureAddress({ ts, busy, error, onServe, onRecheck }: {
  ts: TailscaleInfo | null; busy: boolean; error: string | null; onServe: (on: boolean) => void; onRecheck: () => void;
}) {
  if (!ts?.installed || !ts.running || !ts.dnsName) return null;
  const box = "rounded-xl border border-border bg-muted/40 p-3 text-[12px] leading-relaxed text-muted-foreground";
  const small = cn(ghostBtn, "h-8 px-2.5 text-xs");
  const err = error && <p role="alert" className="mt-2 text-destructive">{error}</p>;

  if (ts.serve === "on") {
    return (
      <div className={cn(box, "flex flex-wrap items-center gap-2")}>
        <Lock className="size-3.5 text-c-green" />
        <span>Endereço seguro ativo: <span className="font-mono text-foreground">{ts.url?.replace("https://", "")}</span></span>
        <button type="button" className={cn(small, "ml-auto")} disabled={busy} onClick={() => onServe(false)}>Desligar</button>
        {err}
      </div>
    );
  }
  if (ts.serve === "legacy") {
    return (
      <div className={cn(box, "border-c-orange/50")}>
        <div className="flex items-center gap-2 font-semibold text-foreground"><TriangleAlert className="size-3.5 text-c-orange" />Endereço seguro configurado do jeito antigo</div>
        O Tailscale Serve deste PC aponta para a porta principal do PC Monitor. Corrigir faz ele usar a porta exclusiva do
        endereço seguro, e os aparelhos passam a aparecer com o endereço real.
        <div className="mt-2"><button type="button" className={small} disabled={busy} onClick={() => onServe(true)}>{busy ? <Loader2 className="size-3.5 animate-spin" /> : null}Corrigir</button></div>
        {err}
      </div>
    );
  }
  if (ts.serve === "other") {
    return <div className={box}>A porta 443 do Tailscale deste PC já é usada por outra configuração do Tailscale Serve; o endereço seguro do PC Monitor não foi ligado.</div>;
  }
  if (!ts.httpsEnabled) {
    return (
      <div className={box}>
        <div className="flex items-center gap-2 font-semibold text-foreground"><Lock className="size-3.5" />Endereço seguro (https), sem porta e que vira app no iPhone</div>
        Falta liberar o HTTPS na sua conta do Tailscale, uma vez: abra a{" "}
        <a className="inline-flex items-center gap-1 text-foreground underline underline-offset-2" href={ts.adminUrl} target="_blank" rel="noopener noreferrer">página DNS do Tailscale<ExternalLink className="size-3" /></a>{" "}
        e clique em <b className="text-foreground">Enable HTTPS</b>. O nome deste PC ({ts.dnsName}) passa a constar num registro público de certificados; o endereço continua abrindo só para a sua conta do Tailscale.
        <div className="mt-2"><button type="button" className={small} onClick={onRecheck}><RefreshCw className="size-3.5" />Verificar de novo</button></div>
      </div>
    );
  }
  return (
    <div className={cn(box, "border-c-green/40")}>
      <div className="flex items-center gap-2 font-semibold text-foreground"><Lock className="size-3.5 text-c-green" />Endereço seguro disponível</div>
      <span className="font-mono text-foreground">https://{ts.dnsName}</span>: com cadeado, sem porta, só para a sua conta do Tailscale.
      No iPhone vira app na Tela de Início. Os aparelhos continuam precisando de pareamento.
      <div className="mt-2"><button type="button" className={small} disabled={busy} onClick={() => onServe(true)}>{busy ? <Loader2 className="size-3.5 animate-spin" /> : <Lock className="size-3.5" />}Ativar endereço seguro</button></div>
      {err}
    </div>
  );
}
