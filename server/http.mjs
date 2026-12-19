// Request parsing helpers kept apart from index.mjs so they can be tested without starting the server.
// Everything here must answer bad input with a status code, never throw: the static files and pairing routes are
// reachable by any device on the network, paired or not.
import path from "node:path";

export const MAX_BODY = 4096;

/**
 * File to serve for a URL path, confined to `dist`.
 * @returns {{ file: string } | { status: 400 | 403 }}
 */
export function staticPath(dist, pathname) {
  let url;
  try { url = decodeURIComponent(pathname); } catch { return { status: 400 }; } // e.g. "/%E0"
  if (url.includes("\0")) return { status: 400 };
  const file = path.join(dist, url);
  // path.relative, not startsWith(dist): "/..%2Fdist-old/x" resolves to a sibling folder that starts with "dist".
  const rel = path.relative(dist, file);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return { status: 403 };
  return { file };
}

/**
 * Reads a small JSON body. Always settles, even when the client sends too much or goes away mid-body.
 * Invalid JSON reads as {} (the routes then reply with their own "missing field" errors).
 * @returns {Promise<{ body: object } | { status: 413 | 400 }>}
 */
export function readJson(req, max = MAX_BODY) {
  return new Promise((resolve) => {
    let raw = "";
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    req.setEncoding?.("utf8");
    const onData = (c) => {
      raw += c;
      if (raw.length > max) {
        req.off("data", onData);
        req.resume(); // discard the rest instead of buffering it
        finish({ status: 413 });
      }
    };
    req.on("data", onData);
    req.on("end", () => { try { finish({ body: JSON.parse(raw || "{}") }); } catch { finish({ body: {} }); } });
    req.on("error", () => finish({ status: 400 }));
    req.on("close", () => finish({ status: 400 })); // after "end" this is a no-op
  });
}
