import { describe, expect, it } from "vitest";

import { DISTORTION_PROMPT } from "@/Application/Agents/Config/ListenPerceptionConfig";
import { ListenPerception } from "@/Application/Agents/Models/ListenPerception";

function native(quality: number, enjoyment: number, warm: number, distortion: number): unknown
{
  return {
    status: "ok",
    aesthetics: { quality, enjoyment, complexity: 5, usefulness: 7 },
    similarity: [{ text: "warm lo-fi", score: warm }, { text: "bright EDM", score: 0.12 }, { text: DISTORTION_PROMPT, score: distortion }],
    model: { modelId: "perception-models/scores" },
  };
}

describe("ListenPerception", () => {
  it("scores the caller's texts plus the distortion contrast, once each", () => {
    expect(ListenPerception.texts([" warm lo-fi ", "warm lo-fi", ""])).toEqual(["warm lo-fi", DISTORTION_PROMPT]);
  });

  it("reports quality and matches, then the change against the previous render of the range", () => {
    const first = ListenPerception.read(native(5.4, 6.0, 0.30, 0.10), "plan-a");
    const second = ListenPerception.read(native(6.1, 6.05, 0.41, 0.30), "plan-b");

    if (!first.ok || !second.ok) {
      throw new Error("expected readings");
    }

    const initial = ListenPerception.report(first.reading, null);
    const changed = ListenPerception.report(second.reading, first.reading);

    expect(initial.summary).toContain("production quality 5.4");
    expect(changed.summary).toContain("production quality 6.1 (previous render 5.4)");
    expect(changed.summary).toContain("enjoyment 6.0 (unchanged)");
    expect(changed.summary).toContain('matches "warm lo-fi" 0.41 vs "bright EDM" 0.12');
    expect(changed.summary).toContain("more distorted");
    expect(changed.block["matches"]).toEqual([{ text: "warm lo-fi", score: 0.41, change: 0.11 }, { text: "bright EDM", score: 0.12, change: 0 }]);
  });

  it("does not compare a render with itself and says why scores are missing", () => {
    const reading = ListenPerception.read(native(6, 6, 0.3, 0.1), "plan-a");

    if (!reading.ok) {
      throw new Error("expected a reading");
    }

    expect(ListenPerception.report(reading.reading, reading.reading).block["previous"]).toBeNull();
    expect(ListenPerception.read({ status: "unavailable", reason: "no perception model pack is installed" }, "plan-a")).toEqual({ ok: false, reason: "no perception model pack is installed" });
  });
});
