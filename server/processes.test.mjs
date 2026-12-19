import { describe, expect, test } from "vitest";
import { createProcessControl } from "./processes.mjs";

const OWN = [9000, 9001];

/** Fake process list + fake taskkill: nothing on this PC is ever ended by the tests. */
function setup(list, { at = Date.now(), fail = [] } = {}) {
  const ended = [];
  const end = async (pid, force) => {
    ended.push({ pid, force });
    return fail.includes(pid) ? { pid, ok: false, error: "Sem permissão" } : { pid, ok: true };
  };
  const pc = createProcessControl(() => ({ at, list }), () => OWN, end);
  return { pc, ended };
}

const procs = [
  { pid: 4, name: "System", cpu: 0, mem: 0 },
  { pid: 812, name: "svchost", cpu: 0, mem: 10 },
  { pid: 9000, name: "node", cpu: 1, mem: 50 },
  { pid: 1200, name: "chrome", cpu: 5, mem: 300 },
  { pid: 1201, name: "chrome", cpu: 2, mem: 200 },
  { pid: 1300, name: "Notepad", cpu: 0, mem: 20 },
];

describe("list", () => {
  test("marks Windows essentials, PC Monitor itself and system PIDs as protected", () => {
    const { pc } = setup(procs);
    const byPid = Object.fromEntries(pc.list().processes.map((p) => [p.pid, p.protected]));
    expect(byPid).toEqual({ 4: true, 812: true, 9000: true, 1200: false, 1201: false, 1300: false });
  });
});

describe("kill", () => {
  test("close (not force) ends only the picked process", async () => {
    const { pc, ended } = setup(procs);
    const r = await pc.kill({ pid: 1300, name: "Notepad", force: false });
    expect(r).toMatchObject({ status: 200, name: "Notepad", force: false, ended: 1 });
    expect(ended).toEqual([{ pid: 1300, force: false }]);
  });

  test("force all ends every process with that name", async () => {
    const { pc, ended } = setup(procs);
    const r = await pc.kill({ pid: 1200, name: "chrome", force: true, all: true });
    expect(r.ended).toBe(2);
    expect(ended.map((e) => e.pid)).toEqual([1200, 1201]);
    expect(ended.every((e) => e.force)).toBe(true);
  });

  test("reports per-process failures", async () => {
    const { pc } = setup(procs, { fail: [1201] });
    const r = await pc.kill({ pid: 1200, name: "chrome", force: true, all: true });
    expect(r.ended).toBe(1);
    expect(r.results.find((x) => x.pid === 1201)).toMatchObject({ ok: false });
  });

  test("a reused PID (same number, other program) is refused", async () => {
    const { pc, ended } = setup(procs);
    expect(await pc.kill({ pid: 1300, name: "chrome", force: true })).toMatchObject({ status: 409 });
    expect(ended).toEqual([]);
  });

  test("protected processes are refused with the reason", async () => {
    const { pc, ended } = setup(procs);
    expect(await pc.kill({ pid: 812, name: "svchost", force: true })).toMatchObject({ status: 403, error: expect.stringMatching(/essencial/) });
    expect(await pc.kill({ pid: 9000, name: "node", force: true })).toMatchObject({ status: 403, error: expect.stringMatching(/PC Monitor/) });
    expect(await pc.kill({ pid: 4, name: "System", force: true })).toMatchObject({ status: 403 });
    expect(ended).toEqual([]);
  });

  test("protection is case-insensitive", async () => {
    const { pc } = setup([{ pid: 700, name: "LSASS", cpu: 0, mem: 1 }]);
    expect(await pc.kill({ pid: 700, name: "LSASS", force: true })).toMatchObject({ status: 403 });
  });

  test("a stale process list is refused (the PID may already belong to something else)", async () => {
    const { pc, ended } = setup(procs, { at: Date.now() - 6000 });
    expect(await pc.kill({ pid: 1300, name: "Notepad", force: true })).toMatchObject({ status: 503 });
    expect(ended).toEqual([]);
  });

  test("garbage input does not end anything", async () => {
    const { pc, ended } = setup(procs);
    expect((await pc.kill({})).status).toBe(409);
    expect((await pc.kill({ pid: "1300", name: null })).status).toBe(409);
    expect(ended).toEqual([]);
  });
});
