import type { PatchMacroPending } from "@/Application/Audio/Interfaces/PatchMacroPending";
import type { MacroCurve } from "@/Application/Audio/Types/MacroCurve";
import type { PatchMacroDecl } from "@/Application/Audio/Types/PatchMacroDecl";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

import { PlanParamAccess } from "./PlanParamAccess";

export class PatchMacroLineParser
{
  static parse(tokens: readonly string[]): { ok: true; macro: PatchMacroPending } | { ok: false; error: string }
  {
    const name = tokens[1];

    if (name === undefined) {
      return { ok: false, error: "param needs a name, e.g. `param bright = filter1.cutoffHz range=200..8000`" };
    }

    if (tokens[2] !== "=") {
      return { ok: false, error: `param \`${name}\` needs \`=\`, e.g. \`param ${name} = filter1.cutoffHz range=200..8000\`` };
    }

    const address = tokens[3];

    if (address === undefined) {
      return { ok: false, error: `param \`${name}\` needs \`<node>.<param>\`, e.g. \`param ${name} = filter1.cutoffHz range=200..8000\`` };
    }

    const separator = address.indexOf(".");
    const node = separator === -1 ? "" : address.slice(0, separator);
    const param = separator === -1 ? "" : address.slice(separator + 1);

    if (node === "" || param === "") {
      return { ok: false, error: `param \`${name}\` target \`${address}\` must be \`<node>.<param>\`` };
    }

    let range: [number, number] | null = null;
    let curve: MacroCurve = "linear";
    let defaultValue: number | null = null;

    for (const token of tokens.slice(4)) {
      const eq = token.indexOf("=");

      if (eq === -1) {
        return { ok: false, error: `param \`${name}\`: expected \`range=\`, \`curve=\` or \`default=\`, got \`${token}\`` };
      }

      const key = token.slice(0, eq);
      const value = token.slice(eq + 1);

      if (key === "range") {
        const bounds = PatchMacroLineParser.rangeBounds(name, value);

        if (typeof bounds === "string") {
          return { ok: false, error: bounds };
        }

        range = bounds;
        continue;
      }

      if (key === "curve") {
        const lower = value.toLowerCase();

        if (lower === "lin" || lower === "linear") {
          curve = "linear";
          continue;
        }

        if (lower === "exp" || lower === "exponential") {
          curve = "exp";
          continue;
        }

        return { ok: false, error: `param \`${name}\`: unknown curve \`${lower}\` (lin, exp)` };
      }

      if (key === "default") {
        const parsed = PatchMacroLineParser.macroNumber(name, "default", value);

        if (typeof parsed === "string") {
          return { ok: false, error: parsed };
        }

        defaultValue = parsed;
        continue;
      }

      return { ok: false, error: `param \`${name}\`: unknown parameter \`${key}\` (range, curve, default)` };
    }

    if (range === null) {
      return { ok: false, error: `param \`${name}\` needs \`range=min..max\`` };
    }

    if (range[0] >= range[1]) {
      return { ok: false, error: `param \`${name}\`: range must satisfy min < max, got ${range[0]}..${range[1]}` };
    }

    return { ok: true, macro: { name, node, param, min: range[0], max: range[1], curve, default: defaultValue } };
  }

  static resolve(pending: PatchMacroPending, nodes: readonly PatchNode[]): PatchMacroDecl
  {
    const node = nodes.find((candidate) => candidate.id === pending.node);
    const current = node === undefined ? null : PlanParamAccess.readPatchField(node, pending.param);

    return {
      name: pending.name,
      node: pending.node,
      param: pending.param,
      min: pending.min,
      max: pending.max,
      curve: pending.curve,
      default: pending.default ?? current ?? 0,
    };
  }

  private static rangeBounds(name: string, value: string): [number, number] | string
  {
    const separator = value.indexOf("..");
    const minText = separator === -1 ? null : value.slice(0, separator);
    const maxText = separator === -1 ? null : value.slice(separator + 2);

    if (minText === null || maxText === null) {
      return `param \`${name}\`: range must be \`min..max\`, got \`${value}\``;
    }

    const min = PatchMacroLineParser.macroNumber(name, "range min", minText);
    const max = PatchMacroLineParser.macroNumber(name, "range max", maxText);

    if (typeof min === "string") {
      return min;
    }

    if (typeof max === "string") {
      return max;
    }

    return [min, max];
  }

  private static macroNumber(name: string, label: string, value: string): number | string
  {
    const parsed = StrictDecimal.parse(value);

    if (parsed === null) {
      return `param \`${name}\`: ${label}=${value} is not a number`;
    }

    return parsed;
  }
}
