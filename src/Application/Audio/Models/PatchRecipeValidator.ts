import type { PatchMacroDecl } from "@/Application/Audio/Types/PatchMacroDecl";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { PatchVaryDecl } from "@/Application/Audio/Types/PatchVaryDecl";

import { PATCH_MACRO_NAME, PATCH_NODE_IDENTIFIER, PATCH_RANGES, PATCH_RECIPE_LIMITS, PATCH_UNITS } from "../Config/PatchRecipeRanges";
import { PATCH_COST_UNITS, PATCH_SETTABLE_FIELDS } from "../Config/PatchRecipeVocabulary";

export class PatchRecipeValidator
{
  static validate(nodes: readonly PatchNode[], macros: readonly PatchMacroDecl[], varies: readonly PatchVaryDecl[]): string | null
  {
    if (nodes.length === 0) {
      return "patch text has no nodes";
    }

    if (nodes.length > PATCH_RECIPE_LIMITS.maxNodes) {
      return `patch holds more than ${PATCH_RECIPE_LIMITS.maxNodes} nodes`;
    }

    const ids = new Set<string>();
    let sources = 0;
    let ampEnvelopes = 0;

    for (const node of nodes) {
      const idProblem = PatchRecipeValidator.identifier(node.id);

      if (idProblem !== null) {
        return idProblem;
      }

      if (ids.has(node.id)) {
        return `patch node id \`${node.id}\` is duplicated`;
      }

      if (node.kind === "mix" && !ids.has(node.source)) {
        return `patch node \`${node.id}\`: mix source \`${node.source}\` must be an earlier node`;
      }

      const rangeProblem = PatchRecipeValidator.nodeRanges(node);

      if (rangeProblem !== null) {
        return rangeProblem;
      }

      if (node.kind === "osc" || node.kind === "noise" || node.kind === "zzfx" || node.kind === "sample") {
        sources += 1;
      }

      if (node.kind === "env" && node.target === "amp") {
        ampEnvelopes += 1;
      }

      ids.add(node.id);
    }

    if (sources === 0) {
      return "patch needs at least one osc, noise, zzfx or sample node";
    }

    if (sources > PATCH_RECIPE_LIMITS.maxSources) {
      return `patch holds more than ${PATCH_RECIPE_LIMITS.maxSources} sources`;
    }

    if (ampEnvelopes > 1) {
      return "patch may declare at most one amp envelope";
    }

    const cost = PatchRecipeValidator.estimatedCost(nodes);

    if (cost > PATCH_RECIPE_LIMITS.maxCost) {
      return `patch cost estimate ${cost} exceeds ${PATCH_RECIPE_LIMITS.maxCost}`;
    }

    return PatchRecipeValidator.macros(nodes, macros) ?? PatchRecipeValidator.varies(nodes, varies);
  }

  private static identifier(id: string): string | null
  {
    if (id.length === 0 || id.length > 64 || !PATCH_NODE_IDENTIFIER.test(id)) {
      return `patch node id \`${id}\` must be 1..64 bytes, start alphanumeric and use only a-z, 0-9, \`-\`, \`_\` or \`.\``;
    }

    return null;
  }

  private static estimatedCost(nodes: readonly PatchNode[]): number
  {
    return nodes.reduce((total, node) => total + (PATCH_COST_UNITS[node.kind] ?? 1), 0);
  }

