import type { DxSysexOperatorFields } from "@/Application/Audio/Interfaces/DxSysexOperatorFields";
import type { DxSysexParseResult } from "@/Application/Audio/Interfaces/DxSysexParseResult";
import type { DxSysexVoice } from "@/Application/Audio/Interfaces/DxSysexVoice";
import type { DxOperatorParams } from "@/Application/Audio/Types/DxOperatorParams";

import { DX_BANK_VOICES, DX_PACKED_VOICE_BYTES, DX_SYSEX_BANK_BYTES, DX_SYSEX_VOICE_BYTES, DX_UNPACKED_VOICE_BYTES } from "../Config/DxRecipeConfig";
import { baseDx, dxOp } from "../Config/SoundPresetsCommonData";

// Untrusted file: header, length, 7-bit data and checksum are checked; values masked and clamped as the hardware reads them.
export class DxSysexParser
{
  static parse(bytes: Uint8Array): DxSysexParseResult
  {
    if (bytes.length === DX_SYSEX_BANK_BYTES) {
      return DxSysexParser.dump(bytes, [0x09, 0x20, 0x00], DX_PACKED_VOICE_BYTES * DX_BANK_VOICES, (data) => DxSysexParser.bank(data));
    }

    if (bytes.length === DX_SYSEX_VOICE_BYTES) {
      return DxSysexParser.dump(bytes, [0x00, 0x01, 0x1b], DX_UNPACKED_VOICE_BYTES, (data) => [DxSysexParser.unpacked(data)]);
    }

    return {
      ok: false,
      error: `a six-operator SysEx file is a 32-voice bank (${DX_SYSEX_BANK_BYTES} bytes) or one voice (${DX_SYSEX_VOICE_BYTES} bytes); this file has ${bytes.length} bytes`,
    };
  }

  private static dump(bytes: Uint8Array, format: readonly number[], size: number, read: (data: Uint8Array) => DxSysexVoice[]): DxSysexParseResult
  {
    const header = bytes[0] === 0xf0 && bytes[1] === 0x43 && ((bytes[2] ?? 0xff) & 0xf0) === 0 && format.every((byte, index) => bytes[3 + index] === byte);

    if (!header) {
      return { ok: false, error: "the file does not start with a six-operator voice dump header" };
    }

    if (bytes[bytes.length - 1] !== 0xf7) {
      return { ok: false, error: "the dump does not end with the SysEx end byte" };
    }

    const data = bytes.subarray(6, 6 + size);

    if (data.some((byte) => byte > 0x7f)) {
      return { ok: false, error: "the voice data holds bytes above 7 bits" };
    }

    const sum = data.reduce((total, byte) => total + byte, 0);
    const checksum = (128 - (sum & 0x7f)) & 0x7f;

    if (bytes[6 + size] !== checksum) {
      return { ok: false, error: "the dump checksum does not match its data (the file is damaged)" };
    }

    return { ok: true, voices: read(data) };
  }

  private static bank(data: Uint8Array): DxSysexVoice[]
  {
    return Array.from({ length: DX_BANK_VOICES }, (_, index) => DxSysexParser.packed(data.subarray(index * DX_PACKED_VOICE_BYTES, (index + 1) * DX_PACKED_VOICE_BYTES)));
  }

  // 17 bytes per operator, operator 6 first.
  private static packed(data: Uint8Array): DxSysexVoice
  {
    const byte = (offset: number): number => (data[offset] ?? 0) & 0x7f;

    const operators = Array.from({ length: 6 }, (_, slot) => {
      const at = slot * 17;

      return DxSysexParser.operator({
        rates: [byte(at), byte(at + 1), byte(at + 2), byte(at + 3)],
        levels: [byte(at + 4), byte(at + 5), byte(at + 6), byte(at + 7)],
        breakPoint: byte(at + 8),
        leftDepth: byte(at + 9),
        rightDepth: byte(at + 10),
        leftCurve: byte(at + 11) & 0x03,
        rightCurve: (byte(at + 11) >> 2) & 0x03,
        rateScaling: byte(at + 12) & 0x07,
        detune: (byte(at + 12) >> 3) & 0x0f,
        ampModSensitivity: byte(at + 13) & 0x03,
        velocitySensitivity: (byte(at + 13) >> 2) & 0x07,
        level: byte(at + 14),
        fixed: (byte(at + 15) & 0x01) === 1,
        coarse: (byte(at + 15) >> 1) & 0x1f,
        fine: byte(at + 16),
      });
    });

    return DxSysexParser.voice(data, operators.reverse(), {
      pitchAt: 102,
      algorithm: byte(110),
      feedback: byte(111) & 0x07,
      oscSync: ((byte(111) >> 3) & 0x01) === 1,
      lfoAt: 112,
      lfoSync: (byte(116) & 0x01) === 1,
      waveform: (byte(116) >> 1) & 0x07,
      pitchSensitivity: (byte(116) >> 4) & 0x07,
      transposeAt: 117,
      nameAt: 118,
    });
  }

