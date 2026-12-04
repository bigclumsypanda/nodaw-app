import {
  MASKING_FOCUS_DB,
  MASKING_MARGIN_DB,
  MASKING_MAX_CUT_DB,
  MASKING_MAX_CUTS_PER_TRACK,
  MASKING_MIN_CUT_DB,
  MASKING_REPORT_DB,
  MASKING_RULES,
  THIRD_OCTAVE_HZ,
} from "@/Application/Audio/Config/AutoMixConfig";
import type { AutoMixCut } from "@/Application/Audio/Interfaces/AutoMixCut";
import type { AutoMixMasking } from "@/Application/Audio/Interfaces/AutoMixMasking";
import type { AutoMixStem } from "@/Application/Audio/Interfaces/AutoMixStem";
import type { MaskingRule } from "@/Application/Audio/Interfaces/MaskingRule";

import { AutoMixLevels } from "./AutoMixLevels";

export class AutoMixMaskingCleanup
{
  static clean(stems: readonly AutoMixStem[]): { cuts: ReadonlyMap<string, readonly AutoMixCut[]>; residual: readonly AutoMixMasking[] }
  {
    const cuts = new Map<string, AutoMixCut[]>();
    const residual: AutoMixMasking[] = [];

    for (const rule of MASKING_RULES) {
      for (const owner of stems.filter((stem) => stem.role === rule.over)) {
        for (const masker of stems.filter((stem) => rule.under.includes(stem.role))) {
          AutoMixMaskingCleanup.pair({ rule, owner, masker, cuts, residual });
        }
      }
    }

    return { cuts, residual };
  }

  private static pair(input: { rule: MaskingRule; owner: AutoMixStem; masker: AutoMixStem; cuts: Map<string, AutoMixCut[]>; residual: AutoMixMasking[] }): void
  {
    const { owner, masker, cuts, residual } = input;
    const worst = AutoMixMaskingCleanup.worstBand(input.rule, owner, masker);

    if (worst === null) {
      return;
    }

    const received = cuts.get(masker.track) ?? [];
    const depth = AutoMixLevels.round(Math.min(MASKING_MAX_CUT_DB, worst.excessDb * 0.5));
    const canCut = masker.adjustable && depth >= MASKING_MIN_CUT_DB && received.length < MASKING_MAX_CUTS_PER_TRACK;

    if (canCut) {
      received.push({ hz: worst.hz, gainDb: -depth, against: owner.track });
      cuts.set(masker.track, received);
    }

    const remaining = worst.excessDb - (canCut ? depth : 0);

    if (remaining > MASKING_REPORT_DB) {
      residual.push({ track: owner.track, by: masker.track, hz: worst.hz, excessDb: AutoMixLevels.round(remaining) });
    }
  }

  private static worstBand(rule: MaskingRule, owner: AutoMixStem, masker: AutoMixStem): { hz: number; excessDb: number } | null
  {
    const region = THIRD_OCTAVE_HZ.flatMap((hz, index) => (hz >= rule.fromHz && hz <= rule.toHz ? [index] : []));
    const ownerLevel = (index: number): number => (owner.bandsDb[index] ?? -Infinity) + owner.gainDb;
    const maskerLevel = (index: number): number => (masker.bandsDb[index] ?? -Infinity) + masker.gainDb;
    const focus = Math.max(...region.map(ownerLevel)) - MASKING_FOCUS_DB;
    let worst: { hz: number; excessDb: number } | null = null;

    for (const index of region) {
      if (ownerLevel(index) < focus) {
        continue;
      }

      const excess = maskerLevel(index) - (ownerLevel(index) - MASKING_MARGIN_DB);

      if (excess > 0 && (worst === null || excess > worst.excessDb)) {
        worst = { hz: THIRD_OCTAVE_HZ[index] ?? 1_000, excessDb: excess };
      }
    }

    return worst;
  }
}
