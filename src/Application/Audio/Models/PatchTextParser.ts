import type { PatchMacroPending } from "@/Application/Audio/Interfaces/PatchMacroPending";
import type { PatchParseResult } from "@/Application/Audio/Interfaces/PatchParseResult";
import type { ModTarget } from "@/Application/Audio/Types/ModTarget";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { PatchVaryDecl } from "@/Application/Audio/Types/PatchVaryDecl";
import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

import { PATCH_DEFAULT_AMOUNT, PATCH_FILTER_MODES, PATCH_LFO_SHAPES, PATCH_TARGETS, PATCH_WAVEFORMS } from "../Config/PatchRecipeVocabulary";
import { GeneratedSoundLine } from "./GeneratedSoundLine";
import { PatchMacroLineParser } from "./PatchMacroLineParser";
import { PatchNodeBuilder } from "./PatchNodeBuilder";
import { PatchRecipeValidator } from "./PatchRecipeValidator";
import { PatchVaryAliases } from "./PatchVaryAliases";

export class PatchTextParser
{
  static parse(text: string): PatchParseResult
  {
    const nodes: PatchNode[] = [];
    const pendingMacros: PatchMacroPending[] = [];
    const varies: PatchVaryDecl[] = [];
    const counters = new Map<string, number>();
    let hasAmp = false;

    for (const raw of text.split(/[|\n]/u)) {
      const line = raw.trim();

      if (line === "") {
        continue;
      }

      if (GeneratedSoundLine.isLine(line)) {
        if (GeneratedSoundLine.parse(line) === null) {
          return { ok: false, error: "generated line needs model=<id>@<version> seed=<n> seconds=<s> prompt=<text>" };
        }

        continue;
      }

      const tokens = line.split(/\s+/u);
      const kind = (tokens[0] ?? "").toLowerCase();

      if (kind === "param") {
        const declared = PatchMacroLineParser.parse(tokens);

        if (!declared.ok) {
          return declared;
        }

        pendingMacros.push(declared.macro);
        continue;
      }

      if (kind === "vary") {
        const declared = PatchTextParser.parseVaryLine(tokens);

        if (!declared.ok) {
          return declared;
        }

        varies.push(declared.vary);
        continue;
      }

      let cursor = 1;
      let id: string | null = null;
      let modeWord: string | null = null;

      const second = tokens[cursor];

      if (second !== undefined && !second.includes("=") && second !== "->") {
        if (PatchTextParser.isKindWord(kind, second)) {
          modeWord = second.toLowerCase();
          cursor += 1;
        } else {
          id = second;
          cursor += 1;
        }
      }

      const third = tokens[cursor];

      if (third !== undefined && !third.includes("=") && third !== "->" && PatchTextParser.isKindWord(kind, third)) {
        modeWord = third.toLowerCase();
        cursor += 1;
      }

      id ??= PatchTextParser.autoId(counters, kind);

      const args = new Map<string, string>();
      let target: { name: ModTarget; amount: number } | null = null;

      while (cursor < tokens.length) {
        const token = tokens[cursor]!;

        if (token === "->") {
          const resolved = PatchTextParser.resolveTarget(tokens, cursor, id);

          if (!resolved.ok) {
            return { ok: false, error: resolved.error };
          }

          target = resolved.target;
          cursor = resolved.next;
          continue;
        }

        const eq = token.indexOf("=");

        if (eq === -1) {
          return { ok: false, error: `patch \`${id}\`: expected key=value or -> target, got \`${token}\`` };
        }

        args.set(token.slice(0, eq).toLowerCase(), token.slice(eq + 1));
        cursor += 1;
      }

      const built = PatchNodeBuilder.build(kind, id, modeWord, args, target);

      if (!built.ok) {
        return built;
      }

      const first = built.nodes[0];

      if (first?.kind === "env" && first.target === "amp") {
        hasAmp = true;
      }

      nodes.push(...built.nodes);
    }

    if (nodes.length === 0) {
      return { ok: false, error: "patch text has no nodes" };
    }

    if (!hasAmp) {
      nodes.push({ kind: "env", id: "amp", attackS: 0.005, decayS: 0.2, sustain: 0.7, releaseS: 0.3, target: "amp", amount: 1 });
    }

    const macros = pendingMacros.map((pending) => PatchMacroLineParser.resolve(pending, nodes));
    const canonical = PatchVaryAliases.canonical(nodes, varies);
    const problem = PatchRecipeValidator.validate(nodes, macros, canonical);

    if (problem !== null) {
      return { ok: false, error: problem };
    }

    return { ok: true, nodes, macros, varies: canonical };
  }

