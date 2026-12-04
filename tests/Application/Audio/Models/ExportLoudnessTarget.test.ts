import { describe, expect, it } from "vitest";

import { ExportLoudnessTarget } from "@/Application/Audio/Models/ExportLoudnessTarget";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function parsedScore(text: string): ReturnType<typeof ScoreParser.parse>
{
  return ScoreParser.parse({ text });
}

describe("ExportLoudnessTarget", () => {
  it("calibrates to the selected preset when the score declares no loudness", () => {
    const score = parsedScore(EXAMPLE_SCORE);

    expect(ExportLoudnessTarget.hasManualLoudness(score)).toBe(false);
    expect(ExportLoudnessTarget.loudnessTargetLufs(score, null)).toBe(-14);
    expect(ExportLoudnessTarget.loudnessTargetLufs(score, "game")).toBe(-18);
    expect(ExportLoudnessTarget.loudnessTargetLufs(score, "unknown")).toBe(-14);
  });

  it("keeps a manual master loudness and skips calibration", () => {
    const score = parsedScore(EXAMPLE_SCORE.replace("master target=streaming", "master target=streaming loudness=-2.5"));

    expect(ExportLoudnessTarget.hasManualLoudness(score)).toBe(true);
    expect(ExportLoudnessTarget.loudnessTargetLufs(score, "streaming")).toBeUndefined();
  });

  it("ignores a malformed loudness declaration like the compiler does", () => {
    const score = parsedScore(EXAMPLE_SCORE.replace("master target=streaming", "master target=streaming loudness=loud"));

    expect(ExportLoudnessTarget.hasManualLoudness(score)).toBe(false);
    expect(ExportLoudnessTarget.loudnessTargetLufs(score, "streaming")).toBe(-14);
  });
});
