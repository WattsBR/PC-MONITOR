import { afterEach, beforeEach, describe, expect, test } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FEED, assetPrefixFor, compareVersions, createUpdater, parseRelease, parseVersion } from "./update.mjs";

const PREFIX = "https://github.com/WattsBR/PC-Monitor/releases/download/";
const MSI = Buffer.from("instalador de teste do PC Monitor");
const SHA = crypto.createHash("sha256").update(MSI).digest("hex");

const release = (over = {}, asset = {}) => ({
  tag_name: "v1.6.0", draft: false, prerelease: false, body: "Novidades", html_url: "https://github.com/WattsBR/PC-Monitor/releases/tag/v1.6.0",
  assets: [{ name: "PCMonitor-1.6.0-x64.msi", size: MSI.length, digest: `sha256:${SHA}`, browser_download_url: `${PREFIX}v1.6.0/PCMonitor-1.6.0-x64.msi`, ...asset }],
  ...over,
});

/** fetch falso: a URL do feed devolve `rel`; a do MSI devolve `msi`. Conta as chamadas. */
function fakeFetch(rel, msi = MSI, status = 200) {
  const calls = [];
  const fn = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith(".msi")) return new Response(msi, { status: 200 });
    return new Response(JSON.stringify(rel), { status, headers: { "content-type": "application/json" } });
  };
  fn.calls = calls;
  return fn;
}

let dir, clock;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pcmon-update-"));
  clock = 1_000_000;
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const make = (fetch, current = "1.5.0") => createUpdater({ current, dataDir: dir, fetch, now: () => clock });

describe("versions", () => {
  test("parse and compare X.Y.Z, with or without v", () => {
    expect(parseVersion("v1.6.0")).toEqual([1, 6, 0]);
    expect(parseVersion("1.6")).toBeNull();
    expect(compareVersions("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersions("v1.5.0", "1.5.0")).toBe(0);
    expect(compareVersions("1.5.0", "1.5.1")).toBe(-1);
    expect(compareVersions("?", "1.0.0")).toBe(-1);
  });
});

describe("parseRelease", () => {
  test("accepts the official MSI with its SHA-256", () => {
    const r = parseRelease(release(), PREFIX);
    expect(r).toMatchObject({ version: "1.6.0", notes: "Novidades", asset: { name: "PCMonitor-1.6.0-x64.msi", sha256: SHA } });
  });
  test.each([
    ["pre-release", release({ prerelease: true }), /liberada/],
    ["draft", release({ draft: true }), /liberada/],
    ["odd tag", release({ tag_name: "latest" }), /nome inesperado/],
    ["no MSI", release({ assets: [] }), /único/],
    ["two MSIs", release({ assets: [release().assets[0], release().assets[0]] }), /único/],
    ["MSI of another version", release({}, { name: "PCMonitor-1.5.9-x64.msi" }), /não é da versão/],
    ["no digest", release({}, { digest: undefined }), /SHA-256/],
    ["another host", release({}, { browser_download_url: "https://evil.example/PCMonitor-1.6.0-x64.msi" }), /repositório/],
    ["another repo on GitHub", release({}, { browser_download_url: "https://github.com/x/y/releases/download/v1.6.0/PCMonitor-1.6.0-x64.msi" }), /repositório/],
  ])("rejects %s", (_, rel, msg) => {
    expect(() => parseRelease(rel, PREFIX)).toThrow(msg);
  });
  test("a test feed only allows assets from its own origin", () => {
    expect(assetPrefixFor(FEED)).toBe(PREFIX);
    expect(assetPrefixFor("http://127.0.0.1:8765/latest")).toBe("http://127.0.0.1:8765/");
  });
});

describe("createUpdater", () => {
  test("finds a newer version and offers it", async () => {
    const u = make(fakeFetch(release()));
    await u.check();
    expect(u.state()).toMatchObject({ current: "1.5.0", latest: "1.6.0", available: true, error: null });
  });

  test("the same or an older version is not offered", async () => {
    const u = make(fakeFetch(release()), "1.6.0");
    await u.check();
    expect(u.state()).toMatchObject({ latest: "1.6.0", available: false });
  });

  test("errors are reported, not thrown", async () => {
    const u = make(fakeFetch({}, MSI, 404));
    await u.check();
    expect(u.state()).toMatchObject({ available: false, error: "Nenhuma versão publicada ainda." });
    const off = make(async () => { throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }); });
    await off.check();
    expect(off.state().error).toBe("Sem conexão com o GitHub.");
  });

  test("throttles checks: automatic every 12 h, manual at most every 30 s", async () => {
    const f = fakeFetch(release());
    const u = make(f);
    await u.check();
    await u.check();
    await u.check({ force: true });
    expect(f.calls).toHaveLength(1);
    clock += 31_000;
    await u.check({ force: true });
    expect(f.calls).toHaveLength(2);
    clock += 12 * 60 * 60 * 1000;
    await u.check();
    expect(f.calls).toHaveLength(3);
  });

  test("downloads, verifies and exposes the file only to this PC", async () => {
    const u = make(fakeFetch(release()));
    await u.check();
    await u.download();
    const file = path.join(dir, "updates", "PCMonitor-1.6.0-x64.msi");
    expect(fs.readFileSync(file)).toEqual(MSI);
    expect(u.state({ local: true }).download).toMatchObject({ status: "ready", file, sha256: SHA, received: MSI.length });
    expect(u.state().download.file).toBeUndefined();
  });

  test("a tampered download is deleted and never offered", async () => {
    const bad = Buffer.from("instalador de teste do PC MonitoX"); // same size, other content
    const u = make(fakeFetch(release(), bad));
    await u.check();
    await u.download();
    expect(u.state({ local: true }).download).toMatchObject({ status: "error", error: expect.stringMatching(/não confere/) });
    expect(fs.readdirSync(path.join(dir, "updates"))).toEqual([]);
  });

  test("a verified file already on disk is reused", async () => {
    const f = fakeFetch(release());
    const u = make(f);
    await u.check();
    await u.download();
    const again = make(f);
    await again.check();
    await again.download();
    expect(f.calls.filter((c) => c.endsWith(".msi"))).toHaveLength(1);
    expect(again.state().download.status).toBe("ready");
  });

  test("install request: download, then the tray marks it launched", async () => {
    const u = make(fakeFetch(release()));
    expect(() => u.requestInstall()).toThrow(/Não há versão nova/);
    await u.check();
    const s = u.requestInstall();
    expect(s.install).toMatchObject({ version: "1.6.0", requestedAt: clock, launchedAt: null });
    await u.download(); // the same download the request started
    expect(u.markLaunched(123)).toBe(false);
    expect(u.markLaunched(s.install.requestedAt)).toBe(true);
    expect(u.state().install.launchedAt).toBe(clock);
  });

  test("the tray refusing the installer shows its reason, and a retry works", async () => {
    const u = make(fakeFetch(release()));
    await u.check();
    const { install } = u.requestInstall();
    await u.download();
    expect(u.markLaunched(install.requestedAt, "O arquivo não é um instalador do PC Monitor.")).toBe(false);
    expect(u.state().download).toMatchObject({ status: "error", error: "O arquivo não é um instalador do PC Monitor." });
    clock += 1000;
    u.requestInstall();
    await u.download();
    expect(u.state().download.status).toBe("ready");
  });

  test("the automatic-check preference is saved", () => {
    const u = make(fakeFetch(release()));
    u.setAutoCheck(false);
    expect(make(fakeFetch(release())).state().autoCheck).toBe(false);
  });
});
