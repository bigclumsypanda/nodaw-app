import {
  DEFAULT_GLUE,
  DEFAULT_MONO_BELOW_HZ,
  GLUE_COLOURS,
  LIMITER_ALLOWANCE_DB,
  LOUDNESS_GAIN_RANGE_DB,
  MASTER_STEM,
  MONO_BELOW_RANGE_HZ,
  PREMASTER_STEM,
  REFERENCE_GLUE_DB_PER_CREST_DB,
  REFERENCE_GLUE_MAX_DB,
  REFERENCE_TOLERANCE_DB,
  REFERENCE_WIDTH_RANGE,
  WIDTH_RANGE,
} from "@/Application/Audio/Config/AutoMasterConfig";
import { AUTOMIX_PROFILES, DEFAULT_AUTOMIX_PROFILE } from "@/Application/Audio/Config/AutoMixConfig";
import { TONAL_TARGETS } from "@/Application/Audio/Config/TonalTargetsData";
import type { AutoMasterInput } from "@/Application/Audio/Interfaces/AutoMasterInput";
import type { AutoMasterReport } from "@/Application/Audio/Interfaces/AutoMasterReport";
import type { AutoMixTrackState } from "@/Application/Audio/Interfaces/AutoMixTrackState";
import type { MasterChainOptions } from "@/Application/Audio/Interfaces/MasterChainOptions";
import type { NoteActivity } from "@/Application/Audio/Interfaces/NoteActivity";
import type { PreparedStem } from "@/Application/Audio/Interfaces/PreparedStem";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ReferenceDef } from "@/Domain/Music/Score/Types/ScoreAst";

import { AutoMasterTone } from "./AutoMasterTone";
import { DefaultMixChain } from "./DefaultMixChain";
import { MasterChain } from "./MasterChain";
import { StemPlanBuilder } from "./StemPlanBuilder";

export class AutoMaster
{
  static apply(input: AutoMasterInput): { report: AutoMasterReport; pending: StemAnalysisItem[] }
  {
    const { master, plan } = input;
    const preset = DefaultMixChain.preset(master["target"] ?? null);
    const reference = input.references.find((candidate) => candidate.name === master["reference"]) ?? null;
    const profile = AutoMaster.profileId(master["profile"]);
    const curve = TONAL_TARGETS[profile] ?? TONAL_TARGETS[DEFAULT_AUTOMIX_PROFILE]!;
    const target = reference === null ? { bandsDb: curve.bandsDb, toleranceDb: curve.toleranceDb } : { bandsDb: reference.bandsDb, toleranceDb: reference.bandsDb.map(() => REFERENCE_TOLERANCE_DB) };
    const explicitLoudness = AutoMaster.number(master["loudness"]);
    const targetLufs = reference !== null && master["target"] === undefined ? Math.max(-23, Math.min(-8, reference.lufs)) : preset.targetLufs;

    const base: MasterChainOptions = {
      target: master["target"] ?? null,
      loudnessDb: explicitLoudness ?? preset.loudnessGainDb,
      tone: null,
      glueShiftDb: 0,
      glue: GLUE_COLOURS[master["glue"] ?? ""] === undefined ? DEFAULT_GLUE : (master["glue"] ?? DEFAULT_GLUE),
      width: AutoMaster.bounded(AutoMaster.number(master["width"]) ?? 1, WIDTH_RANGE),
      monoBelowHz: master["mono"] === "off" ? null : AutoMaster.bounded(AutoMaster.number(master["mono"]) ?? DEFAULT_MONO_BELOW_HZ, MONO_BELOW_RANGE_HZ),
      clip: master["clip"] !== "off",
      user: input.chain ?? [],
    };

    const report = (state: AutoMixTrackState, options: MasterChainOptions, measured: StemMetrics | null, loudnessMeasured: number | null, mastered: StemMetrics | null = null): AutoMasterReport => ({
      tone: master["tone"] === "off" ? "off" : "auto",
      state,
      profile,
      reference: reference?.name ?? null,
      bands: options.tone ?? [],
      targetBandsDb: target.bandsDb,
      toleranceDb: target.toleranceDb,
      measuredBandsDb: measured === null ? null : AutoMasterTone.relativeBands(measured),
      masteredBandsDb: mastered === null ? null : AutoMasterTone.relativeBands(mastered),
      loudness: { gainDb: options.loudnessDb, source: AutoMaster.loudnessSource(explicitLoudness, loudnessMeasured), measuredLufs: loudnessMeasured, targetLufs },
      glue: options.glue,
      width: options.width,
      monoBelowHz: options.monoBelowHz,
      clip: options.clip,
    });

    if (master["tone"] === "off" || input.stems === null) {
      plan.master = MasterChain.plan(base);

      return { report: report(master["tone"] === "off" ? "off" : "unavailable", base, null, null), pending: [] };
    }

    return AutoMaster.measured({ ...input, stems: input.stems }, { base, target, targetLufs, reference, explicitLoudness, explicitWidth: master["width"] !== undefined, report });
  }

