import { afterAll, describe, expect, test } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lastRateLimits, parseClaude, parseCodex, windowLabel } from "./quotas.mjs";

describe("Claude usage response", () => {
  test("keyed shape: five_hour / seven_day with ISO reset times", () => {
    const r = parseClaude({
      five_hour: { utilization: 34, resets_at: "2026-12-19T15:00:00Z" },
      seven_day: { utilization: 61, resets_at: "2026-12-24T03:00:00Z" },
      seven_day_opus: null,
    });
    expect(r.windows).toEqual([
      { id: "five_hour", label: "Sessão (5 h)", used: 34, resetsAt: Date.parse("2026-12-19T15:00:00Z"), windowMin: 300 },
      { id: "seven_day", label: "Semanal", used: 61, resetsAt: Date.parse("2026-12-24T03:00:00Z"), windowMin: 10080 },
    ]);
    expect(r.spend).toBeNull();
  });

  test("list shape wins when both come, with the model in the label", () => {
    const r = parseClaude({
      five_hour: { utilization: 4, resets_at: null },
      limits: [
        { kind: "session", utilization: 4, resets_at: 1797677400 },
        { kind: "weekly_all", utilization: 14 },
        { kind: "weekly_scoped", utilization: 7, scope: { model: { display_name: "Fable" } } },
      ],
    });
    expect(r.windows.map((w) => [w.label, w.used])).toEqual([["Sessão (5 h)", 4], ["Semanal", 14], ["Semanal · Fable", 7]]);
    expect(r.windows[0].resetsAt).toBe(1797677400 * 1000); // seconds become ms
  });

  test("extra usage is spend, not a window, and only when enabled", () => {
    expect(parseClaude({ extra_usage: { is_enabled: true, utilization: 20, used_credits: 4, monthly_limit: 20 } }))
      .toEqual({ windows: [], spend: { used: 20, usedCredits: 4, limit: 20 } });
    expect(parseClaude({ extra_usage: { is_enabled: false, utilization: 20 } }).spend).toBeNull();
  });

  test("unknown or empty bodies do not throw", () => {
    expect(parseClaude(null)).toEqual({ windows: [], spend: null });
    expect(parseClaude({ something_new: { utilization: 50 } }).windows[0].label).toBe("something new");
  });
});

describe("Codex", () => {
  test("window labels from minutes", () => {
    expect([300, 10080, 1440 * 3, 120].map(windowLabel)).toEqual(["Sessão (5 h)", "Semanal", "3 dias", "2 h"]);
  });

  test("rate_limits as the dashboard shows it", () => {
    const r = parseCodex({
      plan_type: "plus",
      primary: { used_percent: 12, window_minutes: 300, resets_at: 1797677400 },
      secondary: { used_percent: 40, window_minutes: 10080, resets_at: 1798081200 },
      credits: { has_credits: true, balance: "5.00" },
      rate_limit_reached_type: null,
    }, 123);
    expect(r).toMatchObject({ status: "ok", plan: "plus", credits: "saldo 5.00", limitReached: false, updatedAt: 123, fromLog: true });
    expect(r.windows.map((w) => [w.id, w.label, w.used])).toEqual([["primary", "Sessão (5 h)", 12], ["secondary", "Semanal", 40]]);
  });

  test("unlimited credits and limit reached", () => {
    const r = parseCodex({ primary: { used_percent: 100, window_minutes: 300 }, credits: { unlimited: true }, rate_limit_reached_type: "primary" }, 0);
    expect(r).toMatchObject({ credits: "ilimitados", limitReached: true });
    expect(r.windows).toHaveLength(1);
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pcmon-codex-"));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  test("reads the newest rate_limits line from a session log, old and new line formats", () => {
    const file = path.join(dir, "rollout.jsonl");
    fs.writeFileSync(file, [
      JSON.stringify({ timestamp: "2026-12-19T10:00:00Z", rate_limits: { primary: { used_percent: 10 } } }),
      JSON.stringify({ type: "message", text: "hello" }),
      JSON.stringify({ timestamp: "2026-12-19T11:00:00Z", payload: { type: "token_count", rate_limits: { primary: { used_percent: 33 } } } }),
      JSON.stringify({ type: "message", text: "no limits here" }),
      "",
    ].join("\n"));
    const r = lastRateLimits(file);
    expect(r.rl.primary.used_percent).toBe(33);
    expect(r.at).toBe(Date.parse("2026-12-19T11:00:00Z"));
  });

  test("only the last 512 KB are read; a cut first line is skipped", () => {
    const file = path.join(dir, "big.jsonl");
    const old = JSON.stringify({ rate_limits: { primary: { used_percent: 1 } }, pad: "x".repeat(600 * 1024) });
    fs.writeFileSync(file, `${old}\n${JSON.stringify({ rate_limits: { primary: { used_percent: 77 } } })}\n`);
    expect(lastRateLimits(file).rl.primary.used_percent).toBe(77);
  });

  test("a log without rate limits gives nothing", () => {
    const file = path.join(dir, "none.jsonl");
    fs.writeFileSync(file, `${JSON.stringify({ type: "message" })}\n`);
    expect(lastRateLimits(file)).toBeNull();
  });
});
