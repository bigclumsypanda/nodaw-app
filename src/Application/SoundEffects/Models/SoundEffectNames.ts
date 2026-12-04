import { SOUND_EFFECT_NAME_WORDS } from "../Config/SoundEffectConfig";

export class SoundEffectNames
{
  private static readonly FALLBACK = "sound-effect";

  static from(description: string, taken: ReadonlySet<string>): string
  {
    const words = description.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, " ").trim().split(" ").filter((word) => word !== "");
    const base = words.slice(0, SOUND_EFFECT_NAME_WORDS).join("-") || SoundEffectNames.FALLBACK;
    let name = base;

    for (let index = 2; taken.has(name); index += 1) {
      name = `${base}-${index}`;
    }

    return name;
  }
}
