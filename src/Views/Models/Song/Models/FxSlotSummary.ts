import { FX_KINDS } from "@/Domain/Music/Score/Config/FxKinds";
import type { FxKind } from "@/Domain/Music/Score/Config/FxKinds";
import type { FxKindSpec } from "@/Domain/Music/Score/Types/FxKindSpec";
import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import { FX_SLOT_SUMMARY_PARAMS } from "../Config/MixEffectsConfig";
import { FxParamFormat } from "./FxParamFormat";

export class FxSlotSummary
{
  static name(slot: FxSlotDef): string | null
  {
    if (slot.name === null && slot.kind === "plugin" && slot.arg !== null) {
      return slot.arg.split("/")[0] ?? null;
    }

    return slot.name;
  }

  static detail(slot: FxSlotDef): string
  {
    if (slot.kind === "eq") {
      return FxSlotSummary.bands(slot);
    }

    if (slot.kind === "plugin") {
      return slot.arg === null ? "" : slot.arg.slice(slot.arg.indexOf("/") + 1);
    }

    const words = slot.arg === null ? [] : [slot.arg];
    const values = (FX_SLOT_SUMMARY_PARAMS[slot.kind] ?? []).map(([param, readAs]) => FxParamFormat.format(readAs, FxSlotSummary.value(slot, param)));

    return [...words, ...values].join(" · ");
  }

  private static bands(slot: FxSlotDef): string
  {
    const cuts = (["hp", "lp"] as const).filter((cut) => slot.params[cut] !== undefined).map((cut) => `${cut} ${FxParamFormat.hertz(slot.params[cut] ?? 0)}`);
    const bands = slot.bands.map((band) => `${FxParamFormat.hertz(band.hz)} ${band.gainDb > 0 ? "+" : ""}${band.gainDb}`);

    return [...cuts, ...bands].join(" · ");
  }

  private static value(slot: FxSlotDef, param: string): number
  {
    const kind: FxKindSpec | undefined = FX_KINDS[slot.kind as FxKind];

    return slot.params[param] ?? kind?.params[param]?.fallback ?? 0;
  }
}
