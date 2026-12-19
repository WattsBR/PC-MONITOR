import { expect, test } from "vitest";
import { bits, bytes, clamp, duration, num, rate, versionLabel } from "@/lib/utils";

const GB = 1024 ** 3;

test("numbers in pt-BR", () => {
  expect(num(1234.5, 1)).toBe("1.234,5");
  expect(num(null)).toBe("—");
  expect(num(Number.NaN)).toBe("—");
});

test("bytes: binary units, decimals only from MB up", () => {
  expect(bytes(512)).toBe("512 B");
  expect(bytes(1536)).toBe("2 KB");
  expect(bytes(16 * GB)).toBe("16,0 GB");
  expect(bytes(16 * GB, 0)).toBe("16 GB");
  expect(bytes(4 * 1024 * GB)).toBe("4,0 TB");
  expect(bytes(undefined)).toBe("—");
  expect(rate(1024 * 1024)).toBe("1,0 MB/s");
});

test("bits per second from bytes per second", () => {
  expect(bits(125)).toBe("1 kb/s");
  expect(bits(1_250_000)).toBe("10,0 Mb/s");
  expect(bits(125_000_000)).toBe("1,00 Gb/s");
  expect(bits(null)).toBe("—");
});

test("durations", () => {
  expect(duration(59)).toBe("0m");
  expect(duration(3 * 3600 + 7 * 60)).toBe("3h 07m");
  expect(duration(3 * 86400 + 10 * 3600 + 22 * 60)).toBe("3d 10h 22m");
  expect(duration(Infinity)).toBe("—");
});

test("clamp", () => {
  expect([clamp(-5), clamp(50), clamp(150), clamp(5, 10, 20)]).toEqual([0, 50, 100, 10]);
});

test("version label: version plus build date as dd/mm/yyyy", () => {
  expect(versionLabel("1.5.0", "2026-12-19")).toBe("PC Monitor 1.5.0 · 19/12/2026");
  expect(versionLabel("1.5.0", "")).toBe("PC Monitor 1.5.0");
  expect(versionLabel(undefined, "2026-01-02")).toBe("PC Monitor ? · 02/01/2026");
});
