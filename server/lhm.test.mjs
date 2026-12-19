import { expect, test } from "vitest";
import { flattenLhm } from "./lhm.mjs";

const leaf = (Text, Value, Type) => ({ Text, Value, ...(Type ? { Type } : {}), Children: [] });
const node = (Text, ...Children) => ({ Text, Value: "", Children });

/** Same shape as LibreHardwareMonitor's http://127.0.0.1:8085/data.json (pt-BR decimals included). */
const tree = node("Sensor",
  node("FLEURY_AMD",
    node("AMD Ryzen 5 3600",
      node("Temperatures", leaf("Core (Tctl/Tdie)", "61,3 °C", "Temperature")),
      node("Load", leaf("CPU Total", "12.5 %", "Load")),
      node("Powers", leaf("Package", "45,1 W")),
    ),
    node("NVIDIA GeForce GTX 1650",
      node("Fans", leaf("GPU Fan", "1450 RPM")),
      node("Data", leaf("GPU Memory Used", "1024 MB")), // unit with no known kind and no Type: skipped
    ),
  ),
);

test("flattens hardware > group > sensor and parses both decimal separators", () => {
  const readings = flattenLhm(tree);
  expect(readings).toEqual([
    { hardware: "AMD Ryzen 5 3600", group: "Temperatures", name: "Core (Tctl/Tdie)", value: 61.3, unit: "°C", kind: "temperature" },
    { hardware: "AMD Ryzen 5 3600", group: "Load", name: "CPU Total", value: 12.5, unit: "%", kind: "load" },
    { hardware: "AMD Ryzen 5 3600", group: "Powers", name: "Package", value: 45.1, unit: "W", kind: "power" },
    { hardware: "NVIDIA GeForce GTX 1650", group: "Fans", name: "GPU Fan", value: 1450, unit: "RPM", kind: "fan" },
  ]);
});

test("an empty or odd tree gives no readings instead of throwing", () => {
  expect(flattenLhm({})).toEqual([]);
  expect(flattenLhm(node("Sensor", leaf("weird", "n/a")))).toEqual([]);
});
