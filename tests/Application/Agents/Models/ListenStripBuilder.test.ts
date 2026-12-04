import { describe, expect, it } from "vitest";

import { ListenStripBuilder } from "@/Application/Agents/Models/ListenStripBuilder";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import type { ListenAnalysisResult } from "@/Application/Ports/Interfaces/AnalysisPort";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const SCORE = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C | F | G | C
track pad sound=synth/warm-pad role=pad
track lead sound=synth/saw-lead role=lead
pad A chord voicing=spread "1 . . . 1 . . ."
lead A notes "c4:1/1 e4:1/1 g4:1/1 c5:1/1"
`;

const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP8z8Dwn4EIwDiqEAAyIQb9wJ0l4QAAAABJRU5ErkJggg==";

function fixture()
{
  const score = ScoreParser.parse({ text: SCORE });
  const performed = ExpansionEngine.expand(score);
  const plan = RenderPlanCompiler.compile({ score, performed, dependencies: [] }).plan;
  const framesAt = TempoMapBuilder.build(score, performed).framesAt;

  const analysis: ListenAnalysisResult = {
    method: "analysis-v1",
    frames: 48_000 * 8,
    spectrogramPngBase64: PNG_BASE64,
    spectrogramWidth: 1_024,
    spectrogramHeight: 256,
    waveform: Array.from({ length: 1_024 }, (_, index) => (index % 2 === 0 ? -0.4 : 0.4)),
    metrics: {},
  };

  return { score, performed, plan, framesAt, analysis };
}

describe("ListenStripBuilder", () => {
  it("builds a deterministic strip with roll, labels, waveform and spectrogram", () => {
    const { score, performed, plan, framesAt, analysis } = fixture();

    const input = {
      revision: "abc123",
      planHash: plan.hash,
      label: "A",
      fromFrame: 0,
      toFrame: 48_000 * 8,
      plan,
      performed,
      score,
      analysis,
      tracks: null,
      view: "strip" as const,
      width: 1_024,
      height: 384,
      framesAt,
    };

    const first = ListenStripBuilder.build(input);
    const second = ListenStripBuilder.build(input);

    expect(first).toBe(second);
    expect(first).toContain(`viewBox="0 0 1024 384"`);
    expect(first).toContain("data:image/png;base64,");
    expect(first).toContain(">A<");
    expect(first).toContain(">C<");
    expect(first).toContain("<rect");
    expect(first).toContain("<polyline");
    expect(first).not.toContain("<script");
  });

  it("uses the same layout for before/after renders so they stay pixel-comparable", () => {
    const { score, performed, plan, framesAt, analysis } = fixture();

    const base = {
      revision: "abc123",
      planHash: plan.hash,
      label: "A",
      fromFrame: 0,
      toFrame: 48_000 * 8,
      score,
      performed,
      analysis,
      tracks: null,
      width: 1_024,
      height: 384,
      framesAt,
    };

    const before = ListenStripBuilder.build({ ...base, plan, view: "strip" });
    const after = ListenStripBuilder.build({ ...base, plan: { ...plan, hash: "other" }, view: "strip" });

    expect(before.slice(0, before.indexOf("listen"))).toBe(after.slice(0, after.indexOf("listen")));
    expect(before).toContain(`viewBox="0 0 1024 384"`);
    expect(after).toContain(`viewBox="0 0 1024 384"`);
  });

  it("honors single views and solo track sets", () => {
    const { score, performed, plan, framesAt, analysis } = fixture();

    const input = {
      revision: "abc123",
      planHash: plan.hash,
      label: "A",
      fromFrame: 0,
      toFrame: 48_000 * 8,
      plan,
      performed,
      score,
      analysis,
      tracks: ["lead"],
      view: "spectrogram" as const,
      width: 1_024,
      height: 384,
      framesAt,
    };

    const svg = ListenStripBuilder.build(input);

    expect(svg).toContain("data:image/png;base64,");
    expect(svg).not.toContain("<polyline");
  });

  it("places each chord symbol under its own bar", () => {
    const { score, performed, plan, framesAt, analysis } = fixture();

    const svg = ListenStripBuilder.build({
      revision: "abc123",
      planHash: plan.hash,
      label: "A",
      fromFrame: 0,
      toFrame: 48_000 * 8,
      plan,
      performed,
      score,
      analysis,
      tracks: null,
      view: "strip" as const,
      width: 1_024,
      height: 384,
      framesAt,
    });

    const symbols = [...svg.matchAll(/<text x="([\d.]+)" y="[\d.]+" font-family="Noto Sans" font-size="10" fill="#8f93a3">(C|F|G)<\/text>/gu)].map((match) => ({
      x: Number(match[1]),
      symbol: match[2],
    }));

    expect(symbols.map((entry) => entry.symbol)).toEqual(["C", "F", "G", "C"]);

    const gaps = symbols.slice(1).map((entry, index) => entry.x - symbols[index]!.x);

    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
  });
});