  private static measured(input: AutoMasterInput & { readonly stems: StemMeasurementLookup }, context: {
    readonly base: MasterChainOptions;
    readonly target: { readonly bandsDb: readonly number[]; readonly toleranceDb: readonly number[] };
    readonly targetLufs: number;
    readonly reference: ReferenceDef | null;
    readonly explicitLoudness: number | null;
    readonly explicitWidth: boolean;
    readonly report: (state: AutoMixTrackState, options: MasterChainOptions, measured: StemMetrics | null, loudnessMeasured: number | null, mastered?: StemMetrics | null) => AutoMasterReport;
  }): { report: AutoMasterReport; pending: StemAnalysisItem[] }
  {
    const { plan, stems } = input;
    const { base, target, report } = context;
    const pending: StemAnalysisItem[] = [];
    const notes = [...input.activity.values()].flat();
    const premaster = AutoMaster.mixStem(input, PREMASTER_STEM, [], notes);
    const before = premaster === null ? null : stems.find(premaster.key, PREMASTER_STEM);

    if (premaster !== null && !input.tracksPending && before?.fresh !== true && stems.failure(premaster.key) === null) {
      pending.push(premaster);
    }

    const relative = before === null ? null : AutoMasterTone.relativeBands(before.metrics);

    if (premaster === null || before === null || relative === null || stems.failure(premaster.key) !== null) {
      plan.master = MasterChain.plan(base);

      return { report: report(premaster !== null && stems.failure(premaster.key) !== null ? "unavailable" : "measuring", base, null, null), pending };
    }

    const toned: MasterChainOptions = {
      ...base,
      tone: input.musical ? AutoMasterTone.fit(relative, target.bandsDb, target.toleranceDb) : null,
      glueShiftDb: AutoMaster.glueShift(before.metrics, context.reference),
      width: context.reference === null || context.explicitWidth ? base.width : AutoMaster.referenceWidth(before.metrics, context.reference, base.width),
    };

    const glued = AutoMaster.mixStem(input, MASTER_STEM, MasterChain.beforeLoudness(toned), notes);
    const after = glued === null ? null : stems.find(glued.key, MASTER_STEM);

    if (glued !== null && before.fresh && after?.fresh !== true && stems.failure(glued.key) === null) {
      pending.push(glued);
    }

    const measuredLufs = after?.metrics.integratedLufs ?? null;
    const loudnessDb = context.explicitLoudness ?? (measuredLufs === null ? base.loudnessDb : AutoMaster.bounded(context.targetLufs - measuredLufs + LIMITER_ALLOWANCE_DB, LOUDNESS_GAIN_RANGE_DB));
    const options: MasterChainOptions = { ...toned, loudnessDb: Math.round(loudnessDb * 10) / 10 };

    plan.master = MasterChain.plan(options);

    return { report: report(before.fresh && after?.fresh === true ? "measured" : "measuring", options, before.metrics, measuredLufs, after?.metrics ?? null), pending };
  }

  private static mixStem(input: AutoMasterInput & { readonly stems: StemMeasurementLookup }, identity: string, inserts: InsertPlan[], notes: readonly NoteActivity[]): StemAnalysisItem | null
  {
    const plain = StemPlanBuilder.mix(input.plan, identity, inserts, notes);
    const prepared = input.prepared ?? new Map<string, PreparedStem>();

    return prepared.size === 0 ? plain : StemPlanBuilder.choose(plain, () => StemPlanBuilder.mix(input.plan, identity, inserts, notes, prepared), input.stems, identity);
  }

  private static glueShift(metrics: StemMetrics, reference: ReferenceDef | null): number
  {
    if (reference === null) {
      return 0;
    }

    const crestGap = metrics.crestDb === null ? 0 : metrics.crestDb - reference.crestDb;
    const rangeGap = metrics.loudnessRangeLu === null ? 0 : metrics.loudnessRangeLu - reference.lra;
    const shift = Math.max(crestGap, rangeGap) * REFERENCE_GLUE_DB_PER_CREST_DB;

    return Math.round(Math.max(0, Math.min(REFERENCE_GLUE_MAX_DB, shift)) * 2) / 2;
  }

  private static referenceWidth(metrics: StemMetrics, reference: ReferenceDef, width: number): number
  {
    if (metrics.width <= 0 || reference.width <= 0) {
      return width;
    }

    return Math.round(AutoMaster.bounded(width * Math.sqrt(reference.width / metrics.width), REFERENCE_WIDTH_RANGE) * 100) / 100;
  }

  private static loudnessSource(explicit: number | null, measured: number | null): "measured" | "preset" | "explicit"
  {
    if (explicit !== null) {
      return "explicit";
    }

    return measured === null ? "preset" : "measured";
  }

  private static profileId(requested: string | undefined): string
  {
    return requested !== undefined && AUTOMIX_PROFILES[requested] !== undefined ? requested : DEFAULT_AUTOMIX_PROFILE;
  }

  private static number(value: string | undefined): number | null
  {
    const parsed = value === undefined ? Number.NaN : Number.parseFloat(value);

    return Number.isFinite(parsed) ? parsed : null;
  }

  private static bounded(value: number, [low, high]: readonly [number, number]): number
  {
    return Math.max(low, Math.min(high, value));
  }
}
