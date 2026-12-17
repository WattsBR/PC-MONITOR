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

export type Proc = { pid: number; name: string; cpu: number; mem: number };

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
};

export type HistoryPoint = { at: number; cpu: number; mhz: number; mem: number; commit: number; gpu: number; rx: number; tx: number };

export type Snapshot = {
  static: StaticInfo | null;
  latest: Tick | null;
  history: HistoryPoint[];
  lan: { name: string; address: string; url: string }[];
  lhm: { url: string; connected: boolean };
};
