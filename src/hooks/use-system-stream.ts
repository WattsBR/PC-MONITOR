import * as React from "react";
import type { HistoryPoint, Snapshot, Tick } from "@/types";

const HISTORY = 90;

/** Subscribes to /api/stream; the first event is a full snapshot, then one tick per sample. */
export function useSystemStream(enabled = true) {
  const [snap, setSnap] = React.useState<Snapshot | null>(null);
  const [connected, setConnected] = React.useState(false);

  React.useEffect(() => {
    if (!enabled) return;
    const es = new EventSource("/api/stream");
    es.addEventListener("open", () => setConnected(true));
    es.addEventListener("error", () => {
      setConnected(false);
      // Revoked or forgotten while connected: go back to the pairing screen.
      fetch("/api/me").then((r) => r.json()).then((m) => { if (!m.paired) location.reload(); }).catch(() => {});
    });
    es.addEventListener("snapshot", (e) => {
      setSnap(JSON.parse((e as MessageEvent).data));
      setConnected(true);
    });
    es.addEventListener("tick", (e) => {
      const t: Tick = JSON.parse((e as MessageEvent).data);
      setSnap((s) => {
        if (!s) return s;
        const net = t.net.reduce((a, n) => ({ rx: a.rx + n.rx, tx: a.tx + n.tx }), { rx: 0, tx: 0 });
        const point: HistoryPoint = {
          at: t.at, cpu: t.cpu.load, mhz: t.cpu.mhz, gpu: t.gpu?.load ?? 0,
          // Same per-GPU history the server keeps (server/index.mjs onTick); without it each card's chart drops to 0.
          gpuBy: Object.fromEntries((t.gpuList ?? []).map((g) => [g.luid, g.load])),
          mem: (1 - t.memory.available / t.memory.total) * 100,
          commit: t.memory.commitLimit ? (t.memory.committed / t.memory.commitLimit) * 100 : 0,
          ping: t.ping?.ms ?? null, ...net,
        };
        return { ...s, latest: t, history: [...s.history, point].slice(-HISTORY), lhm: { ...s.lhm, connected: !!t.sensors } };
      });
    });
    return () => es.close();
  }, [enabled]);

  return { snap, connected };
}
