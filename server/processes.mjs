// Ending processes from the dashboard, with the same two options as Task Manager:
// "close" asks the app to close (it may show a save prompt); "force" ends it and its children at once.
import { execFile } from "node:child_process";

/** Windows essentials and security software: ending them crashes or destabilizes the session. */
const PROTECTED = new Set([
  "system", "registry", "idle", "secure system", "memory compression", "smss", "csrss", "wininit", "winlogon",
  "services", "lsass", "lsaiso", "svchost", "fontdrvhost", "dwm", "sihost", "ctfmon", "msmpeng", "nissrv",
  "securityhealthservice", "audiodg", "spoolsv", "wudfhost", "conhost",
]);

const MAX_AGE_MS = 5000;

function taskkill(pid, force) {
  const args = ["/PID", String(pid)];
  if (force) args.push("/T", "/F");
  return new Promise((resolve) => {
    // Exit code only: taskkill's text is in the Windows display language.
    execFile("taskkill.exe", args, { windowsHide: true, timeout: 10_000 }, (err) => {
      if (!err) return resolve({ pid, ok: true });
      const code = typeof err.code === "number" ? err.code : -1;
      resolve({
        pid,
        ok: false,
        error: code === 128 ? "O processo já tinha terminado."
          : !force ? "O programa não aceitou fechar (pode não ter janela). Use Forçar."
          : "Sem permissão: processo do sistema ou aberto como administrador.",
      });
    });
  });
}

/**
 * @param getList  () => { at, list: {pid,name,cpu,mem}[] }  latest full process list from the agent
 * @param ownPids  PIDs of PC Monitor itself (server, sensor agent, tray), never ended
 * @param end      (pid, force) => Promise<{pid, ok, error?}>; replaced in tests so nothing is really ended
 */
export function createProcessControl(getList, ownPids, end = taskkill) {
  function protectedReason(p, own = ownPids()) {
    if (own.includes(p.pid)) return "Este é o próprio PC Monitor.";
    if (PROTECTED.has(p.name.toLowerCase())) return `${p.name} é essencial para o Windows e não pode ser encerrado por aqui.`;
    if (p.pid <= 4) return "Processo do sistema.";
    return null;
  }

  function list() {
    const { at, list } = getList();
    const own = ownPids();
    return { at, processes: list.map((p) => ({ ...p, protected: !!protectedReason(p, own) })) };
  }

  /** body: { pid, name, force, all } — `all` ends every process with that name. */
  async function kill({ pid, name, force, all }) {
    const { at, list } = getList();
    if (!list.length || Date.now() - at > MAX_AGE_MS) return { status: 503, error: "Lista de processos desatualizada; tente de novo." };
    name = String(name ?? "");
    // The PID must still belong to the program the user picked (PIDs are reused).
    const picked = list.find((p) => p.pid === Number(pid) && p.name === name);
    if (!picked) return { status: 409, error: "Esse processo não existe mais ou mudou." };
    const why = protectedReason(picked);
    if (why) return { status: 403, error: why };
    const own = ownPids();
    const targets = all ? list.filter((p) => p.name === name && !protectedReason(p, own)) : [picked];
    const results = [];
    for (const p of targets) results.push(await end(p.pid, !!force));
    return { status: 200, name, force: !!force, results, ended: results.filter((r) => r.ok).length };
  }

  return { list, kill };
}
