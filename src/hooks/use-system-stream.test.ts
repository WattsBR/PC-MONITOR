import { expect, test } from "vitest";
import { historyPoint } from "@/hooks/use-system-stream";
import type { Tick } from "@/types";

const GB = 1024 ** 3;

const tick = (over: Partial<Tick> = {}) => ({
  at: 1000,
  cpu: { load: 24, util: 18, mhz: 3950, cores: [] },
  memory: { total: 16 * GB, available: 4 * GB, committed: 12 * GB, commitLimit: 24 * GB },
  net: [{ name: "Ethernet", rx: 1000, tx: 200, bandwidth: 1e9 }, { name: "Tailscale", rx: 50, tx: 5, bandwidth: 0 }],
  gpu: { engines: {}, dedicated: 0, shared: 0, load: 30 },
  gpuList: [{ luid: "luid_a", engines: {}, load: 30, dedicated: 0, shared: 0 }, { luid: "luid_b", engines: {}, load: 2, dedicated: 0, shared: 0 }],
  ping: { target: "1.1.1.1:443", ms: 18, avg: 20, jitter: 1, loss: 0 },
  ...over,
}) as unknown as Tick;

test("a live sample becomes a history point with the same fields the server keeps", () => {
  expect(historyPoint(tick())).toEqual({
    at: 1000, cpu: 24, mhz: 3950, gpu: 30, mem: 75, commit: 50, ping: 18, rx: 1050, tx: 205,
    gpuBy: { luid_a: 30, luid_b: 2 },
  });
});

// Regression: without gpuBy, each GPU card's chart fell to 0% once the first 90 s of history scrolled away.
test("every point carries the per-GPU load", () => {
  expect(historyPoint(tick()).gpuBy).toEqual({ luid_a: 30, luid_b: 2 });
  expect(historyPoint(tick({ gpuList: undefined })).gpuBy).toEqual({});
});

test("no GPU counters, no ping, no commit limit", () => {
  const p = historyPoint(tick({ gpu: null, ping: null, memory: { total: 16 * GB, available: 16 * GB, committed: 0, commitLimit: 0 } as Tick["memory"] }));
  expect(p).toMatchObject({ gpu: 0, ping: null, commit: 0, mem: 0 });
});
