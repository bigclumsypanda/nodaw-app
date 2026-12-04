import type { DxOperatorParams } from "@/Application/Audio/Types/DxOperatorParams";
import type { DxParams } from "@/Application/Audio/Types/DxParams";

export class DxSysexFixture
{
  static bank(voices: readonly { readonly name: string; readonly params: DxParams }[]): Uint8Array
  {
    const data = Array.from({ length: 32 }, (_, index) => voices[Math.min(index, voices.length - 1)]).flatMap((voice) => DxSysexFixture.packed(voice?.name ?? "", voice?.params));

    return DxSysexFixture.frame([0x09, 0x20, 0x00], data);
  }

  static single(name: string, params: DxParams): Uint8Array
  {
    const operators = [...params.operators].reverse().flatMap((operator) => [
      ...operator.envelope.rates,
      ...operator.envelope.levels,
      operator.breakPoint,
      operator.leftDepth,
      operator.rightDepth,
      operator.leftCurve,
      operator.rightCurve,
      operator.rateScaling,
      operator.ampModSensitivity,
      operator.velocitySensitivity,
      operator.level,
      operator.fixed ? 1 : 0,
      operator.coarse,
      operator.fine,
      operator.detune + 7,
    ]);

    const lfo = params.lfo;

    const data = [
      ...operators,
      ...params.pitchEnvelope.rates,
      ...params.pitchEnvelope.levels,
      params.algorithm - 1,
      params.feedback,
      params.oscSync ? 1 : 0,
      lfo.rate,
      lfo.delay,
      lfo.pitchDepth,
      lfo.ampDepth,
      lfo.sync ? 1 : 0,
      lfo.waveform,
      lfo.pitchSensitivity,
      params.transpose + 24,
      ...DxSysexFixture.name(name),
    ];

    return DxSysexFixture.frame([0x00, 0x01, 0x1b], data);
  }

  private static packed(name: string, params: DxParams | undefined): number[]
  {
    if (params === undefined) {
      return [];
    }

    const lfo = params.lfo;

    return [
      ...[...params.operators].reverse().flatMap((operator) => DxSysexFixture.packedOperator(operator)),
      ...params.pitchEnvelope.rates,
      ...params.pitchEnvelope.levels,
      params.algorithm - 1,
      ((params.oscSync ? 1 : 0) << 3) | params.feedback,
      lfo.rate,
      lfo.delay,
      lfo.pitchDepth,
      lfo.ampDepth,
      (lfo.pitchSensitivity << 4) | (lfo.waveform << 1) | (lfo.sync ? 1 : 0),
      params.transpose + 24,
      ...DxSysexFixture.name(name),
    ];
  }

  private static packedOperator(operator: DxOperatorParams): number[]
  {
    return [
      ...operator.envelope.rates,
      ...operator.envelope.levels,
      operator.breakPoint,
      operator.leftDepth,
      operator.rightDepth,
      (operator.rightCurve << 2) | operator.leftCurve,
      ((operator.detune + 7) << 3) | operator.rateScaling,
      (operator.velocitySensitivity << 2) | operator.ampModSensitivity,
      operator.level,
      (operator.coarse << 1) | (operator.fixed ? 1 : 0),
      operator.fine,
    ];
  }

  private static name(name: string): number[]
  {
    return Array.from(name.padEnd(10, " ").slice(0, 10), (character) => character.charCodeAt(0));
  }

  private static frame(format: readonly number[], data: readonly number[]): Uint8Array
  {
    const sum = data.reduce((total, byte) => total + byte, 0);

    return Uint8Array.from([0xf0, 0x43, 0x00, ...format, ...data, (128 - (sum & 0x7f)) & 0x7f, 0xf7]);
  }
}
