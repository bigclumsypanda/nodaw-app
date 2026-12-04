import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { MIX_EFFECT_NEW_SLOTS } from "../Config/MixEffectsConfig";

export class FxChainEdits
{
  static added(slots: readonly FxSlotDef[], kind: string): FxSlotDef[]
  {
    return [...slots, { kind, name: null, bypass: false, arg: null, bands: [], flags: [], params: {}, words: {}, ...MIX_EFFECT_NEW_SLOTS[kind] }];
  }

  static removed(slots: readonly FxSlotDef[], index: number): FxSlotDef[]
  {
    return slots.filter((_, at) => at !== index);
  }

  static moved(slots: readonly FxSlotDef[], index: number, step: -1 | 1): FxSlotDef[]
  {
    const target = index + step;
    const moving = slots[index];
    const other = slots[target];

    if (moving === undefined || other === undefined) {
      return [...slots];
    }

    const next = [...slots];

    next[index] = other;
    next[target] = moving;

    return next;
  }

  static reordered(slots: readonly FxSlotDef[], from: number, to: number): FxSlotDef[]
  {
    const next = [...slots];
    const [moving] = next.splice(from, 1);

    if (moving === undefined) {
      return [...slots];
    }

    next.splice(Math.max(0, Math.min(to, next.length)), 0, moving);

    return next;
  }

  static changed(slots: readonly FxSlotDef[], index: number, patch: Partial<FxSlotDef>): FxSlotDef[]
  {
    return slots.map((slot, at) => (at === index ? { ...slot, ...patch } : slot));
  }

  static command(track: string, slots: readonly FxSlotDef[]): ScoreCommand
  {
    return slots.length === 0 ? { kind: "removeEffects", target: track } : { kind: "setEffects", target: track, slots };
  }
}
