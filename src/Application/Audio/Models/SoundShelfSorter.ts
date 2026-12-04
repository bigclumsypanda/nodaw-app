import { SoundPresetCatalog } from "../Config/SoundPresets";
import { SOUND_SHELVES } from "../Config/SoundShelvesConfig";
import type { SoundPreset } from "../Interfaces/SoundPreset";
import type { SoundShelfMatch } from "../Interfaces/SoundShelfMatch";
import type { SoundShelfPlace } from "../Interfaces/SoundShelfPlace";
import type { SoundShelfRule } from "../Interfaces/SoundShelfRule";

export class SoundShelfSorter
{
  static place(preset: SoundPreset): SoundShelfPlace
  {
    const words = SoundShelfSorter.words(preset);
    const claimed = SOUND_SHELVES.find((rule) => rule.claims !== undefined && SoundShelfSorter.matches(rule.claims, preset, words));
    const rule = claimed ?? SOUND_SHELVES.find((candidate) => candidate.match !== undefined && SoundShelfSorter.matches(candidate.match, preset, words)) ?? SoundShelfSorter.last();
    const child = rule.children.find((candidate) => SoundShelfSorter.matches(candidate, preset, words)) ?? rule.children[rule.children.length - 1];

    return { shelf: rule.id, child: child?.id ?? rule.id };
  }

  static path(preset: SoundPreset): string
  {
    const place = SoundShelfSorter.place(preset);

    return `${place.shelf}/${place.child}`;
  }

  private static last(): SoundShelfRule
  {
    const rule = SOUND_SHELVES[SOUND_SHELVES.length - 1];

    if (rule === undefined) {
      throw new Error("SOUND_SHELVES is empty");
    }

    return rule;
  }

  private static words(preset: SoundPreset): ReadonlySet<string>
  {
    return new Set([...preset.tags, ...preset.id.split("/"), ...preset.id.split(/[/-]/u)]);
  }

  private static matches(match: SoundShelfMatch, preset: SoundPreset, words: ReadonlySet<string>): boolean
  {
    const conditions = [
      match.words === undefined ? null : match.words.some((word) => words.has(word)),
      match.idPrefixes === undefined ? null : match.idPrefixes.some((prefix) => preset.id.startsWith(prefix)),
      match.primaryRoles === undefined ? null : match.primaryRoles.includes(preset.roles[0] ?? ""),
      match.tiers === undefined ? null : match.tiers.includes(SoundPresetCatalog.tierRank(preset)),
      match.kit === undefined ? null : match.kit === (preset.drumMap !== undefined),
      match.oneShot === undefined ? null : match.oneShot === (preset.sample !== undefined),
    ].filter((condition) => condition !== null);

    return conditions.length === 0 || conditions.some(Boolean);
  }
}
