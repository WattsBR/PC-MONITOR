import { expect, test } from "vitest";
import { lhmReadings } from "@/lib/sensors";
import type { Sensor } from "@/types";

const t = (hardware: string, name: string, value: number): Sensor => ({ hardware, group: "Temperatures", name, value, unit: "°C", kind: "temperature" });

test("keeps real temperatures and drops what LibreHardwareMonitor publishes as °C but is not a reading", () => {
  const out = lhmReadings([
    t("AMD Ryzen 5 3600", "Core (Tctl/Tdie)", 61),
    t("DDR5 #1", "Critical Temperature Limit", 85),
    t("DDR5 #1", "Warning Temperature", 80),
    t("DDR5 #1", "Temperature", 41),
    t("DDR5 #1", "Resolution", 0.25),
    t("GPU", "Hot Spot Distance", 12),
    t("GPU", "GPU Core", 0), // sensor that is not reporting
    { ...t("CPU", "Package", 60), kind: "power", unit: "W" },
  ]);
  expect(out.map((x) => `${x.hardware}/${x.name}`)).toEqual(["AMD Ryzen 5 3600/Core (Tctl/Tdie)", "DDR5 #1/Temperature"]);
});

test("a drive with a Composite value hides its raw sub-sensors; other drives keep theirs", () => {
  const out = lhmReadings([
    t("Samsung SSD 980", "Composite Temperature", 44),
    t("Samsung SSD 980", "Temperature #1", 44),
    t("Samsung SSD 980", "Temperature 2", 51),
    t("WDC WD40EZRZ", "Temperature", 36),
  ]);
  expect(out.map((x) => `${x.hardware}/${x.name}`)).toEqual(["Samsung SSD 980/Composite Temperature", "WDC WD40EZRZ/Temperature"]);
});
