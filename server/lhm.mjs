// LibreHardwareMonitor's data.json is a tree (computer > hardware > group > sensor); flatten it into readings.

const KIND_BY_UNIT = { RPM: "fan", "°C": "temperature", MHz: "clock", W: "power", V: "voltage", "%": "load" };

export function flattenLhm(node, trail = [], out = []) {
  for (const child of node.Children ?? []) {
    const m = typeof child.Value === "string" && child.Value.match(/^(-?[\d.,]+)\s*(.+)$/);
    if (m && !child.Children?.length) {
      const unit = m[2].trim();
      const kind = (child.Type ?? "").toLowerCase() || KIND_BY_UNIT[unit];
      if (kind) {
        out.push({
          hardware: trail[1] ?? trail[0] ?? "",
          group: trail[trail.length - 1] ?? "",
          name: child.Text,
          value: Number(m[1].replace(",", ".")),
          unit,
          kind,
        });
      }
    } else {
      flattenLhm(child, [...trail, child.Text], out);
    }
  }
  return out;
}
