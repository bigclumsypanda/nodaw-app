import { FX_CHAIN_PRESETS } from "@/Application/Audio/Config/FxChainPresetsConfig";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { EFFECT_SUGGESTIONS } from "../Config/EffectSuggestionsConfig";

export class EffectChainSuggestions
{
  static details(score: Score, entries: readonly Record<string, unknown>[]): Record<string, unknown>
  {
    const chained = new Set(score.effects.map((chain) => chain.target));
    const existing = new Set([...score.tracks.map((track) => track.name), ...score.layers.map((layer) => layer.name)]);
    const tracks: { readonly track: string; readonly presets: string[] }[] = [];
    const parts = new Set<string>();

    for (const entry of entries) {
      const id = typeof entry["id"] === "string" ? entry["id"] : "";

      if (id === "" || existing.has(id) || chained.has(id) || entry["layer"] !== undefined) {
        continue;
      }

      const part = EffectChainSuggestions.part(entry);
      const presets = EffectChainSuggestions.presets(part);

      parts.add(part);

      if (presets.length > 0) {
        tracks.push({ track: id, presets });
      }
    }

    if (parts.has("drums") && !chained.has("bus:drums")) {
      tracks.push({ track: "bus:drums", presets: EffectChainSuggestions.presets("bus:drums") });
    }

    return tracks.length === 0 ? {} : { effects: { note: EFFECT_SUGGESTIONS.note, tracks } };
  }

  private static part(entry: Record<string, unknown>): string
  {
    const role = typeof entry["role"] === "string" ? entry["role"] : "";

    if (typeof entry["take"] === "string") {
      return entry["stem"] === undefined || entry["stem"] === "vocals" || role === "lead" ? "vocal" : "";
    }

    const sound = typeof entry["sound"] === "string" ? entry["sound"] : "";

    return role !== "bass" && sound.includes("guitar") ? "guitar" : role;
  }

  private static presets(part: string): string[]
  {
    return Object.entries(FX_CHAIN_PRESETS)
      .filter(([, preset]) => preset.roles.includes(part))
      .map(([id]) => id)
      .slice(0, EFFECT_SUGGESTIONS.perTrack);
  }
}
