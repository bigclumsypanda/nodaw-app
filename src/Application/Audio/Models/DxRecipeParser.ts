import type { DxRecipeLine } from "@/Application/Audio/Interfaces/DxRecipeLine";
import type { DxRecipeParseResult } from "@/Application/Audio/Interfaces/DxRecipeParseResult";
import type { DxEnvelopeParams } from "@/Application/Audio/Types/DxEnvelopeParams";
import type { DxOperatorParams } from "@/Application/Audio/Types/DxOperatorParams";
import type { DxParams } from "@/Application/Audio/Types/DxParams";

import { DX_LFO_WAVES, DX_RECIPE_GAIN_DB, DX_RECIPE_KEYWORD } from "../Config/DxRecipeConfig";
import { baseDx, dxOp } from "../Config/SoundPresetsCommonData";
import { DxRecipeValues } from "./DxRecipeValues";

export class DxRecipeParser
{
  static isRecipe(text: string): boolean
  {
    return text.trimStart().split(/\s/u, 1)[0]?.toLowerCase() === DX_RECIPE_KEYWORD;
  }

  static parse(text: string): DxRecipeParseResult
  {
    const lines = text.split(/[\n|]/u).map((line) => line.trim()).filter((line) => line !== "");
    const params = baseDx([], {});
    const gain = { db: 0 };
    const seen = new Set<string>();

    for (const line of lines) {
      const [kind = "", ...pairs] = line.split(/\s+/u);
      const parsed = DxRecipeParser.pairs(kind, pairs);

      if (typeof parsed === "string") {
        return { ok: false, error: parsed };
      }

      if (seen.has(kind)) {
        return { ok: false, error: `\`${kind}\` is written twice` };
      }

      seen.add(kind);

      const error = DxRecipeParser.apply(params, gain, kind.toLowerCase(), parsed);

      if (error !== null) {
        return { ok: false, error: `${kind}: ${error}` };
      }
    }

    if (!seen.has(DX_RECIPE_KEYWORD)) {
      return { ok: false, error: "a six-operator recipe starts with a `dx` line" };
    }

    return { ok: true, params, gainDb: gain.db };
  }

  private static pairs(kind: string, pairs: readonly string[]): DxRecipeLine | string
  {
    const values = new Map<string, string>();

    for (const pair of pairs) {
      const [key, value, extra] = pair.split("=");

      if (key === undefined || value === undefined || extra !== undefined || key === "" || value === "") {
        return `${kind}: expected key=value, got \`${pair}\``;
      }

      values.set(key.toLowerCase(), value);
    }

    return values;
  }

  private static apply(params: DxParams, gain: { db: number }, kind: string, line: DxRecipeLine): string | null
  {
    if (kind === DX_RECIPE_KEYWORD) {
      return DxRecipeParser.voice(params, gain, line);
    }

    if (kind === "lfo") {
      return DxRecipeParser.lfo(params, line);
    }

    if (kind === "pitch") {
      return DxRecipeParser.envelope(params.pitchEnvelope, line);
    }

    const operator = /^op([1-6])$/u.exec(kind);

    if (operator === null) {
      return "unknown line (expected dx, lfo, pitch or op1..op6)";
    }

    const index = Number(operator[1]) - 1;
    const parsed = DxRecipeParser.operator(line);

    if (typeof parsed === "string") {
      return parsed;
    }

    params.operators[index] = parsed;

    return null;
  }

  private static voice(params: DxParams, gain: { db: number }, line: DxRecipeLine): string | null
  {
    return DxRecipeParser.fields(line, {
      algorithm: (value) => DxRecipeValues.integer(value, 1, 32, (parsed) => params.algorithm = parsed),
      feedback: (value) => DxRecipeValues.integer(value, 0, 7, (parsed) => params.feedback = parsed),
      "osc-sync": (value) => DxRecipeValues.flag(value, (parsed) => params.oscSync = parsed),
      transpose: (value) => DxRecipeValues.integer(value, -24, 24, (parsed) => params.transpose = parsed),
      voices: (value) => DxRecipeValues.integer(value, 1, 16, (parsed) => params.voices = parsed),
      mono: (value) => DxRecipeValues.flag(value, (parsed) => params.mono = parsed),
      glide: (value) => DxRecipeValues.decimal(value, 0, 2, (parsed) => params.glideS = parsed),
      level: (value) => DxRecipeValues.decimal(value, 0, 1.5, (parsed) => params.level = parsed),
      gain: (value) => DxRecipeValues.decimal(value, DX_RECIPE_GAIN_DB[0], DX_RECIPE_GAIN_DB[1], (parsed) => gain.db = parsed),
    });
  }

