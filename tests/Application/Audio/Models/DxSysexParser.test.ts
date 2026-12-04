import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { DxSysexParser } from "@/Application/Audio/Models/DxSysexParser";
import type { DxParams } from "@/Application/Audio/Types/DxParams";
import { DxSysexFixture } from "@test/Fakes/DxSysexFixture";

function preset(id: string): DxParams
{
  const found = SoundPresetCatalog.presets.find((entry) => entry.id === id);

  if (found?.instrument.kind !== "dx") {
    throw new Error(`no six-operator preset ${id}`);
  }

  return found.instrument.params as DxParams;
}

function problem(bytes: Uint8Array): string
{
  const parsed = DxSysexParser.parse(bytes);

  return parsed.ok ? "" : parsed.error;
}

describe("DxSysexParser", () => {
  it("imports every voice of a 32-voice bank with its name and voice data", () => {
    const voices = [{ name: "TINE", params: preset("fm/tine-keys") }, { name: "BRASS 2", params: preset("fm/brass-horn") }];
    const parsed = DxSysexParser.parse(DxSysexFixture.bank(voices));

    expect(parsed.ok).toBe(true);

    if (!parsed.ok) {
      return;
    }

    expect(parsed.voices).toHaveLength(32);
    expect(parsed.voices[0]).toEqual({ name: "TINE", params: { ...voices[0]?.params, voices: 8, level: 0.85 } });
    expect(parsed.voices[1]?.name).toBe("BRASS 2");
    expect(parsed.voices[1]?.params.operators).toEqual(voices[1]?.params.operators);
    expect(parsed.voices[1]?.params.pitchEnvelope).toEqual(voices[1]?.params.pitchEnvelope);
    expect(parsed.voices[1]?.params.lfo).toEqual(voices[1]?.params.lfo);
  });

  it("imports a single-voice dump", () => {
    const params = preset("fm/marimba");
    const parsed = DxSysexParser.parse(DxSysexFixture.single("WOOD", params));

    expect(parsed.ok && parsed.voices.length === 1 ? parsed.voices[0] : null).toEqual({ name: "WOOD", params: { ...params, voices: 8, level: 0.85 } });
  });

  it("refuses malformed dumps with the reason", () => {
    const bank = DxSysexFixture.bank([{ name: "X", params: preset("fm/bass") }]);
    const badChecksum = bank.slice();
    const badHeader = bank.slice();
    const highBit = bank.slice();

    badChecksum[4102] = ((badChecksum[4102] ?? 0) + 1) & 0x7f;
    badHeader[1] = 0x41;
    highBit[100] = 0x80;

    expect(problem(bank.subarray(0, 4000))).toContain("4000 bytes");
    expect(problem(badChecksum)).toContain("checksum");
    expect(problem(badHeader)).toContain("header");
    expect(problem(highBit)).toContain("7 bits");
  });
});
