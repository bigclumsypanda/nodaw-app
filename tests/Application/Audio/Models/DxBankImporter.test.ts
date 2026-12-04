import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { DxBankImporter } from "@/Application/Audio/Models/DxBankImporter";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { DxParams } from "@/Application/Audio/Types/DxParams";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { DxSysexFixture } from "@test/Fakes/DxSysexFixture";

const TINE = SoundPresetCatalog.presets.find((preset) => preset.id === "fm/tine-keys")?.instrument.params as DxParams;

describe("DxBankImporter", () => {
  it("turns every voice of a bank into a named project sound a track can play", () => {
    const imported = DxBankImporter.sounds("My Bank!", DxSysexFixture.bank([{ name: "E.PIANO 1", params: TINE }, { name: "", params: TINE }]));

    expect(imported.ok).toBe(true);

    if (!imported.ok) {
      return;
    }

    expect(imported.sounds).toHaveLength(32);
    expect(imported.sounds.slice(0, 2).map((sound) => sound.name)).toEqual(["my-bank-01-e-piano-1", "my-bank-02"]);

    const text = 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:2\nchords A: C | F\ntrack keys sound=sfx/my-bank-01-e-piano-1 role=keys\nkeys A notes "c4:1/2 e4:1/2"\n';
    const score = ScoreParser.parse({ text });
    const sounds = new Map(imported.sounds.map((sound) => [sound.name, sound.text]));
    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], sounds });
    const instrument = compiled.plan.tracks.find((track) => track.id === "keys")?.instrument;

    expect(instrument?.kind).toBe("dx");
    expect((instrument?.params as DxParams).operators).toEqual(TINE.operators);
    expect(compiled.warnings.filter((warning) => warning.kind === "soundSubstitution")).toEqual([]);
  });

  it("refuses a damaged file", () => {
    expect(DxBankImporter.sounds("x", new Uint8Array([0xf0, 0x43, 0xf7]))).toMatchObject({ ok: false });
  });
});