  // 21 bytes per operator, operator 6 first.
  private static unpacked(data: Uint8Array): DxSysexVoice
  {
    const byte = (offset: number): number => (data[offset] ?? 0) & 0x7f;

    const operators = Array.from({ length: 6 }, (_, slot) => {
      const at = slot * 21;

      return DxSysexParser.operator({
        rates: [byte(at), byte(at + 1), byte(at + 2), byte(at + 3)],
        levels: [byte(at + 4), byte(at + 5), byte(at + 6), byte(at + 7)],
        breakPoint: byte(at + 8),
        leftDepth: byte(at + 9),
        rightDepth: byte(at + 10),
        leftCurve: byte(at + 11) & 0x03,
        rightCurve: byte(at + 12) & 0x03,
        rateScaling: byte(at + 13) & 0x07,
        ampModSensitivity: byte(at + 14) & 0x03,
        velocitySensitivity: byte(at + 15) & 0x07,
        level: byte(at + 16),
        fixed: (byte(at + 17) & 0x01) === 1,
        coarse: byte(at + 18) & 0x1f,
        fine: byte(at + 19),
        detune: byte(at + 20),
      });
    });

    return DxSysexParser.voice(data, operators.reverse(), {
      pitchAt: 126,
      algorithm: byte(134),
      feedback: byte(135) & 0x07,
      oscSync: (byte(136) & 0x01) === 1,
      lfoAt: 137,
      lfoSync: (byte(141) & 0x01) === 1,
      waveform: byte(142),
      pitchSensitivity: byte(143) & 0x07,
      transposeAt: 144,
      nameAt: 145,
    });
  }

  private static voice(data: Uint8Array, operators: DxOperatorParams[], layout: {
    readonly pitchAt: number;
    readonly algorithm: number;
    readonly feedback: number;
    readonly oscSync: boolean;
    readonly lfoAt: number;
    readonly lfoSync: boolean;
    readonly waveform: number;
    readonly pitchSensitivity: number;
    readonly transposeAt: number;
    readonly nameAt: number;
  }): DxSysexVoice
  {
    const value = (offset: number, high: number): number => Math.min((data[offset] ?? 0) & 0x7f, high);
    const quad = (offset: number): [number, number, number, number] => [value(offset, 99), value(offset + 1, 99), value(offset + 2, 99), value(offset + 3, 99)];
    const name = Array.from(data.subarray(layout.nameAt, layout.nameAt + 10), (code) => (code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : " ")).join("").trim();

    const params = baseDx(operators, {
      algorithm: (layout.algorithm & 0x1f) + 1,
      feedback: layout.feedback,
      oscSync: layout.oscSync,
      pitchEnvelope: { rates: quad(layout.pitchAt), levels: quad(layout.pitchAt + 4) },
      lfo: {
        rate: value(layout.lfoAt, 99),
        delay: value(layout.lfoAt + 1, 99),
        pitchDepth: value(layout.lfoAt + 2, 99),
        ampDepth: value(layout.lfoAt + 3, 99),
        sync: layout.lfoSync,
        waveform: Math.min(layout.waveform, 5),
        pitchSensitivity: layout.pitchSensitivity,
      },
      transpose: value(layout.transposeAt, 48) - 24,
    });

    return { name, params };
  }

  private static operator(fields: DxSysexOperatorFields): DxOperatorParams
  {
    const clamp99 = (value: number): number => Math.min(value, 99);
    const [r1, r2, r3, r4] = fields.rates;
    const [l1, l2, l3, l4] = fields.levels;

    return dxOp(Math.min(fields.coarse, 31), clamp99(fields.level), [clamp99(r1), clamp99(r2), clamp99(r3), clamp99(r4)], [clamp99(l1), clamp99(l2), clamp99(l3), clamp99(l4)], {
      fixed: fields.fixed,
      fine: clamp99(fields.fine),
      detune: Math.min(fields.detune, 14) - 7,
      velocitySensitivity: fields.velocitySensitivity,
      ampModSensitivity: fields.ampModSensitivity,
      rateScaling: fields.rateScaling,
      breakPoint: clamp99(fields.breakPoint),
      leftDepth: clamp99(fields.leftDepth),
      rightDepth: clamp99(fields.rightDepth),
      leftCurve: fields.leftCurve,
      rightCurve: fields.rightCurve,
    });
  }
}
