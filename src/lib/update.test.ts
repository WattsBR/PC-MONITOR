import { expect, test } from "vitest";
import { TRAY_GRACE_MS, updatePhase, updatePollMs } from "@/lib/update";
import type { UpdateState } from "@/types";

const base: UpdateState = {
  current: "1.6.0", latest: "1.7.0", available: true, notes: "", page: "", publishedAt: null, checkedAt: 0,
  checking: false, error: null, autoCheck: true,
  download: { status: "idle", version: null, received: 0, total: 0, error: null, readyAt: null },
  install: null,
};
const s = (over: Partial<UpdateState> = {}, dl: Partial<UpdateState["download"]> = {}): UpdateState =>
  ({ ...base, ...over, download: { ...base.download, ...dl } });
const asked = { install: { version: "1.7.0", requestedAt: 1000, launchedAt: null } };

test("nothing to show without a newer version", () => {
  expect(updatePhase(null, 0)).toBeNull();
  expect(updatePhase(s({ available: false }), 0)).toBeNull();
});

test("available until the user asks to install", () => {
  expect(updatePhase(s(), 0)).toEqual({ kind: "available" });
  // A request for an older version (a newer one came out since) does not count.
  expect(updatePhase(s({ install: { version: "1.6.5", requestedAt: 1, launchedAt: null } }), 0)).toEqual({ kind: "available" });
});

test("download progress, then waiting for the tray, then launched", () => {
  expect(updatePhase(s(asked, { status: "downloading", version: "1.7.0", received: 50, total: 200 }), 2000)).toEqual({ kind: "downloading", percent: 25 });
  const ready = s(asked, { status: "ready", version: "1.7.0", received: 200, total: 200, readyAt: 90_000 });
  // The tray's grace period starts when the download is ready, not when it was requested.
  expect(updatePhase(ready, 90_000 + TRAY_GRACE_MS - 1)).toEqual({ kind: "opening" });
  expect(updatePhase(ready, 90_000 + TRAY_GRACE_MS + 1)).toEqual({ kind: "no-tray" });
  expect(updatePhase({ ...ready, install: { ...asked.install, launchedAt: 95_000 } }, 200_000)).toEqual({ kind: "launched", stale: true });
  expect(updatePhase({ ...ready, install: { ...asked.install, launchedAt: 95_000 } }, 100_000)).toEqual({ kind: "launched", stale: false });
});

test("a failed download is shown with its message", () => {
  expect(updatePhase(s(asked, { status: "error", version: "1.7.0", error: "não confere" }), 0)).toEqual({ kind: "error", message: "não confere" });
});

test("polls fast only while something is moving", () => {
  expect(updatePollMs(s(), 0)).toBe(5 * 60_000);
  expect(updatePollMs(null, 0)).toBe(10_000);
  expect(updatePollMs(s({ checking: true }), 0)).toBe(1500);
  expect(updatePollMs(s(asked), 0)).toBe(1500);
  const launched = s({ install: { ...asked.install, launchedAt: 5000 } });
  expect(updatePollMs(launched, 6000)).toBe(3000);
  expect(updatePollMs(launched, 5000 + 11 * 60_000)).toBe(5 * 60_000);
});
