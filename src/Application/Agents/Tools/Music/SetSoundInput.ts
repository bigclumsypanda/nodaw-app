import { PluginParamTuning } from "@/Application/Plugins/Models/PluginParamTuning";
import { PluginExpressionControlRules } from "@/Domain/Project/Models/PluginExpressionControlRules";

import { MusicToolInput } from "./MusicToolInput";

export class SetSoundInput
{
  static problem(entry: unknown, item: string): string | null
  {
    const recordProblem = MusicToolInput.record(entry, item);

    if (recordProblem !== null) {
      return recordProblem;
    }

    const sound = entry as Record<string, unknown>;

    const problem = MusicToolInput.string(sound, "track", `${item}.track`, { required: true, max: 64 })
      ?? MusicToolInput.string(sound, "preset", `${item}.preset`, { max: 128 })
      ?? MusicToolInput.string(sound, "role", `${item}.role`, { max: 16 })
      ?? MusicToolInput.string(sound, "amp", `${item}.amp`, { max: 128 })
      ?? MusicToolInput.string(sound, "cab", `${item}.cab`, { max: 128 });

    if (problem !== null) {
      return problem;
    }

    if (
      sound["preset"] === undefined && sound["patch"] === undefined && sound["amp"] === undefined && sound["cab"] === undefined && sound["params"] === undefined && sound["expression"] === undefined
    ) {
      return `${item} needs a preset, a patch, an amp, a cab, params or expression`;
    }

    return SetSoundInput.params(sound["params"], `${item}.params`)
      ?? SetSoundInput.expression(sound["expression"], `${item}.expression`)
      ?? SetSoundInput.patch(sound["patch"], `${item}.patch`)
      ?? MusicToolInput.macros(sound, `${item}.macros`);
  }

  private static patch(value: unknown, label: string): string | null
  {
    if (value === undefined) {
      return null;
    }

    const record = MusicToolInput.record(value, label);

    if (record !== null) {
      return record;
    }

    const patch = value as Record<string, unknown>;

    return MusicToolInput.string(patch, "name", `${label}.name`, { required: true, max: 64 })
      ?? MusicToolInput.string(patch, "recipe", `${label}.recipe`, { required: true, max: 2_048 })
      ?? MusicToolInput.boolean(patch, "replace", `${label}.replace`);
  }

  private static expression(value: unknown, label: string): string | null
  {
    if (value === undefined) {
      return null;
    }

    const record = MusicToolInput.record(value, label);

    if (record !== null) {
      return record;
    }

    const control = value as Record<string, unknown>;
    const problem = PluginExpressionControlRules.problem({ cc: control["cc"], fine: control["fine"] ?? false });

    return problem === null ? null : `${label}: ${problem}`;
  }

  private static params(value: unknown, label: string): string | null
  {
    if (value === undefined) {
      return null;
    }

    const record = MusicToolInput.record(value, label);

    if (record !== null) {
      return record;
    }

    const entries = Object.entries(value as Record<string, unknown>);

    if (entries.length > PluginParamTuning.MAX) {
      return `${label} sets at most ${PluginParamTuning.MAX} parameters`;
    }

    const wrong = entries.find(([, item]) => !(typeof item === "number" && Number.isFinite(item)) && typeof item !== "string");

    return wrong === undefined ? null : `${label}.${wrong[0]} must be a number or the plugin's own words`;
  }
}
