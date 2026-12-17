export type StaticInfo = {
  cpu: { name: string; cores: number; threads: number; maxMhz: number; l2: number; l3: number; socket: string };
  os: { caption: string; version: string; build: string; arch: string; boot: string };
  system: { manufacturer: string; model: string; family: string; product: string; bios: string };
  memory: { total: number; installed?: number; modules: { capacity: number; speed: number; configured: number; type?: string; manufacturer: string; slot: string }[] };
  gpus: { name: string; driver: string; width: number; height: number; refresh: number }[];
  disks: { model: string; size: number; media?: string; bus?: string; health?: string }[];
  battery: null | {
    name: string; deviceId: string; manufacturer?: string; chemistry?: string;
    designCapacity?: number; fullChargeCapacity?: number; cycleCount?: number;
  };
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
  disk: { name: string; read: number; write: number; busy: number }[];
  volumes: { id: string; label: string; fs: string; size: number; free: number }[];
  gpu: { engines: Record<string, number>; dedicated: number; shared: number; load: number } | null;
  processes: Proc[];
  topMem: Proc[];
  processCount: number;
  powerPlan: string | null;
  sensors: Sensor[] | null;
  ping: Ping | null;
  quotas: { claude: Quota; codex: Quota } | null;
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

export type Device = { id: string; name: string; created: number; lastSeen: number; ip: string; online: boolean };

export type HistoryPoint = { at: number; cpu: number; mhz: number; mem: number; commit: number; gpu: number; rx: number; tx: number; ping: number | null };

export type Snapshot = {
  static: StaticInfo | null;
  latest: Tick | null;
  history: HistoryPoint[];
  lan: { name: string; address: string; url: string }[];
  lhm: { url: string; connected: boolean };
};
