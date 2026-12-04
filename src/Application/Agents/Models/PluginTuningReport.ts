import type { CapturedSoundResult } from "@/Application/Plugins/Interfaces/CapturedSoundResult";
import type { PluginParamTuningResult } from "@/Application/Plugins/Interfaces/PluginParamTuningResult";

export class PluginTuningReport
{
  static of(captured: CapturedSoundResult, tuning: PluginParamTuningResult): {
    readonly applied: readonly string[];
    readonly notApplied: ReadonlyArray<{ readonly param: string; readonly reason: string }>;
  }
  {
    const unread = new Set(captured.unread);
    const byId = new Map(captured.infos.map((info) => [info.id, info]));

    const applied = tuning.named.filter((entry) => !unread.has(entry.id)).map((entry) =>
      `${byId.get(entry.id)?.name ?? entry.request}: ${byId.get(entry.id)?.valueText ?? String(captured.values.get(entry.id) ?? "")}`
    );

    const notRead = tuning.named.filter((entry) => unread.has(entry.id)).map((entry) => ({
      param: entry.request,
      reason: `The plugin did not read \`${tuning.texts[String(entry.id)] ?? ""}\` as a value of ${byId.get(entry.id)?.name ?? entry.request}.`,
    }));

    return { applied, notApplied: [...tuning.notApplied, ...notRead] };
  }
}
