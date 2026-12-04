import type { DxOperatorParams } from "@/Application/Audio/Types/DxOperatorParams";
import type { DxParams } from "@/Application/Audio/Types/DxParams";
import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

import { DX_LFO_WAVES, DX_RECIPE_KEYWORD, DX_SCALING_CURVES } from "../Config/DxRecipeConfig";

export class DxRecipePrinter
{
  static print(params: DxParams, separator = "\n", gainDb = 0): string
  {
    const voice = [
      `${DX_RECIPE_KEYWORD} algorithm=${params.algorithm} feedback=${params.feedback} osc-sync=${DxRecipePrinter.flag(params.oscSync)} transpose=${params.transpose}`,
      `voices=${params.voices}`,
      params.mono ? "mono=on" : "",
      params.glideS > 0 ? `glide=${StrictDecimal.format(params.glideS)}` : "",
      `level=${StrictDecimal.format(params.level)}`,
      gainDb === 0 ? "" : `gain=${StrictDecimal.format(Math.round(gainDb * 10) / 10)}`,
    ];

    const lfo = params.lfo;

    const lines = [
      voice.filter((part) => part !== "").join(" "),
      `lfo wave=${DX_LFO_WAVES[lfo.waveform] ?? "triangle"} rate=${lfo.rate} delay=${lfo.delay} pitch=${lfo.pitchDepth} amp=${lfo.ampDepth} sync=${
        DxRecipePrinter.flag(lfo.sync)
      } sensitivity=${lfo.pitchSensitivity}`,
      `pitch rates=${params.pitchEnvelope.rates.join(",")} levels=${params.pitchEnvelope.levels.join(",")}`,
      ...params.operators.map((operator, index) => DxRecipePrinter.operator(operator, index)),
    ];

    return lines.filter((line) => line !== "").join(separator);
  }

  private static operator(operator: DxOperatorParams, index: number): string
  {
    if (operator.level === 0 && operator.envelope.levels.every((level) => level === 0)) {
      return "";
    }

    const parts = [`op${index + 1} coarse=${operator.coarse}`];

    if (operator.fine !== 0) {
      parts.push(`fine=${operator.fine}`);
    }

    if (operator.detune !== 0) {
      parts.push(`detune=${operator.detune}`);
    }

    parts.push(`level=${operator.level}`);

    if (operator.fixed) {
      parts.push("fixed=on");
    }

    if (operator.velocitySensitivity !== 0) {
      parts.push(`velocity=${operator.velocitySensitivity}`);
    }

    if (operator.ampModSensitivity !== 0) {
      parts.push(`ams=${operator.ampModSensitivity}`);
    }

    if (operator.rateScaling !== 0) {
      parts.push(`scaling=${operator.rateScaling}`);
    }

    if (operator.leftDepth !== 0 || operator.rightDepth !== 0) {
      parts.push(
        `break=${operator.breakPoint}`,
        `left=${operator.leftDepth},${DX_SCALING_CURVES[operator.leftCurve] ?? "-lin"}`,
        `right=${operator.rightDepth},${DX_SCALING_CURVES[operator.rightCurve] ?? "-lin"}`,
      );
    }

    parts.push(`rates=${operator.envelope.rates.join(",")}`, `levels=${operator.envelope.levels.join(",")}`);

    return parts.join(" ");
  }

  private static flag(value: boolean): string
  {
    return value ? "on" : "off";
  }
}
