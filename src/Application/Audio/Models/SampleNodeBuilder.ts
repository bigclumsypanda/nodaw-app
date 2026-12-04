import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

import { GENERATED_ASSET_NAME, PROJECT_SAMPLE_PATH } from "../Config/SampleSourceConfig";

export class SampleNodeBuilder
{
  static readonly ALIASES: readonly string[] = ["sound", "path", "asset", "level", "tune", "start", "keytrack"];

  static build(id: string, args: Map<string, string>): { ok: true; nodes: PatchNode[] } | { ok: false; error: string }
  {
    const sound = args.get("sound") ?? "";
    const asset = args.get("asset") ?? "";
    const named = [sound, args.get("path") ?? "", asset].filter((value) => value !== "").length;

    if (named !== 1) {
      return { ok: false, error: `patch \`${id}\`: sample needs exactly one of sound=<sfx/lib/…>, path=<pack>/<file>.wav or asset=gen-<name>.wav` };
    }

    if (asset !== "" && !GENERATED_ASSET_NAME.test(asset)) {
      return { ok: false, error: `patch \`${id}\`: asset must name a generated sample (gen-<name>.wav)` };
    }

    const path = asset === "" ? (args.get("path") ?? "") : `${PROJECT_SAMPLE_PATH}${asset}`;

    const numbers = SampleNodeBuilder.numbers(id, args);

    if (typeof numbers === "string") {
      return { ok: false, error: numbers };
    }

    const keytrack = args.get("keytrack") ?? "off";

    if (keytrack !== "on" && keytrack !== "off") {
      return { ok: false, error: `patch \`${id}\`: keytrack must be on or off` };
    }

    return { ok: true, nodes: [{ kind: "sample", id, sound, path, ...numbers, keytrack: keytrack === "on" }] };
  }

  private static numbers(id: string, args: Map<string, string>): { level: number; tuneCents: number; startS: number } | string
  {
    const values: Record<string, number> = { level: 1, tune: 0, start: 0 };

    for (const key of Object.keys(values)) {
      const text = args.get(key);

      if (text === undefined) {
        continue;
      }

      const value = StrictDecimal.parse(text);

      if (value === null) {
        return `patch \`${id}\`: ${key} must be a number`;
      }

      values[key] = value;
    }

    return { level: values["level"] ?? 1, tuneCents: values["tune"] ?? 0, startS: values["start"] ?? 0 };
  }
}
