import { Loader2 } from "lucide-react";
import { TooltipProvider } from "@/components/ui/charts";
import { SystemBento } from "@/components/ui/system-bento";
import { useSystemStream } from "@/hooks/use-system-stream";

export default function App() {
  const { snap, connected } = useSystemStream();

  return (
    <TooltipProvider>
      <main className="min-h-screen w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        {snap?.latest ? (
          <SystemBento snap={snap} connected={connected} />
        ) : (
          <div className="grid min-h-[70vh] place-items-center text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" />
              {connected ? "Lendo sensores…" : "Conectando ao servidor…"}
            </span>
          </div>
        )}
      </main>
    </TooltipProvider>
  );
}
