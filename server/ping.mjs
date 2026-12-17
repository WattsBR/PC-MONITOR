// Internet latency as the time to open a TCP connection (works without admin rights
// and in any Windows language, unlike parsing ping.exe output).
import net from "node:net";

const SAMPLES = 60;

function connectMs(host, port, timeout) {
  return new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    const s = net.connect({ host, port });
    const done = (ms) => { s.destroy(); resolve(ms); };
    s.setTimeout(timeout, () => done(null));
    s.once("connect", () => done(Number(process.hrtime.bigint() - t0) / 1e6));
    s.once("error", () => done(null));
  });
}

export function startPing({ host = "1.1.1.1", port = 443, everyMs = 3000, timeoutMs = 2000 } = {}) {
  const results = [];
  const tick = async () => {
    results.push(await connectMs(host, port, timeoutMs));
    if (results.length > SAMPLES) results.shift();
  };
  tick();
  setInterval(tick, everyMs);

  return () => {
    const ok = results.filter((v) => v != null);
    if (!results.length) return null;
    const avg = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
    const jitter = ok.length > 1 ? ok.slice(1).reduce((a, v, i) => a + Math.abs(v - ok[i]), 0) / (ok.length - 1) : 0;
    return {
      target: `${host}:${port}`,
      ms: results[results.length - 1],
      avg,
      jitter,
      loss: ((results.length - ok.length) / results.length) * 100,
    };
  };
}
