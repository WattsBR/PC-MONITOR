import * as React from "react";
import { Loader2 } from "lucide-react";
import { TooltipProvider } from "@/components/ui/charts";
import { DeskView } from "@/components/ui/desk";
import { PairDialog, PairScreen } from "@/components/ui/pairing";
import { SystemBento } from "@/components/ui/system-bento";
import { useSystemStream } from "@/hooks/use-system-stream";
import { api } from "@/lib/api";
import type { Me } from "@/types";

const DESK_KEY = "pcmon-desk";

function useDeskMode() {
  const [desk, setDesk] = React.useState(() => {
    if (new URLSearchParams(location.search).has("painel")) return true;
    try { return localStorage.getItem(DESK_KEY) === "1"; } catch { return false; }
  });
  const set = React.useCallback((on: boolean) => {
    try { localStorage.setItem(DESK_KEY, on ? "1" : "0"); } catch { /* private mode */ }
    setDesk(on);
    // Fullscreen needs the click that called us; ignore browsers that refuse it.
    if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, []);
  return [desk, set] as const;
}

export default function App() {
  const [me, setMe] = React.useState<Me | null>(null);
  const [meError, setMeError] = React.useState(false);
  const [pairOpen, setPairOpen] = React.useState(() => location.hash === "#parear");
  const [desk, setDesk] = useDeskMode();
  const { snap, connected } = useSystemStream(!!me?.paired);

  const loadMe = React.useCallback(() => {
    api.me().then((m) => { setMe(m); setMeError(false); }).catch(() => { setMeError(true); setTimeout(loadMe, 3000); });
  }, []);
  React.useEffect(loadMe, [loadMe]);

  // The tray's "Parear aparelho" opens http://localhost:5050/#parear.
  React.useEffect(() => {
    const on = () => { if (location.hash === "#parear") setPairOpen(true); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const closePair = React.useCallback(() => {
    setPairOpen(false);
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }, []);

  const loading = (
    <div className="grid min-h-[70vh] place-items-center text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-2">
        <Loader2 className="size-4 animate-spin" />
        {meError ? "Conectando ao servidor…" : me?.paired && connected ? "Lendo sensores…" : "Conectando ao servidor…"}
      </span>
    </div>
  );

  if (me && !me.paired) {
    return (
      <main className="min-h-screen w-full px-5 py-8">
        <PairScreen onPaired={loadMe} />
      </main>
    );
  }

  return (
    <TooltipProvider>
      {snap?.latest && desk ? (
        <DeskView snap={snap} connected={connected} onExit={() => setDesk(false)} />
      ) : (
        <main className="min-h-screen w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
          {snap?.latest && me ? (
            <SystemBento snap={snap} connected={connected} me={me} onDesk={() => setDesk(true)} onPair={() => setPairOpen(true)} />
          ) : loading}
        </main>
      )}
      {pairOpen && me?.local && <PairDialog onClose={closePair} />}
    </TooltipProvider>
  );
}
