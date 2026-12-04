import { SoundQualityRanks } from "@/Application/Audio/Models/SoundQualityRanks";
import { SoundRequestReader } from "@/Application/Audio/Models/SoundRequestReader";

import { PLUGIN_EFFECT_CHARACTER, PLUGIN_EFFECT_WORDS } from "../Config/PluginEffectWords";
import { KIT_WORDS } from "../Config/PluginRoleKeywords";
import { PLUGIN_SOUND_AUDIBLE_LUFS, PLUGIN_SOUND_WORDS } from "../Config/PluginSoundWords";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PluginBrightness } from "../Interfaces/PluginBrightness";
import type { InstrumentKind } from "../Types/InstrumentKind";
import type { PluginSoundQualityTier } from "../Types/PluginSoundQualityTier";
import { PluginBrightnessScale } from "./PluginBrightnessScale";
import type { PluginIndex } from "./PluginIndex";
import { PluginKindFit } from "./PluginKindFit";
import { PluginKindNouns } from "./PluginKindNouns";
import { PluginNameMatch } from "./PluginNameMatch";
import { PluginSoundTier } from "./PluginSoundTier";
import { PresetMeasureFailures } from "./PresetMeasureFailures";
import { PresetOrigin } from "./PresetOrigin";

export class PluginPresetSearch
{
  static search(index: PluginIndex, query: { readonly text: string; readonly role: string | null; readonly limit: number }): IndexedPreset[]
  {
    const request = SoundRequestReader.read(query.text, query.role);
    const named = PluginNameMatch.named(index.allPlugins(), query.text);
    const all = query.text.toLowerCase().split(/[^a-z0-9]+/u).filter((token) => token.length > 1);
    const tokens = all.filter((token) => !named.words.has(token));
    const namedKinds = new Set([...named.ids].map((id) => index.plugin(id)?.kind === "effect"));
    const chosen = (preset: IndexedPreset): boolean => named.ids.has(preset.pluginId) && (namedKinds.size < 2 || (index.plugin(preset.pluginId)?.kind === "effect") === request.effects);
    const onlyNamed = all.length > 0 && tokens.length === 0;
    const soundOnly = tokens.length > 0 && tokens.every((token) => PLUGIN_SOUND_WORDS[token] !== undefined || PLUGIN_EFFECT_WORDS[token] !== undefined);
    const noteEffects = new Set(index.allPlugins().filter((plugin) => plugin.kind === "noteEffect").map((plugin) => plugin.id));
    const requested = { kinds: PluginKindFit.requested(request), effects: request.effects };

    return index
      .allPresets()
      .filter((preset) => index.presetOffered(preset) && !noteEffects.has(preset.pluginId) && !PresetMeasureFailures.current(index, preset))
      .filter((preset) => PluginPresetSearch.playsRole(index, preset, query.role))
      .filter((preset) => chosen(preset) || PluginKindFit.allows(index.presetProfile(preset), requested.kinds))
      .map((preset) =>
        PluginPresetSearch.match(preset, {
          plugin: index.plugin(preset.pluginId)?.name ?? "",
          kindNouns: PluginPresetSearch.kindNouns(index, preset),
          brightness: PluginBrightnessScale.of(index, preset.role),
        }, tokens)
      )
      .filter((entry) => chosen(entry.preset) || (!onlyNamed && (tokens.length === 0 || entry.words > 0 || (soundOnly && entry.sound > 0))))
      .map((entry) => ({ ...entry, chosen: chosen(entry.preset), rank: SoundQualityRanks.rank(PluginPresetSearch.tier(index, entry.preset, requested), request) }))
      .sort((left, right) => PluginPresetSearch.order(left, right))
      .slice(0, query.limit)
      .map((entry) => entry.preset);
  }

