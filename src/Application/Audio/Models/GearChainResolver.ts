import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import { NO_GEAR } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";

import { AIRWINDOWS_KIND, AMP_KIND, CAB_KIND } from "../Config/DefaultMixChainConfig";
import { AMP_DRIVE_RANGE_DB, AMP_ENGINE_PATH, CAB_ENGINE_PATH, CAB_LOW_CUT_HZ, CAB_TONE_RANGE_HZ, CHAIN_AMP_ALGORITHMS, CHAIN_CAB_ALGORITHMS, TIME_EFFECT_KINDS } from "../Config/GearConfig";
import type { GearChainRequest } from "../Interfaces/GearChainRequest";
import { SoundMacroMapper } from "./SoundMacroMapper";

export class GearChainResolver
{
  static apply(request: GearChainRequest): { inserts: InsertPlan[]; makeupDb: number }
  {
    let inserts = [...request.chain.inserts];
    let makeupDb = request.chain.makeupDb;

    for (const kind of ["amp", "cab"] as const) {
      const alias = request[kind];

      if (alias === null) {
        continue;
      }

      const index = inserts.findIndex((insert) => GearChainResolver.slot(insert) === kind);

      if (alias === NO_GEAR) {
        inserts = inserts.filter((_, position) => position !== index);
        makeupDb = index === -1 ? makeupDb : 0;
        continue;
      }

      const insert = GearChainResolver.insert(kind, alias, request);

      if (insert === null) {
        continue;
      }

      if (index === -1) {
        inserts.splice(GearChainResolver.position(inserts, kind), 0, insert);
      } else {
        inserts[index] = insert;
      }

      makeupDb = 0;
    }

    return { inserts, makeupDb };
  }

  private static position(inserts: readonly InsertPlan[], kind: "amp" | "cab"): number
  {
    const stage = (wanted: "amp" | "cab"): number => inserts.findIndex((insert) => GearChainResolver.slot(insert) === wanted || insert.kind === (wanted === "amp" ? AMP_KIND : CAB_KIND));
    const cab = stage("cab");
    const amp = stage("amp");

    if (kind === "amp" && cab !== -1) {
      return cab;
    }

    if (kind === "cab" && amp !== -1) {
      return amp + 1;
    }

    const time = inserts.findIndex((insert) => TIME_EFFECT_KINDS.has(insert.kind));

    return time === -1 ? inserts.length : time;
  }

  private static slot(insert: InsertPlan): "amp" | "cab" | null
  {
    if (insert.kind !== AIRWINDOWS_KIND || typeof insert.params !== "object" || insert.params === null) {
      return null;
    }

    const algorithm = (insert.params as { readonly algorithm?: unknown }).algorithm;

    if (typeof algorithm !== "string") {
      return null;
    }

    if (CHAIN_AMP_ALGORITHMS.has(algorithm)) {
      return "amp";
    }

    return CHAIN_CAB_ALGORITHMS.has(algorithm) ? "cab" : null;
  }

  private static insert(kind: "amp" | "cab", alias: string, request: GearChainRequest): InsertPlan | null
  {
    const asset = request.score.gear.find((entry) => entry.kind === kind && entry.alias === alias)?.asset;

    if (asset === undefined || !request.registered.has(asset)) {
      const file = kind === "amp" ? "amp capture" : "cabinet IR";
      const problem = asset === undefined ? `${kind} \`${alias}\` is not declared` : `the ${file} \`${asset}\` is not loaded`;

      request.warnings.push({
        kind: "gear",
        track: request.track,
        requested: `${kind}=${alias}`,
        resolved: "",
        reason: "missing-gear",
        message: `track \`${request.track}\`: ${problem}; playing the chain's own ${kind}.`,
      });

      return null;
    }

    if (kind === "amp") {
      const drive = GearChainResolver.macro(request.macros, "sound.drive", AMP_DRIVE_RANGE_DB, "linear") ?? 0;

      return { kind: AMP_KIND, params: { path: `${AMP_ENGINE_PATH}${asset}`, inputDb: drive, outputDb: 0, calibrate: true, size: 1, mix: 1, normalise: true } };
    }

    const tone = GearChainResolver.macro(request.macros, "sound.tone", CAB_TONE_RANGE_HZ, "exp") ?? CAB_TONE_RANGE_HZ[1];

    return { kind: CAB_KIND, params: { path: `${CAB_ENGINE_PATH}${asset}`, gainDb: 0, lowCutHz: CAB_LOW_CUT_HZ, highCutHz: tone, stereo: false, mix: 1 } };
  }

  private static macro(macros: readonly MacroDef[], target: string, [min, max]: readonly [number, number], curve: "linear" | "exp"): number | null
  {
    const aimed = macros.find((candidate) => candidate.target === target);

    if (aimed === undefined) {
      return null;
    }

    const value = SoundMacroMapper.resolveTarget({ macros: { [aimed.name]: { target, min, max, curve, default: 0.5 } } }, [aimed], target);

    return value === null ? null : Math.round(value * 10) / 10;
  }
}
