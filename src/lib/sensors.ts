import type { Sensor } from "@/types";

/** LHM also publishes configured thresholds (DIMM/SSD alarm limits, sensor resolution) as °C values: not readings. */
const NOT_A_READING = /limit|resolution|warning|critical|threshold|tj ?max|distance/i;

export function lhmReadings(sensors: Sensor[]) {
  const temps = sensors.filter((x) => x.kind === "temperature" && x.value > 0 && !NOT_A_READING.test(x.name));
  // Drives with a "Composite" value also list its raw sub-sensors (Temperature #1, #2): keep only the composite.
  const composite = new Set(temps.filter((x) => /composite/i.test(x.name)).map((x) => x.hardware));
  return temps.filter((x) => !(composite.has(x.hardware) && /^temperature #?\d+$/i.test(x.name)));
}