  private static parseVaryLine(tokens: readonly string[]): { ok: true; vary: PatchVaryDecl } | { ok: false; error: string }
  {
    const address = tokens[1];

    if (address === undefined) {
      return { ok: false, error: "vary needs `<node>.<param>` and `range=min..max`, e.g. `vary osc1.fineCents range=-30..30`" };
    }

    const separator = address.indexOf(".");
    const node = separator === -1 ? "" : address.slice(0, separator);
    const param = separator === -1 ? "" : address.slice(separator + 1);

    if (node === "" || param === "") {
      return { ok: false, error: `vary target \`${address}\` must be \`<node>.<param>\`` };
    }

    let range: [number, number] | null = null;

    for (const token of tokens.slice(2)) {
      const eq = token.indexOf("=");

      if (eq === -1) {
        return { ok: false, error: `vary \`${address}\`: expected \`range=min..max\`, got \`${token}\`` };
      }

      const key = token.slice(0, eq);

      if (key !== "range") {
        return { ok: false, error: `vary \`${address}\`: unknown parameter \`${key}\` (range)` };
      }

      const value = token.slice(eq + 1);
      const bounds = value.indexOf("..");
      const minText = bounds === -1 ? null : value.slice(0, bounds);
      const maxText = bounds === -1 ? null : value.slice(bounds + 2);

      if (minText === null || maxText === null) {
        return { ok: false, error: `vary \`${address}\`: range must be \`min..max\`, got \`${value}\`` };
      }

      const min = StrictDecimal.parse(minText);
      const max = StrictDecimal.parse(maxText);

      if (min === null) {
        return { ok: false, error: `vary \`${address}\`: range min=${minText} is not a number` };
      }

      if (max === null) {
        return { ok: false, error: `vary \`${address}\`: range max=${maxText} is not a number` };
      }

      range = [min, max];
    }

    if (range === null) {
      return { ok: false, error: `vary \`${address}\` needs \`range=min..max\`` };
    }

    if (range[0] >= range[1]) {
      return { ok: false, error: `vary \`${address}\`: range must satisfy min < max, got ${range[0]}..${range[1]}` };
    }

    return { ok: true, vary: { node, param, min: range[0], max: range[1] } };
  }

  private static resolveTarget(tokens: readonly string[], cursor: number, id: string): { ok: true; target: { name: ModTarget; amount: number }; next: number } | { ok: false; error: string }
  {
    const name = tokens[cursor + 1];
    const mapped = name === undefined ? undefined : PATCH_TARGETS[name.toLowerCase()];

    if (mapped === undefined) {
      return {
        ok: false,
        error: `patch \`${id}\`: unknown modulation target \`${name ?? "?"}\` (amp, pitch, filter.cutoff, filter.resonance, gain.level, delay.mix, distortion.drive, chorus.depth, reverb.mix)`,
      };
    }

    const amountToken = tokens[cursor + 2];

    if (amountToken?.startsWith("amount=")) {
      const parsed = StrictDecimal.parse(amountToken.slice("amount=".length));

      if (parsed === null) {
        return { ok: false, error: `patch \`${id}\`: amount must be a number` };
      }

      return { ok: true, target: { name: mapped, amount: parsed }, next: cursor + 3 };
    }

    return { ok: true, target: { name: mapped, amount: PATCH_DEFAULT_AMOUNT[mapped] ?? 1 }, next: cursor + 2 };
  }

  private static isKindWord(kind: string, token: string): boolean
  {
    const lower = token.toLowerCase();

    if (kind === "osc") {
      return lower in PATCH_WAVEFORMS;
    }

    if (kind === "filter") {
      return lower in PATCH_FILTER_MODES;
    }

    if (kind === "lfo") {
      return lower in PATCH_LFO_SHAPES;
    }

    return false;
  }

  private static autoId(counters: Map<string, number>, kind: string): string
  {
    const next = (counters.get(kind) ?? 0) + 1;

    counters.set(kind, next);

    return `${kind}${next}`;
  }
}