  private static nodeRanges(node: PatchNode): string | null
  {
    const check = (parameter: string, value: number): string | null => {
      const range = PATCH_RANGES[node.kind]?.[parameter];

      if (range === undefined || (value >= range[0] && value <= range[1])) {
        return null;
      }

      const unit = PATCH_UNITS[parameter] ?? "";

      return `patch node \`${node.id}\`: ${parameter} must be within ${range[0]}..${range[1]}${unit}, got ${value}`;
    };

    switch (node.kind) {
      case "osc":
        return check("level", node.level) ?? check("octave", node.octave) ?? check("semitone", node.semitone) ?? check("fineCents", node.fineCents) ?? check("pulseWidth", node.pulseWidth);
      case "noise":
        return check("level", node.level);
      case "sample":
        return check("level", node.level) ?? check("tuneCents", node.tuneCents) ?? check("startS", node.startS);
      case "filter":
        return check("cutoffHz", node.cutoffHz) ?? check("resonance", node.resonance);
      case "gain":
        return check("level", node.level);
      case "delay":
        return check("frames", node.frames) ?? check("mix", node.mix) ?? check("feedback", node.feedback);
      case "mix":
        return check("level", node.level);
      case "distortion":
        return check("drive", node.drive) ?? check("tone", node.tone) ?? check("mix", node.mix);
      case "chorus":
        return check("rateHz", node.rateHz) ?? check("depth", node.depth) ?? check("mix", node.mix);
      case "reverb":
        return check("room", node.room) ?? check("damp", node.damp) ?? check("mix", node.mix);
      case "env":
        return check("attackS", node.attackS) ?? check("decayS", node.decayS) ?? check("sustain", node.sustain) ?? check("releaseS", node.releaseS) ?? check("amount", node.amount);
      case "lfo":
        return check("rateHz", node.rateHz) ?? check("amount", node.amount);

      case "zzfx": {
        const params = node.params as unknown as Record<string, number>;

        for (const [parameter, range] of Object.entries(PATCH_RANGES.zzfx ?? {})) {
          const value = params[parameter];

          if (value === undefined) {
            continue;
          }

          if (parameter === "shape" && !Number.isInteger(value)) {
            return `patch node \`${node.id}\`: shape must be within ${range[0]}..${range[1]}, got ${value}`;
          }

          const problem = check(parameter, value);

          if (problem !== null) {
            return problem;
          }
        }

        return null;
      }

      default:
        return null;
    }
  }

  private static macros(nodes: readonly PatchNode[], macros: readonly PatchMacroDecl[]): string | null
  {
    const names = new Set<string>();

    for (const declaration of macros) {
      const name = declaration.name;

      if (!PATCH_MACRO_NAME.test(name)) {
        return `patch macro \`${name}\` name must match ^[A-Za-z_][A-Za-z0-9_]*$`;
      }

      if (names.has(name)) {
        return `duplicate patch macro name \`${name}\``;
      }

      names.add(name);

      const node = nodes.find((candidate) => candidate.id === declaration.node);

      if (node === undefined) {
        return `patch macro \`${name}\`: node \`${declaration.node}\` does not exist`;
      }

      const settable = PATCH_SETTABLE_FIELDS[node.kind] ?? [];

      if (!settable.includes(declaration.param)) {
        return `patch macro \`${name}\`: node \`${declaration.node}\` (${node.kind}) has no settable field \`${declaration.param}\` (settable: ${settable.join(", ")})`;
      }

      if (!Number.isFinite(declaration.min) || !Number.isFinite(declaration.max) || declaration.min >= declaration.max) {
        return `patch macro \`${name}\`: range must satisfy min < max, got ${declaration.min}..${declaration.max}`;
      }

      if (declaration.curve === "exp" && (declaration.min <= 0 || declaration.max <= 0)) {
        return `patch macro \`${name}\`: exp curve needs positive range bounds, got ${declaration.min}..${declaration.max}`;
      }

      if (!Number.isFinite(declaration.default) || declaration.default < declaration.min || declaration.default > declaration.max) {
        return `patch macro \`${name}\`: default ${declaration.default} must be within ${declaration.min}..${declaration.max}`;
      }
    }

    return null;
  }

  private static varies(nodes: readonly PatchNode[], varies: readonly PatchVaryDecl[]): string | null
  {
    for (const declaration of varies) {
      const address = `${declaration.node}.${declaration.param}`;
      const node = nodes.find((candidate) => candidate.id === declaration.node);

      if (node === undefined) {
        return `patch vary \`${address}\`: node \`${declaration.node}\` does not exist`;
      }

      const fields = Object.keys(PATCH_RANGES[node.kind] ?? {});

      if (!fields.includes(declaration.param)) {
        return `patch vary \`${address}\`: node \`${declaration.node}\` (${node.kind}) has no numeric field \`${declaration.param}\` (fields: ${fields.join(", ")})`;
      }

      if (!Number.isFinite(declaration.min) || !Number.isFinite(declaration.max) || declaration.min >= declaration.max) {
        return `patch vary \`${address}\`: range must satisfy min < max, got ${declaration.min}..${declaration.max}`;
      }
    }

    return null;
  }
}
