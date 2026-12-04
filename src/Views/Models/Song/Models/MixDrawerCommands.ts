import { MASTER_ROOM_RANGE } from "@/Application/Audio/Config/DefaultMixChainConfig";
import type { AutoMixDecisionKind } from "@/Application/Audio/Interfaces/AutoMixDecisionKind";
import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";
import type { TonalProfile } from "@/Application/Audio/Types/TonalProfile";
import type { ReferenceAnalysis } from "@/Application/Ports/Interfaces/AnalysisPort";
import { REFERENCE_SAMPLE_PREFIX } from "@/Application/Projects/Config/ProjectAssetConfig";
import { REFERENCE_BAND_RANGE_DB, REFERENCE_CREST_RANGE_DB, REFERENCE_LRA_RANGE_LU, REFERENCE_LUFS_RANGE } from "@/Domain/Music/Score/Config/ScoreLimits";
import { MacroValueMath } from "@/Domain/Music/Score/Models/MacroValueMath";
import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { MIX_DRAWER_AUTOMIX_OFF, MIX_DRAWER_MASTER_RANGE, MIX_DRAWER_MIX_RANGES } from "../Config/MixDrawerConfig";
import type { MixCharacterParam } from "../Types/MixCharacterParam";

export class MixDrawerCommands
{
  static setLevel(track: string, levelDb: number): readonly ScoreCommand[]
  {
    return [{ kind: "setMix", track, params: { level: MixDrawerCommands.round(levelDb, "level", 1) } }];
  }

  static setPan(track: string, pan: number): readonly ScoreCommand[]
  {
    return [{ kind: "setMix", track, params: { pan: MixDrawerCommands.round(pan, "pan", 2) } }];
  }

  static setMixParam(track: string, param: "brightness" | "space" | MixCharacterParam, value: number): readonly ScoreCommand[]
  {
    return [{ kind: "setMix", track, params: { [param]: MixDrawerCommands.round(value, param, 2) } }];
  }

  static setStutter(track: string, param: "stutter.rate" | "stutter.mode", value: string): readonly ScoreCommand[]
  {
    return [{ kind: "setMix", track, params: { [param]: value } }];
  }

  static setMacroValue(macro: MacroDef, value01: number): readonly ScoreCommand[]
  {
    return [{
      kind: "setMacro",
      track: macro.track,
      name: macro.name,
      target: macro.target,
      range: macro.range,
      curve: macro.curve,
      defaultValue: MacroValueMath.denormalize(macro, value01),
    }];
  }

  static setMasterTarget(target: string): readonly ScoreCommand[]
  {
    return [{ kind: "setMaster", params: { target } }];
  }

  static setMasterLoudness(loudnessDb: number): readonly ScoreCommand[]
  {
    return [{ kind: "setMaster", params: { loudness: String(MixDrawerCommands.round(loudnessDb, "loudness", 1)) } }];
  }

  static setMasterReverb(space: ReverbSpace): readonly ScoreCommand[]
  {
    return [{ kind: "setMaster", params: { reverb: space } }];
  }

  // Decay scale: 0 halves the space's decay, 1 doubles it.
  static setMasterRoom(room: number): readonly ScoreCommand[]
  {
    return [{ kind: "setMaster", params: { room: String(MixDrawerCommands.round(room, "master.room", 2)) } }];
  }

  static setMasterRoomBusSpace(space: ReverbSpace): readonly ScoreCommand[]
  {
    return [{ kind: "setMaster", params: { "room.reverb": space } }];
  }

  static setMasterRoomBusRoom(room: number): readonly ScoreCommand[]
  {
    return [{ kind: "setMaster", params: { "room.room": String(MixDrawerCommands.round(room, "master.room", 2)) } }];
  }

  static setMasterAutomix(choice: string): readonly ScoreCommand[]
  {
    if (choice === MIX_DRAWER_AUTOMIX_OFF) {
      return [{ kind: "setMaster", params: { automix: "off" } }];
    }

    return [{ kind: "setMaster", params: { automix: "on", profile: choice } }];
  }

  static setMasterParam(key: "tone" | "glue" | "width" | "mono" | "clip" | "reference" | "loudness", value: string): readonly ScoreCommand[]
  {
    return [{ kind: "setMaster", params: { [key]: value } }];
  }

  static setReference(input: { readonly name: string; readonly asset: string | null; readonly profile: TonalProfile }): readonly ScoreCommand[]
  {
    const { profile } = input;
    const tenth = (value: number): number => Math.round(value * 10) / 10;
    const within = (value: number, [low, high]: readonly [number, number]): number => Math.max(low, Math.min(high, value));

    return [{
      kind: "setReference",
      reference: {
        name: MixDrawerCommands.referenceId(input.name),
        asset: input.asset,
        lufs: tenth(within(profile.integratedLufs, REFERENCE_LUFS_RANGE)),
        lra: tenth(within(profile.loudnessRangeLu ?? 0, REFERENCE_LRA_RANGE_LU)),
        crestDb: tenth(within(profile.crestDb, REFERENCE_CREST_RANGE_DB)),
        width: Math.round(within(profile.width, [0, 1]) * 100) / 100,
        bandsDb: profile.bandsDb.map((band) => tenth(within(band, REFERENCE_BAND_RANGE_DB))),
      },
    }];
  }

  static referenceAsset(analysis: ReferenceAnalysis): string
  {
    return `${REFERENCE_SAMPLE_PREFIX}${analysis.sha256.slice(0, 8)}.${analysis.extension}`;
  }

  static setTrackAutoDecision(track: string, kind: AutoMixDecisionKind, on: boolean): readonly ScoreCommand[]
  {
    return [{ kind: "setMix", track, params: { [`auto${kind}`]: on ? "on" : "off" } }];
  }

  static setTrackAuto(track: string, on: boolean): readonly ScoreCommand[]
  {
    return [{ kind: "setMix", track, params: { auto: on ? "on" : "off" } }];
  }

  private static referenceId(name: string): string
  {
    const id = name.toLowerCase().replace(/[^a-z0-9_-]+/gu, "-").replace(/^[-_]+|-+$/gu, "").slice(0, 32);

    return id === "" ? "reference" : id;
  }

  private static round(value: number, param: string, decimals: number): number
  {
    const range = MixDrawerCommands.rangeOf(param);
    const clamped = Math.min(Math.max(value, range[0]), range[1]);
    const factor = 10 ** decimals;

    return Math.round(clamped * factor) / factor;
  }

  private static rangeOf(param: string): readonly [number, number]
  {
    if (param === "loudness") {
      return MIX_DRAWER_MASTER_RANGE;
    }

    if (param === "master.room") {
      return MASTER_ROOM_RANGE;
    }

    return MIX_DRAWER_MIX_RANGES[param] ?? [0, 1];
  }
}
