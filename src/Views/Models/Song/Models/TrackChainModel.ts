import { AMP_KIND, CAB_KIND } from "@/Application/Audio/Config/DefaultMixChainConfig";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import { GearChainResolver } from "@/Application/Audio/Models/GearChainResolver";
import { InstrumentChainBuilder } from "@/Application/Audio/Models/InstrumentChainBuilder";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { GearAssetNames } from "@/Application/Gear/Models/GearAssetNames";
import { NO_GEAR } from "@/Domain/Music/Score/Config/ScorePatterns";
import { ScratchTrackRules } from "@/Domain/Music/Score/Models/ScratchTrackRules";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { TrackChainControl } from "../Types/TrackChainControl";
import type { TrackChainView } from "../Types/TrackChainView";

export class TrackChainModel
{
  private static readonly CHAIN_TARGETS: readonly string[] = Object.values(InstrumentChainBuilder.MACRO_TARGETS);

  static of(score: Score, track: string, content: ContentLookup | null, registered: ReadonlySet<string> = new Set()): TrackChainView | null
  {
    const definition = score.tracks.find((entry) => entry.name === track);
    const layer = score.layers.find((entry) => entry.name === track);
    const parent = layer === undefined ? undefined : score.tracks.find((entry) => entry.name === layer.parent);
    const owner = definition ?? parent;

    if (owner === undefined) {
      return null;
    }

    const deck = layer === undefined && ScratchTrackRules.tracks(score).has(owner.name);
    const preset = deck ? null : SoundPresetCatalog.resolveWithContent(layer?.sound ?? owner.sound, owner.role, content).preset;
    const soundDefault = preset?.chain ?? null;
    const effective = InstrumentChainBuilder.resolve(owner.chain, soundDefault) ?? null;
    const declared = new Set(score.macros.filter((macro) => macro.track === track).map((macro) => macro.target));
    const inserts = effective === null ? [] : InstrumentChainBuilder.inserts(effective, {}, score.header.tempo);
    const resolved = GearChainResolver.apply({ score, track: owner.name, amp: owner.amp, cab: owner.cab, chain: { inserts, makeupDb: 0 }, macros: [], registered, warnings: [] }).inserts;
    const gear = TrackChainModel.gearControls(resolved);
    const replaced = new Set([...gear.map((control) => control.target), ...(owner.amp === NO_GEAR ? ["sound.drive"] : [])]);
    const chainBindings = effective === null ? [] : Object.entries(InstrumentChainBuilder.macroBindings(effective)).filter(([, binding]) => !replaced.has(binding.target));
    const reached = new Set([...(preset === null ? [] : TrackChainModel.ownTargets(preset)), ...chainBindings.map(([, binding]) => binding.target), ...gear.map((control) => control.target)]);
    const deadTargets = TrackChainModel.CHAIN_TARGETS.filter((target) => declared.has(target) && !reached.has(target));

    const controls: TrackChainControl[] = [
      ...chainBindings.map(([name, binding]) => ({ name, target: binding.target, value01: binding.default })),
      ...gear,
    ].filter((control) => !declared.has(control.target));

    return {
      owner: owner.name,
      requested: owner.chain,
      soundDefault,
      effective,
      deadTargets,
      description: effective === null ? "" : InstrumentChainBuilder.spec(effective).description,
      stages: resolved.map((insert) => TrackChainModel.stageLabel(insert)),
      controls,
    };
  }

  private static gearControls(inserts: readonly InsertPlan[]): TrackChainControl[]
  {
    return [
      ...(inserts.some((insert) => insert.kind === AMP_KIND) ? [{ name: "drive", target: "sound.drive", value01: 0.5 }] : []),
      ...(inserts.some((insert) => insert.kind === CAB_KIND) ? [{ name: "tone", target: "sound.tone", value01: 1 }] : []),
    ];
  }

  private static ownTargets(preset: SoundPreset): string[]
  {
    const chainNames = preset.chain !== undefined && InstrumentChainBuilder.isChain(preset.chain) ? Object.keys(InstrumentChainBuilder.macroBindings(preset.chain)) : [];

    return Object.entries(preset.macros).filter(([name]) => !chainNames.includes(name)).map(([, binding]) => binding.target);
  }

  private static stageLabel(stage: { readonly kind: string; readonly params: unknown }): string
  {
    const params = (typeof stage.params === "object" && stage.params !== null ? stage.params : {}) as Readonly<Record<string, unknown>>;
    const algorithm = params["algorithm"];
    const path = params["path"];

    if ((stage.kind === AMP_KIND || stage.kind === CAB_KIND) && typeof path === "string") {
      return `${stage.kind} · ${GearAssetNames.display(path)}`;
    }

    return typeof algorithm === "string" ? algorithm : stage.kind;
  }
}