  private static order(
    left: { readonly preset: IndexedPreset; readonly chosen: boolean; readonly finished: boolean; readonly words: number; readonly sound: number; readonly rank: number },
    right: { readonly preset: IndexedPreset; readonly chosen: boolean; readonly finished: boolean; readonly words: number; readonly sound: number; readonly rank: number },
  ): number
  {
    const fit = right.words + right.sound - (left.words + left.sound);

    if (left.chosen !== right.chosen) {
      return left.chosen ? -1 : 1;
    }

    if (left.chosen) {
      return fit || Number(right.finished) - Number(left.finished) || left.preset.id.localeCompare(right.preset.id);
    }

    return left.rank - right.rank || fit || left.preset.id.localeCompare(right.preset.id);
  }

  private static playsRole(index: PluginIndex, preset: IndexedPreset, role: string | null): boolean
  {
    if (role === "drums" && !PluginPresetSearch.kit(index, preset)) {
      return false;
    }

    if (role === null || preset.role === role) {
      return true;
    }

    return preset.role === null && PluginKindFit.roles(index.presetProfile(preset).kinds).includes(role);
  }

  private static kit(index: PluginIndex, preset: IndexedPreset): boolean
  {
    if (index.presetProfile(preset).kinds.some((kind) => kind.startsWith("drums-"))) {
      return true;
    }

    return `${preset.name} ${preset.category ?? ""}`.toLowerCase().split(/[^a-z0-9]+/).some((word) => KIT_WORDS.has(word));
  }

  static tier(index: PluginIndex, preset: IndexedPreset, requested: { readonly kinds: ReadonlySet<InstrumentKind>; readonly effects: boolean }): PluginSoundQualityTier
  {
    const effect = index.plugin(preset.pluginId)?.kind === "effect";

    return PluginSoundTier.of({ profile: index.presetProfile(preset), finished: PluginPresetSearch.finished(preset), prepared: false, effect }, requested);
  }

  static finished(preset: IndexedPreset): boolean
  {
    const silent = (preset.descriptors !== null && (preset.descriptors.lufs === null || preset.descriptors.lufs < PLUGIN_SOUND_AUDIBLE_LUFS)) || preset.effect?.levelDb === null;

    return PresetOrigin.of(preset) !== null && !silent;
  }

  private static kindNouns(index: PluginIndex, preset: IndexedPreset): readonly string[]
  {
    return PluginPresetSearch.finished(preset) ? PluginKindNouns.of(index.presetProfile(preset), `${preset.name} ${preset.category ?? ""} ${preset.tags.join(" ")}`) : [];
  }

  private static match(
    preset: IndexedPreset,
    context: { readonly plugin: string; readonly kindNouns: readonly string[]; readonly brightness: PluginBrightness },
    tokens: readonly string[],
  ): { readonly preset: IndexedPreset; readonly finished: boolean; readonly words: number; readonly sound: number }
  {
    const finished = PluginPresetSearch.finished(preset);

    if (tokens.length === 0) {
      return { preset, finished, words: 0, sound: 0 };
    }

    const words = (text: string | null): Set<string> => new Set((text ?? "").toLowerCase().split(/[^a-z0-9]+/u));
    const name = words(preset.name);
    const category = words([preset.category, preset.role, ...context.kindNouns].join(" "));
    const tags = new Set(preset.tags.flatMap((tag) => [...words(tag)]));
    const other = words(`${context.plugin} ${preset.description ?? ""} ${preset.creator ?? ""}`);
    let text = 0;
    let sound = 0;

    for (const token of tokens) {
      const singular = token.endsWith("s") ? token.slice(0, -1) : token;
      const has = (set: Set<string>): boolean => set.has(token) || set.has(singular) || set.has(`${singular}s`);
      const measure = PLUGIN_SOUND_WORDS[token];

      text += has(name) ? 3 : 0;
      text += has(category) ? 2 : 0;
      text += has(tags) ? 2 : 0;
      text += has(other) ? 1 : 0;

      if (measure !== undefined && finished && preset.descriptors !== null) {
        sound += measure(preset.descriptors, context.brightness) ? 2 : -1;
      }

      const does = PLUGIN_EFFECT_CHARACTER[PLUGIN_EFFECT_WORDS[token] ?? ""];

      if (does !== undefined && finished && preset.effect !== undefined) {
        sound += does(preset.effect) ? 2 : -1;
      }
    }

    return { preset, finished, words: text, sound };
  }
}
