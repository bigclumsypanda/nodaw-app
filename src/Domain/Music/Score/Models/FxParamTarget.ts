import { FX_AUTOMATABLE, FX_EQ_BAND_PARAM, FX_EQ_BAND_RANGES, FX_KINDS } from "../Config/FxKinds";
import type { FxKind } from "../Config/FxKinds";
import type { FxParamAddress } from "../Types/FxParamAddress";
import type { FxChainDef, FxSlotDef } from "../Types/ScoreAst";

export class FxParamTarget
{
  private static readonly PREFIX = "fx.";
  private static readonly PLUGIN_PARAM = /^param:(\d{1,10})$/u;

  static is(target: string): boolean
  {
    return target.startsWith(FxParamTarget.PREFIX);
  }

  static parse(target: string): { readonly slot: string; readonly param: string } | null
  {
    const match = /^fx\.([a-z][a-z0-9-]*)\.([a-z0-9]+(?:\.[a-z]+)?|param:\d{1,10})$/u.exec(target);

    return match === null ? null : { slot: match[1] ?? "", param: match[2] ?? "" };
  }

  static targets(chain: FxChainDef | undefined): string[]
  {
    const slots = chain?.slots ?? [];

    return slots.flatMap((slot) => {
      const unique = slots.filter((other) => other.kind === slot.kind).length === 1;
      const address = slot.name ?? (unique ? slot.kind : null);

      if (address === null) {
        return [];
      }

      return FxParamTarget.params(slot).map((param) => `${FxParamTarget.PREFIX}${address}.${param}`);
    });
  }

  private static params(slot: FxSlotDef): readonly string[]
  {
    if (slot.kind !== "eq") {
      return FX_AUTOMATABLE[slot.kind as FxKind] ?? [];
    }

    return slot.bands.flatMap((band, index) => {
      const cut = band.shape === "lowcut" || band.shape === "highcut";

      return cut ? [`band${index + 1}.hz`] : [`band${index + 1}.gain`, `band${index + 1}.hz`];
    });
  }

  static value(address: FxParamAddress): number
  {
    if (address.pluginParam !== null) {
      return Number.NaN;
    }

    if (address.band !== null) {
      const band = address.slot.bands[address.band.index];

      return address.band.field === "gain" ? (band?.gainDb ?? 0) : (band?.hz ?? 1_000);
    }

    const spec = (FX_KINDS[address.slot.kind as FxKind]?.params as Record<string, { fallback: number }> | undefined)?.[address.param];

    return address.slot.params[address.param] ?? spec?.fallback ?? address.range[0];
  }

  static resolve(target: string, chain: FxChainDef | undefined): FxParamAddress | string
  {
    const words = FxParamTarget.parse(target);

    if (words === null) {
      return `\`${target}\` is \`fx.<slot>.<param>\`, e.g. \`fx.glue.thr\`.`;
    }

    const index = FxParamTarget.slot(chain, words.slot);
    const slot = typeof index === "string" ? undefined : chain?.slots[index];

    if (typeof index === "string" || slot === undefined) {
      return typeof index === "string" ? index : `The track's effect chain has no \`${words.slot}\` effect.`;
    }

    return FxParamTarget.param(index, slot, words.param);
  }

  static slot(chain: FxChainDef | undefined, word: string): number | string
  {
    const slots = chain?.slots ?? [];
    const position = /^\d{1,2}$/u.test(word) ? Number(word) - 1 : -1;

    if (position >= 0 && position < slots.length) {
      return position;
    }

    const named = slots.findIndex((slot) => slot.name === word);
    const ofKind = slots.flatMap((slot, index) => (slot.kind === word || FxParamTarget.alias(slot) === word ? [index] : []));

    if (named !== -1) {
      return named;
    }

    if (ofKind.length > 1) {
      return `The chain has ${ofKind.length} \`${word}\` effects; name the one to move (\`${word}@<name>\`).`;
    }

    return ofKind[0] ?? `The effect chain has no \`${word}\` effect.`;
  }

  static alias(slot: FxSlotDef): string | null
  {
    return slot.kind === "plugin" && slot.arg !== null ? (slot.arg.split("/")[0] ?? null) : null;
  }

  private static param(index: number, slot: FxChainDef["slots"][number], param: string): FxParamAddress | string
  {
    const plugin = FxParamTarget.PLUGIN_PARAM.exec(param);

    if (slot.kind === "plugin" && plugin === null) {
      return "A plugin effect moves its own parameters, `param:<id>` (find_sounds details lists them).";
    }

    if (plugin !== null) {
      const unbounded: readonly [number, number] = [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];

      return slot.kind === "plugin" ? { index, slot, param, range: unbounded, band: null, pluginParam: Number(plugin[1]) } : `Only a plugin effect has \`${param}\`.`;
    }

    const band = FX_EQ_BAND_PARAM.exec(param);

    if (slot.kind === "eq" && band !== null) {
      const number = Number(band[1]);
      const field = band[2] === "hz" ? "hz" : "gain";
      const shape = slot.bands[number - 1]?.shape;

      if (shape === undefined || (field === "gain" && (shape === "lowcut" || shape === "highcut"))) {
        return `The EQ has no band ${number} whose ${field} can move.`;
      }

      return { index, slot, param, range: FX_EQ_BAND_RANGES[field], band: { index: number - 1, field }, pluginParam: null };
    }

    const allowed = FX_AUTOMATABLE[slot.kind as FxKind] ?? [];
    const spec = (FX_KINDS[slot.kind as FxKind]?.params as Record<string, { range: readonly [number, number] }> | undefined)?.[param];

    if (!allowed.includes(param) || spec === undefined) {
      const moves = slot.kind === "eq" ? ["band<n>.gain", "band<n>.hz"] : allowed;

      return moves.length === 0 ? `A \`${slot.kind}\` effect has nothing that moves while it plays.` : `A \`${slot.kind}\` effect moves ${moves.join(", ")}.`;
    }

    return { index, slot, param, range: spec.range, band: null, pluginParam: null };
  }
}