  private static lfo(params: DxParams, line: DxRecipeLine): string | null
  {
    const lfo = params.lfo;

    return DxRecipeParser.fields(line, {
      wave: (value) => DxRecipeValues.named(value, DX_LFO_WAVES, (parsed) => lfo.waveform = parsed),
      rate: (value) => DxRecipeValues.integer(value, 0, 99, (parsed) => lfo.rate = parsed),
      delay: (value) => DxRecipeValues.integer(value, 0, 99, (parsed) => lfo.delay = parsed),
      pitch: (value) => DxRecipeValues.integer(value, 0, 99, (parsed) => lfo.pitchDepth = parsed),
      amp: (value) => DxRecipeValues.integer(value, 0, 99, (parsed) => lfo.ampDepth = parsed),
      sync: (value) => DxRecipeValues.flag(value, (parsed) => lfo.sync = parsed),
      sensitivity: (value) => DxRecipeValues.integer(value, 0, 7, (parsed) => lfo.pitchSensitivity = parsed),
    });
  }

  private static operator(line: DxRecipeLine): DxOperatorParams | string
  {
    const operator = dxOp(1, 0, [99, 99, 99, 99], [99, 99, 99, 0]);

    const error = DxRecipeParser.fields(line, {
      coarse: (value) => DxRecipeValues.integer(value, 0, 31, (parsed) => operator.coarse = parsed),
      fine: (value) => DxRecipeValues.integer(value, 0, 99, (parsed) => operator.fine = parsed),
      detune: (value) => DxRecipeValues.integer(value, -7, 7, (parsed) => operator.detune = parsed),
      level: (value) => DxRecipeValues.integer(value, 0, 99, (parsed) => operator.level = parsed),
      fixed: (value) => DxRecipeValues.flag(value, (parsed) => operator.fixed = parsed),
      velocity: (value) => DxRecipeValues.integer(value, 0, 7, (parsed) => operator.velocitySensitivity = parsed),
      ams: (value) => DxRecipeValues.integer(value, 0, 3, (parsed) => operator.ampModSensitivity = parsed),
      scaling: (value) => DxRecipeValues.integer(value, 0, 7, (parsed) => operator.rateScaling = parsed),
      break: (value) => DxRecipeValues.integer(value, 0, 99, (parsed) => operator.breakPoint = parsed),
      left: (value) => DxRecipeValues.side(value, (depth, curve) => [operator.leftDepth, operator.leftCurve] = [depth, curve]),
      right: (value) => DxRecipeValues.side(value, (depth, curve) => [operator.rightDepth, operator.rightCurve] = [depth, curve]),
      rates: (value) => DxRecipeValues.quad(value, (parsed) => operator.envelope.rates = parsed),
      levels: (value) => DxRecipeValues.quad(value, (parsed) => operator.envelope.levels = parsed),
    });

    return error ?? operator;
  }

  private static envelope(envelope: DxEnvelopeParams, line: DxRecipeLine): string | null
  {
    return DxRecipeParser.fields(line, {
      rates: (value) => DxRecipeValues.quad(value, (parsed) => envelope.rates = parsed),
      levels: (value) => DxRecipeValues.quad(value, (parsed) => envelope.levels = parsed),
    });
  }

  private static fields(line: DxRecipeLine, setters: Readonly<Record<string, (value: string) => string | null>>): string | null
  {
    for (const [key, value] of line) {
      const setter = setters[key];

      if (setter === undefined) {
        return `unknown key \`${key}\` (expected ${Object.keys(setters).join(", ")})`;
      }

      const error = setter(value);

      if (error !== null) {
        return `${key} ${error}`;
      }
    }

    return null;
  }
}
