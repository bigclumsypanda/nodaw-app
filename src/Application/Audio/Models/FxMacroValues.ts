import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import type { FxParamAddress } from "@/Domain/Music/Score/Types/FxParamAddress";
import type { FxChainDef, FxSlotDef, MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";

export class FxMacroValues
{
  static apply(chain: FxChainDef | undefined, macros: readonly MacroDef[]): FxChainDef | undefined
  {
    if (chain === undefined) {
      return undefined;
    }

    let slots = chain.slots;

    for (const macro of macros) {
      const address = FxParamTarget.is(macro.target) ? FxParamTarget.resolve(macro.target, { ...chain, slots }) : null;
      const value = FxMacroValues.value(macro);

      if (address === null || typeof address === "string" || address.pluginParam !== null || value === null) {
        continue;
      }

      const bounded = Math.min(Math.max(value, address.range[0]), address.range[1]);
      const slot = slots[address.index];

      if (slot === undefined) {
        continue;
      }

      const moved = FxMacroValues.moved(slot, address, bounded);

      slots = slots.map((entry, index) => (index === address.index ? moved : entry));
    }

    return { ...chain, slots };
  }

  private static moved(slot: FxSlotDef, address: FxParamAddress, value: number): FxSlotDef
  {
    const band = address.band;

    if (band === null) {
      return { ...slot, params: { ...slot.params, [address.param]: value } };
    }

    const field = band.field === "gain" ? "gainDb" : "hz";

    return { ...slot, bands: slot.bands.map((entry, index) => (index === band.index ? { ...entry, [field]: value } : entry)) };
  }

  static value(macro: MacroDef): number | null
  {
    const raw = macro.defaultValue === null ? Number.NaN : Number.parseFloat(macro.defaultValue);

    if (!Number.isFinite(raw)) {
      return null;
    }

    const [low, high] = (macro.range ?? "").split("..").map(Number);

    if (low === undefined || high === undefined || !Number.isFinite(low) || !Number.isFinite(high)) {
      return raw;
    }

    return Math.min(Math.max(raw, Math.min(low, high)), Math.max(low, high));
  }
}
