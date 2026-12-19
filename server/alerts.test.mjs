// Run with: npm test   (node's built-in test runner, no dependencies)
import test from "node:test";
import assert from "node:assert/strict";
import { createAlerts, LIMITS } from "./alerts.mjs";

const GB = 1024 ** 3;

/** A healthy sample; each test overrides only what it needs. */
const base = (over = {}) => ({
  memory: { total: 16 * GB, available: 8 * GB, committed: 10 * GB, commitLimit: 24 * GB },
  thermal: [],
  sensors: null,
  volumes: [{ id: "C:", label: "", size: 500 * GB, free: 200 * GB }],
  quotas: null,
  ...over,
});

function setup() {
  let t = 1_000_000;
  const raised = [], cleared = [];
  const a = createAlerts({ now: () => t, onRaise: (x) => raised.push(x.id), onClear: (x) => cleared.push(x.id) });
  return { a, raised, cleared, step: (ms, sample) => { t += ms; return a.update(sample); } };
}

const hot = (c) => base({ thermal: [{ name: "CPU", celsius: c }] });

test("healthy PC: no alerts", () => {
  const { step } = setup();
  assert.deepEqual(step(0, base()), []);
});

test("temperature must stay over the limit before alerting, then clears only below the lower threshold", () => {
  const { step, raised, cleared } = setup();
  assert.equal(step(0, hot(92)).length, 0);
  assert.equal(step(5_000, hot(93)).length, 0, "a short spike is not an alert");
  const [alert] = step(LIMITS.temp.delayMs, hot(93));
  assert.equal(alert?.id, "temp");
  assert.match(alert.title, /93 °C/);
  assert.equal(step(1_000, hot(87)).length, 1, "between 85 and 90 it stays on (no flapping)");
  assert.equal(step(1_000, hot(80)).length, 0);
  assert.deepEqual(raised, ["temp"]);
  assert.deepEqual(cleared, ["temp"]);
});

test("a spike that drops before the delay never alerts", () => {
  const { step, raised } = setup();
  step(0, hot(95));
  step(5_000, hot(70));
  step(10_000, hot(95));
  assert.equal(step(5_000, hot(95)).length, 0, "the delay restarts after the value dropped");
  assert.deepEqual(raised, []);
});

test("LibreHardwareMonitor alarm limits are not readings", () => {
  const { step } = setup();
  const sensors = [
    { hardware: "DDR5", group: "Temperatures", name: "Critical Temperature Limit", value: 95, unit: "°C", kind: "temperature" },
    { hardware: "CPU", group: "Temperatures", name: "Core Max", value: 60, unit: "°C", kind: "temperature" },
  ];
  step(0, base({ sensors }));
  assert.equal(step(60_000, base({ sensors })).length, 0);
});

test("memory: same rule as the critical pressure badge", () => {
  const { step } = setup();
  const low = base({ memory: { total: 16 * GB, available: 0.5 * GB, committed: 10 * GB, commitLimit: 24 * GB } });
  step(0, low);
  const [alert] = step(LIMITS.memory.delayMs, low);
  assert.equal(alert?.id, "memory");
  const commitFull = base({ memory: { total: 16 * GB, available: 4 * GB, committed: 23.5 * GB, commitLimit: 24 * GB } });
  assert.equal(step(1_000, commitFull).length, 1, "commit charge near the limit keeps it on");
});

test("disk: 10% free, capped at 20 GB on big drives", () => {
  const { step } = setup();
  const vol = (size, free) => base({ volumes: [{ id: "D:", label: "Dados", size: size * GB, free: free * GB }] });
  assert.equal(step(0, vol(4000, 300)).length, 0, "300 GB free on a 4 TB drive is fine");
  assert.equal(step(0, vol(4000, 15))[0]?.id, "disk:D:");
  assert.equal(step(0, vol(4000, 22)).length, 1, "stays on until 20% above the limit");
  assert.equal(step(0, vol(4000, 30)).length, 0);
  assert.equal(step(0, vol(120, 11))[0]?.title, "Disco D: quase cheio", "small drive: under 10%");
});

test("quotas: over 90%, ignoring windows that already renewed", () => {
  const { step } = setup();
  const q = (used, resetsAt) => base({
    quotas: { claude: { status: "ok", windows: [{ id: "session", label: "Sessão (5 h)", used, resetsAt, windowMin: 300 }] }, codex: { status: "no-login" } },
  });
  const future = 1_000_000 + 3_600_000;
  assert.equal(step(0, q(80, future)).length, 0);
  const [alert] = step(0, q(93, future));
  assert.equal(alert?.id, "quota:claude:session");
  assert.equal(alert.level, "warning");
  assert.equal(step(0, q(100, future))[0].level, "critical");
  assert.equal(step(0, q(100, 1)).length, 0, "stale window (already renewed) is dropped");
});

test("critical alerts come first", () => {
  const { step } = setup();
  const s = base({
    volumes: [{ id: "C:", label: "", size: 100 * GB, free: 1 * GB }],
    memory: { total: 16 * GB, available: 0.2 * GB, committed: 10 * GB, commitLimit: 24 * GB },
  });
  step(0, s);
  const list = step(LIMITS.memory.delayMs, s);
  assert.deepEqual(list.map((x) => x.id), ["memory", "disk:C:"]);
});

test("a broken reading does not stop the other rules", () => {
  const { step } = setup();
  const s = base({ volumes: [{ id: "C:", label: "", size: 100 * GB, free: 1 * GB }], quotas: { claude: { status: "ok", windows: null } } });
  assert.equal(step(0, s)[0]?.id, "disk:C:");
});
