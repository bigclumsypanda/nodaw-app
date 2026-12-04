import { describe, expect, it } from "vitest";

import { TakeBarGrid } from "@/Domain/Music/Takes/Models/TakeBarGrid";
import { TakeEnergyMapper } from "@/Domain/Music/Takes/Models/TakeEnergyMapper";
import { TakeSketchBuilder } from "@/Domain/Music/Takes/Models/TakeSketchBuilder";
import { SyntheticTake } from "@test/Takes/SyntheticTake";
import type { SyntheticSection } from "@test/Takes/Types/SyntheticSection";

const VERSE: SyntheticSection = {
  bars: 8,
  chords: ["9:min", "7:maj", "5:maj", "4:min"],
  timbre: 20,
  loudness: -17,
  vocalLoudness: -24,
  lyrics: "walking down the empty road at night",
  melody: [0, 2, 3, 2],
};

const CHORUS: SyntheticSection = {
  bars: 8,
  chords: ["5:maj", "0:maj", "7:maj", "9:min"],
  timbre: 60,
  loudness: -11,
  vocalLoudness: -14,
  lyrics: "look around you look beyond the light we found",
  melody: [7, 10, 12, 10],
};

const EDGE: SyntheticSection = { bars: 4, chords: ["9:min", "5:maj"], timbre: 90, loudness: -20, lyrics: null };

function take(): ReturnType<typeof SyntheticTake.analysis>
{
  return SyntheticTake.analysis({
    tempo: 120,
    tonic: 9,
    mode: "minor",
    sections: [EDGE, VERSE, CHORUS, { ...VERSE, lyrics: "every window holds a different light" }, { ...CHORUS, melody: [19, 22, 24, 22] }, EDGE],
  });
}

describe("TakeEnergyMapper", () => {
  it("puts a belted chorus at the peak and a quiet verse low", () => {
    const analysis = take();
    const sketch = TakeSketchBuilder.build({ name: "take.mp3", analysis, metadata: null });
    const map = TakeEnergyMapper.map(analysis, new TakeBarGrid(analysis), sketch.sections);
    const tiers = map.sections.map((entry) => `${entry.section.role}:${entry.energy.tier}`);

    expect(tiers).toEqual(["intro:low", "verse:low", "chorus:peak", "verse:low", "chorus:peak", "outro:low"]);
    expect(map.sections[2]?.energy.vocalDb).toBeGreaterThan(3);
    expect(map.voice?.peak.pitch).toBe(69 + 24);
    expect(map.bars).toHaveLength(analysis.bars.length);
  });

  it("writes the energy lines, both curves, the singer's range and the higher last chorus's melody into the card", () => {
    const sketch = TakeSketchBuilder.build({ name: "take.mp3", analysis: take(), metadata: null });
    const energy = sketch.card.split("\n").filter((line) => line.startsWith("Energy: "));

    expect(energy).toHaveLength(6);

    expect(energy[2]).toMatch(
      /^Energy: chorus \(13–20\) peak — .*voice high in its range \(\+[\d.]+ st\) · band \+[\d.]+ dB · voice \+[\d.]+ dB, sung 8\/8 bars · E5–A5 \(10th–90th percentile\), median /u,
    );

    expect(energy[4]).toMatch(/^Energy: chorus#2 \(29–36\) peak .* highest held A6 in bar 2\d/u);
    expect(sketch.card).toMatch(/\nIntensity per bar \(its tier: ▁▂ low · ▃▄ mid · ▅▆ high · ▇█ peak\): intro 1 [▁▂]{4} \| verse 5 [▁▂]{8} \| chorus 13 [▇█]{8} /u);
    expect(sketch.card).toMatch(/\nVoice height per bar .*: intro 1 ···· \| verse 5 [▁-█]{8}/u);
    expect(sketch.card).toContain("\nVocal: ");
    expect(sketch.details.map((detail) => detail.section)).toContain("chorus#2");
    expect(sketch.details.find((detail) => detail.section === "chorus#2")?.text).toContain("sung 12 semitones higher than the first chorus");
  });

  it("keeps a long take's card whole: every occurrence's energy moves to a part of its own that the index names", () => {
    const sections = Array.from({ length: 40 }, (_, index) => (index % 2 === 0 ? { ...VERSE, bars: 4 } : { ...CHORUS, bars: 4 }));
    const sketch = TakeSketchBuilder.build({ name: "long.mp3", analysis: SyntheticTake.analysis({ tempo: 120, tonic: 9, mode: "minor", sections }), metadata: null });
    const card = sketch.parts[0] ?? "";
    const energy = sketch.parts.filter((part) => part.startsWith("Energy per section occurrence") || part.startsWith("Energy, continued:")).join("\n");

    expect(card.length).toBeLessThanOrEqual(8000);
    expect(card).toContain("\nIntensity per bar");
    expect(card).toContain("\nVocal: ");
    expect(card).toContain("\nConfidence: ");
    expect(card).toMatch(/\nMore: parts? 2(–\d+)? = every section occurrence's energy, /u);
    expect(card).toMatch(/\nEnergy per section \(tiers .*\): verse low\/low\/.* — every occurrence's line: parts? 2/u);
    expect(energy.split("\n").filter((line) => line.startsWith("Energy: "))).toHaveLength(40);
  });

  it("keeps every bar of a 20-minute take's curves, over as many lines and parts as they need", () => {
    const sections = Array.from({ length: 225 }, (_, index) => (index % 2 === 0 ? { ...VERSE, bars: 4 } : { ...CHORUS, bars: 4 }));
    const sketch = TakeSketchBuilder.build({ name: "long.mp3", analysis: SyntheticTake.analysis({ tempo: 180, tonic: 9, mode: "minor", sections }), metadata: null });
    const lines = sketch.parts.flatMap((part) => part.split("\n"));

    const blocks = (title: string): number =>
      lines.filter((line) => line.startsWith(title)).reduce((sum, line) => sum + (line.replace(/^[^(]*\([^)]*\)(, bars \d+–\d+)?: /u, "").match(/[▁-█·?]/gu)?.length ?? 0), 0);

    expect(sketch.parts.every((part) => part.length <= 8000)).toBe(true);
    expect(blocks("Intensity per bar")).toBe(900);
    expect(blocks("Voice height per bar")).toBe(900);
    expect(lines.some((line) => /bars 897–900: \S+ 897 /u.test(line))).toBe(true);
    expect(lines.some((line) => (line.startsWith("Intensity") || line.startsWith("Voice height")) && line.endsWith("…"))).toBe(false);
  });
});
