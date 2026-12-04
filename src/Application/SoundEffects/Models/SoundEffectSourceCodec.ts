import type { SoundEffectClip } from "../Interfaces/SoundEffectClip";
import type { SoundEffectSource } from "../Types/SoundEffectSource";

export class SoundEffectSourceCodec
{
  static decode(value: unknown): SoundEffectSource | null
  {
    if (typeof value !== "object" || value === null) {
      return null;
    }

    const entry = value as Record<string, unknown>;

    if (entry["kind"] === "recipe") {
      return SoundEffectSourceCodec.recipe(entry);
    }

    if (entry["kind"] !== "generated" || !Array.isArray(entry["clips"])) {
      return null;
    }

    const clips = entry["clips"].map((clip: unknown) => SoundEffectSourceCodec.clip(clip)).filter((clip) => clip !== null);

    return clips.length > 0 && clips.length === entry["clips"].length ? { kind: "generated", clips } : null;
  }

  private static recipe(entry: Readonly<Record<string, unknown>>): SoundEffectSource | null
  {
    const { recipe, seed, count } = entry;

    if (typeof recipe !== "string" || recipe.trim() === "" || typeof seed !== "number" || typeof count !== "number") {
      return null;
    }

    return Number.isInteger(seed) && Number.isInteger(count) && count >= 1 ? { kind: "recipe", recipe, seed, count } : null;
  }

  private static clip(value: unknown): SoundEffectClip | null
  {
    if (typeof value !== "object" || value === null) {
      return null;
    }

    const { name, text, sample } = value as Record<string, unknown>;

    return typeof name === "string" && typeof text === "string" && typeof sample === "string" ? { name, text, sample } : null;
  }
}
