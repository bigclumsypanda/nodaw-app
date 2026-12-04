import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import type { FxSlotDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class PluginSlotAvailability
{
  static missing(score: Pick<Score, "plugins">, slot: FxSlotDef, installed: ReadonlyMap<string, InstalledPlugin>): { readonly pluginId: string } | null
  {
    if (slot.kind !== "plugin" || slot.arg === null) {
      return null;
    }

    const alias = slot.arg.split("/")[0] ?? "";
    const pluginId = score.plugins.find((plugin) => plugin.slug === alias)?.id ?? alias;

    return installed.has(pluginId) ? null : { pluginId };
  }
}
