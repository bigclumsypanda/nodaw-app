import type { PluginManagerRow } from "@/Application/Plugins/Interfaces/PluginManagerRow";
import type { InstrumentKind } from "@/Application/Plugins/Types/InstrumentKind";

export class PluginShownKind
{
  static of(row: Pick<PluginManagerRow, "kind" | "quality">): InstrumentKind | null
  {
    const kinds = row.quality.kinds;

    if (row.kind !== "instrument" || row.quality.container) {
      return null;
    }

    if (kinds.includes("synth-poly")) {
      return "synth-poly";
    }

    return kinds[0] ?? null;
  }
}
