import { describe, expect, test } from "vitest";
import path from "node:path";
import { PassThrough } from "node:stream";
import { MAX_BODY, readJson, staticPath } from "./http.mjs";

const DIST = path.resolve("/app/dist");

describe("static files stay inside dist", () => {
  test("normal paths", () => {
    expect(staticPath(DIST, "/")).toEqual({ file: DIST + path.sep });
    expect(staticPath(DIST, "/assets/index-abc.js")).toEqual({ file: path.join(DIST, "assets", "index-abc.js") });
    expect(staticPath(DIST, "/manifest.webmanifest").file).toBe(path.join(DIST, "manifest.webmanifest"));
  });

  // Regression: startsWith(DIST) accepted a sibling folder whose name starts with "dist".
  test("a sibling folder named dist-something is refused", () => {
    expect(staticPath(DIST, "/..%2Fdist-old%2Fsecret.txt")).toEqual({ status: 403 });
  });

  // Elsewhere a backslash is an ordinary file name character, not a separator.
  test.runIf(process.platform === "win32")("on Windows, backslashes cannot leave dist either", () => {
    expect(staticPath(DIST, "/..%5Cdistx%5Csecret.txt")).toEqual({ status: 403 });
  });

  test("leaving dist is refused", () => {
    expect(staticPath(DIST, "/..%2F..%2Fpackage.json")).toEqual({ status: 403 });
    expect(staticPath(DIST, "/..")).toEqual({ status: 403 });
  });

  test("a file whose name starts with two dots is still inside dist", () => {
    expect(staticPath(DIST, "/..hidden").file).toBe(path.join(DIST, "..hidden"));
  });

  // Regression: decodeURIComponent threw on "/%E0" and took the whole server down.
  test("malformed escapes and NUL bytes are a 400, not an exception", () => {
    expect(staticPath(DIST, "/%E0")).toEqual({ status: 400 });
    expect(staticPath(DIST, "/%")).toEqual({ status: 400 });
    expect(staticPath(DIST, "/a%00.js")).toEqual({ status: 400 });
  });
});

describe("JSON bodies", () => {
  const send = (chunks, { end = true } = {}) => {
    const req = new PassThrough();
    const p = readJson(req);
    for (const c of chunks) req.write(c);
    if (end) req.end();
    return { p, req };
  };

  test("a small body, in pieces", async () => {
    expect(await send(['{"code":"12', '3456","name":"Celular"}']).p).toEqual({ body: { code: "123456", name: "Celular" } });
  });

  test("an empty or invalid body reads as {}", async () => {
    expect(await send([]).p).toEqual({ body: {} });
    expect(await send(["not json"]).p).toEqual({ body: {} });
  });

  // Regression: the old reader destroyed the socket and never settled, so the client got no answer at all.
  test("a body over the limit settles right away with 413", async () => {
    const { p, req } = send(["x".repeat(MAX_BODY + 1)], { end: false });
    expect(await p).toEqual({ status: 413 });
    req.write("more data is discarded, not buffered");
    req.end();
  });

  test("a client that goes away mid-body settles with 400", async () => {
    const { p, req } = send(['{"code":'], { end: false });
    req.destroy();
    expect(await p).toEqual({ status: 400 });
  });
});
