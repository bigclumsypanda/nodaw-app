import { UNNAMED_PLUGIN_MACRO } from "@/Application/Plugins/Config/PluginMacroSynonyms";

import type { PluginSoundBatch } from "../Interfaces/PluginSoundBatch";

export class PluginSoundGuidance
{
  private static readonly BASE = "Plugin sounds got the macros listed (only audible ones); describe them to the user. Their names are the plugin's own and may be cut short. "
    + "A limited sound keeps no plugin state: only its parameters are saved.";

  static of(assigned: PluginSoundBatch["assigned"]): string
  {
    const numbered = assigned
      .map((entry) => ({ track: entry.track, names: entry.macros.filter((name) => UNNAMED_PLUGIN_MACRO.test(name)) }))
      .filter((entry) => entry.names.length > 0);

    if (numbered.length === 0) {
      return PluginSoundGuidance.BASE;
    }

    const list = numbered.map((entry) => `${entry.track}: ${entry.names.join(", ")}`).join("; ");

    return `${PluginSoundGuidance.BASE} The preset leaves some macros numbered, not named (${list}): `
      + "listen, tell the user what each does, and where it matters declare it again under a telling name with add_controls (same target) and remove the numbered one.";
  }
}
