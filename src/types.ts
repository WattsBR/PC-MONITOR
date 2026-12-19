export type StaticInfo = {
  cpu: { name: string; cores: number; threads: number; maxMhz: number; l2: number; l3: number; socket: string };
  os: { caption: string; version: string; build: string; arch: string; boot: string };
  system: { manufacturer: string; model: string; family: string; product: string; bios: string; board?: string };
  memory: {
    total: number; installed?: number;
    /** Slots on the board and the most it accepts, as SMBIOS reports them. */
    slots?: number | null; maxCapacity?: number | null;
    modules: MemModule[];
  };
  /** luid/vram/vendor come from DXGI (agent 1.4+); older agents send only the WMI fields. */
  gpus: { name: string; driver: string; width: number; height: number; refresh: number; luid?: string; vram?: number; vendor?: string }[];
  disks: { model: string; size: number; media?: string; bus?: string; health?: string }[];
  battery: null | {
    name: string; deviceId: string; manufacturer?: string; chemistry?: string;
    designCapacity?: number; fullChargeCapacity?: number; cycleCount?: number;
  };
};

export type MemModule = {
  capacity: number; speed: number; configured: number; type?: string; manufacturer: string | null; slot: string;
  bank?: string; partNumber?: string | null; formFactor?: string | null;
};

export type NetAdapter = {
  name: string; description: string; type: "wifi" | "ethernet" | "bluetooth" | "mobile" | "virtual" | "other";
  up: boolean; speed: number; mac: string | null; pdh: string;
  ipv4: string[]; prefix: number | null; gateway: string[]; dns: string[]; dhcp: boolean | null;
  wifi: null | { ssid: string; signal?: number; radio?: string; band?: string; channel?: string; rssi?: number };
};

export type Proc = { pid: number; name: string; cpu: number; mem: number; protected?: boolean };

export type KillResult = { name: string; force: boolean; ended: number; results: { pid: number; ok: boolean; error?: string }[] };

export type Sensor = { hardware: string; group: string; name: string; value: number; unit: string; kind: string };

export type Tick = {
  at: number;
  uptime: number;
  hostname: string;
  clients: number;
  sampleMs: number;
  cpu: { load: number; util: number; mhz: number; cores: { id: number; load: number; util: number; mhz: number }[] };
  thermal: { name: string; celsius: number }[];
  memory: {
    total: number; available: number; cache: number; committed: number; commitLimit: number;
    standby: number; modified: number; free: number; compressed: number;
    poolPaged: number; poolNonpaged: number; pagesPerSec: number; faultsPerSec: number;
    pagefileUse: number; pagefiles: { name: string; size: number; used: number; peak: number }[];
  };
  battery: null | {
    percent: number; status: number; runtimeMin: number | null; voltageMv: number;
    chargeRateMw: number; dischargeRateMw: number; remainingMwh: number; online: boolean; charging: boolean;
  };
  net: { name: string; rx: number; tx: number; bandwidth: number }[];
  /** Refreshed every ~10 s; missing on agents older than 1.4. */
  adapters?: NetAdapter[];
  disk: { name: string; read: number; write: number; busy: number }[];
  volumes: { id: string; label: string; fs: string; size: number; free: number }[];
  gpu: { engines: Record<string, number>; dedicated: number; shared: number; load: number } | null;
  /** Per GPU, keyed by the PDH LUID. */
  gpuList?: { luid: string; engines: Record<string, number>; load: number; dedicated: number; shared: number }[];
  processes: Proc[];
  topMem: Proc[];
  processCount: number;
  powerPlan: string | null;
  sensors: Sensor[] | null;
  ping: Ping | null;
  quotas: { claude: Quota; codex: Quota } | null;
  /** Active alerts, most severe first (server/alerts.mjs); missing on servers older than this feature. */
  alerts?: Alert[];
};

export type Alert = {
  id: string;
  kind: "temp" | "memory" | "disk" | "quota";
  level: "critical" | "warning";
  title: string;
  detail: string;
  /** When it started (ms). With the id, identifies one occurrence: a new one gets a new `since`. */
  since: number;
};

export type Ping = { target: string; ms: number | null; avg: number | null; jitter: number; loss: number };

export type QuotaWindow = { id: string; label: string; used: number; resetsAt: number | null; windowMin: number | null };

export type Quota = {
  status: "loading" | "ok" | "no-login" | "expired" | "error";
  plan?: string | null;
  windows?: QuotaWindow[];
  spend?: { used: number; usedCredits: number | null; limit: number | null } | null;
  credits?: string | null;
  limitReached?: boolean;
  updatedAt?: number;
  fromLog?: boolean;
  error?: string;
};

export type Me = { local: boolean; paired: boolean; device: string | null; version: string; pairing: boolean };

/** GET /api/update: versão instalada, a mais recente no GitHub e o andamento do download/instalação. */
export type UpdateState = {
  current: string;
  latest: string | null;
  available: boolean;
  notes: string;
  page: string;
  publishedAt: string | null;
  checkedAt: number | null;
  checking: boolean;
  error: string | null;
  autoCheck: boolean;
  download: { status: "idle" | "downloading" | "ready" | "error"; version: string | null; received: number; total: number; error: string | null; readyAt?: number | null };
  install: { version: string; requestedAt: number; launchedAt: number | null } | null;
};

export type Device = { id: string; name: string; created: number; lastSeen: number; ip: string; online: boolean; push: boolean };

export type HistoryPoint = { at: number; cpu: number; mhz: number; mem: number; commit: number; gpu: number; gpuBy?: Record<string, number>; rx: number; tx: number; ping: number | null };

export type Snapshot = {
  static: StaticInfo | null;
  latest: Tick | null;
  history: HistoryPoint[];
  lan: LanAddress[];
  lhm: { url: string; connected: boolean };
};

/** Addresses other devices can open, local network first; `kind` is missing on servers before Tailscale support. */
export type LanAddress = { name: string; address: string; url: string; kind?: "lan" | "tailscale" | "tailscale-https" };

/** GET /api/tailscale: o endereço seguro (Tailscale Serve com HTTPS) e o que falta para ligá-lo. */
export type TailscaleInfo = {
  installed: boolean;
  running: boolean;
  dnsName: string | null;
  httpsEnabled: boolean;
  serve: "off" | "on" | "legacy" | "other";
  url: string | null;
  adminUrl: string;
  servePortReady: boolean;
};
