import { describe, expect, test } from "vitest";
import { createTailscale, findCli, parseServe, parseStatus } from "./tailscale.mjs";

const NAME = "fleury-amd.tail7be203.ts.net";
const status = (over = {}) => ({ BackendState: "Running", Self: { DNSName: `${NAME}.` }, CertDomains: [NAME], ...over });
const serveTo = (target, port = 443) => ({ TCP: { [port]: { HTTPS: true } }, Web: { [`${NAME}:${port}`]: { Handlers: { "/": { Proxy: target } } } } });

describe("parseStatus", () => {
  test("name, running and HTTPS from tailscale status --json", () => {
    expect(parseStatus(status())).toEqual({ running: true, dnsName: NAME, httpsEnabled: true });
    expect(parseStatus(status({ CertDomains: null }))).toMatchObject({ httpsEnabled: false });
    expect(parseStatus(status({ BackendState: "Stopped" }))).toMatchObject({ running: false });
    expect(parseStatus({})).toEqual({ running: false, dnsName: null, httpsEnabled: false });
  });
});

describe("parseServe", () => {
  test.each([
    ["nothing", {}, "off"],
    ["ours, on the dedicated port", serveTo("http://127.0.0.1:6050"), "on"],
    ["ours, by hand on the main port (the unsafe setup)", serveTo("http://127.0.0.1:5050"), "legacy"],
    ["localhost spelling", serveTo("http://localhost:6050/"), "on"],
    ["another program", serveTo("http://127.0.0.1:3000"), "other"],
    ["only another HTTPS port", serveTo("http://127.0.0.1:6050", 8443), "off"],
    ["raw TCP forward on 443", { TCP: { 443: { TCPForward: "127.0.0.1:22" } } }, "other"],
    ["extra paths", { TCP: { 443: { HTTPS: true } }, Web: { [`${NAME}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:6050" }, "/x": { Proxy: "http://127.0.0.1:1" } } } } }, "other"],
  ])("%s", (_, json, expected) => {
    expect(parseServe(json, NAME, 6050, 5050)).toBe(expected);
  });
});

/** tailscale.exe falso: responde status/serve conforme o estado e registra os comandos. */
function fakeCli(state) {
  const calls = [];
  const run = async (_cli, args) => {
    calls.push(args.join(" "));
    if (state.missing) return { ok: false, stdout: "", stderr: "", missing: true };
    if (args[0] === "status") return { ok: true, stdout: JSON.stringify(state.status), stderr: "" };
    if (args.join(" ") === "serve status --json") return { ok: true, stdout: JSON.stringify(state.serve), stderr: "" };
    if (args[0] === "serve" && args.includes("off")) { state.serve = {}; return { ok: true, stdout: "", stderr: "" }; }
    if (args[0] === "serve") { state.serve = serveTo(args.at(-1)); return { ok: true, stdout: "", stderr: "" }; }
    return { ok: false, stdout: "", stderr: "?" };
  };
  return { run, calls };
}

const make = (state, extra = {}) => {
  const cli = fakeCli(state);
  let t = 0;
  const ts = createTailscale({ servePort: 6050, mainPort: 5050, run: cli.run, now: () => t, ...extra });
  return { ts, cli, tick: (ms) => { t += ms; } };
};

describe("createTailscale", () => {
  test("not installed", async () => {
    const { ts } = make({ missing: true });
    expect(await ts.info()).toMatchObject({ installed: false, url: null });
    await expect(ts.enable()).rejects.toThrow(/não está instalado/);
  });

  test("HTTPS not enabled in the account: points to the admin page", async () => {
    const { ts } = make({ status: status({ CertDomains: [] }), serve: {} });
    expect(await ts.info()).toMatchObject({ httpsEnabled: false, serve: "off", adminUrl: "https://login.tailscale.com/admin/dns" });
    await expect(ts.enable()).rejects.toThrow(/HTTPS ainda não foi liberado/);
  });

  test("enable points Serve at the dedicated port, never the main one", async () => {
    const { ts, cli } = make({ status: status(), serve: {} });
    const i = await ts.enable();
    expect(cli.calls).toContain("serve --bg --https=443 http://127.0.0.1:6050");
    expect(i).toMatchObject({ serve: "on", url: `https://${NAME}` });
  });

  test("a hand-made setup on the main port is fixed by enable", async () => {
    const { ts, cli } = make({ status: status(), serve: serveTo("http://127.0.0.1:5050") });
    expect((await ts.info()).serve).toBe("legacy");
    expect((await ts.enable()).serve).toBe("on");
    expect(cli.calls).toContain("serve --bg --https=443 http://127.0.0.1:6050");
  });

  test("another program's Serve config is left alone", async () => {
    const { ts, cli } = make({ status: status(), serve: serveTo("http://127.0.0.1:3000") });
    await expect(ts.enable()).rejects.toThrow(/outra configuração/);
    expect((await ts.disable()).serve).toBe("other");
    expect(cli.calls.some((c) => c.includes("off"))).toBe(false);
  });

  test("refuses when the dedicated port could not be opened", async () => {
    const { ts } = make({ status: status(), serve: {} }, { servePortReady: () => false });
    await expect(ts.enable()).rejects.toThrow(/porta 6050/);
  });

  test("disable turns ours off", async () => {
    const { ts } = make({ status: status(), serve: serveTo("http://127.0.0.1:6050") });
    expect((await ts.disable())).toMatchObject({ serve: "off", url: null });
  });

  test("status is cached for 30 s", async () => {
    const { ts, cli, tick } = make({ status: status(), serve: {} });
    await ts.info();
    await ts.info();
    expect(cli.calls.filter((c) => c === "status --json")).toHaveLength(1);
    tick(31_000);
    await ts.info();
    expect(cli.calls.filter((c) => c === "status --json")).toHaveLength(2);
  });

  test("findCli: env override, then the official install path", () => {
    expect(findCli({ TAILSCALE_CLI: "X:\\ts.exe" })).toBe("X:\\ts.exe");
    if (process.platform === "win32") expect(findCli({}, () => true)).toBe("C:\\Program Files\\Tailscale\\tailscale.exe");
    expect(findCli({}, () => false)).toBe("tailscale");
  });
});
