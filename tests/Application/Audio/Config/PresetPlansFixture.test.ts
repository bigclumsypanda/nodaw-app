import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ROLE_GAIN_STAGING } from "@/Application/Audio/Config/AudioPlanConfig";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const FIXTURE = path.resolve(__dirname, "preset-plans.fixture.json");

function presetPlan(presetId: string, role: string): RenderPlan
{
  const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack t sound=${presetId} role=${role}\nt A line "1"\nmaster automix=off tone=off mono=off clip=off\n`;
  const score = ScoreParser.parse({ text });
  const performed = ExpansionEngine.expand(score);
  const plan = RenderPlanCompiler.compile({ score, performed, dependencies: [] }).plan;
  const pitch = role === "drums" ? 36 : 60;

  plan.events = [
    {
      frame: 0,
      kind: { kind: "noteOn", track: "t", id: 1, pitch, velocity: 100, articulation: null, glide: false },
    },
    {
      frame: 48_000,
      kind: { kind: "noteOff", track: "t", id: 1, pitch },
    },
  ];

  return plan;
}

describe("preset level fixture", () => {
  it("matches the curated catalog (regenerate with UPDATE_PRESET_FIXTURE=1)", () => {
    const expected = {
      roles: Object.fromEntries(Object.entries(ROLE_GAIN_STAGING).map(([role, staging]) => [role, { targetLufs: staging.targetLufs, spreadLu: staging.spreadLu, peakWindowDb: staging.peakWindowDb }])),
      presets: SoundPresetCatalog.presets.filter((preset) => preset.requires === undefined && !preset.id.startsWith("sfx/")).map((preset) => ({
        id: preset.id,
        role: preset.roles[0] ?? "pad",
        plan: presetPlan(preset.id, preset.roles[0] ?? "pad"),
        ...(preset.playableRange === undefined ? {} : { playableRange: preset.playableRange }),
      })),
    };

    if (process.env["UPDATE_PRESET_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`, "utf8");
    }

    const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof expected;

    expect(fixture.roles).toEqual(expected.roles);
    expect(fixture.presets.map((entry) => entry.id)).toEqual(expected.presets.map((entry) => entry.id));

    for (const [index, entry] of fixture.presets.entries()) {
      expect(entry.plan, entry.id).toEqual(expected.presets[index]?.plan);
    }
  });
});
