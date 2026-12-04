import type { TFunction } from "i18next";

import type { AutoMixDecision } from "@/Application/Audio/Interfaces/AutoMixDecision";
import type { AutoMixDecisionKind } from "@/Application/Audio/Interfaces/AutoMixDecisionKind";

export class MixAutoDescription
{
  static describe(kind: AutoMixDecisionKind, decision: AutoMixDecision, t: TFunction): string
  {
    const none = t("bootstrap.mixAutoNoChange");

    switch (kind) {
      case "trim":
        return decision.trimDb === 0 ? none : t("bootstrap.mixAutoTrim", { value: MixAutoDescription.signed(decision.trimDb), role: decision.role });

      case "comp":
        return MixAutoDescription.compressor(decision, t) ?? none;

      case "hpf":
        return decision.hpfHz === null ? none : t("bootstrap.mixAutoHpf", { value: decision.hpfHz });

      case "tilt":
        return decision.tiltDb === 0 ? none : t("bootstrap.mixAutoTilt", { value: MixAutoDescription.signed(decision.tiltDb) });

      case "cuts":
        return decision.cuts.length === 0 ? none : decision.cuts.map((cut) => t("bootstrap.mixAutoCut", { gain: cut.gainDb.toFixed(1), hz: cut.hz, against: cut.against })).join(", ");

      case "pan":
        return decision.pan === null ? none : t("bootstrap.mixAutoPan", { value: decision.pan.toFixed(2) });
    }
  }

  private static compressor(decision: AutoMixDecision, t: TFunction): string | null
  {
    const compressor = decision.compressor;

    if (compressor === null) {
      return null;
    }

    if (compressor.kind === "adaptive") {
      return t("bootstrap.mixAutoCompressorAdaptive", { value: compressor.thresholdDb.toFixed(1) });
    }

    return t("bootstrap.mixAutoCompressorRemoved", { value: compressor.crestDb.toFixed(1) });
  }

  private static signed(value: number): string
  {
    return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
  }
}
