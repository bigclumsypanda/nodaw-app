import { describe, expect, it } from "vitest";

import { InstrumentRecognizer } from "@/Application/Instruments/Models/InstrumentRecognizer";

describe("InstrumentRecognizer", () => {
  it.each(
    [
      [["1st Violins Legato", "orchestra,strings"], "violin"],
      [["Horn Solo Sustain", "brass"], "french-horn"],
      [["Horns KS", "brass"], "brass-section"],
      [["Bass Trombone Solo KS", "brass"], "trombone"],
      [["Basses KS", "sonatina,orchestra,strings"], "double-bass"],
      [["01_arco_modwheel", "arco,meatbass,karoryfer"], "upright-bass"],
      [["Swell - Oboe 8ft", "organ"], "organ"],
      [["SalamanderGrandPiano-V3+20200602", "salamander,grand"], "grand-piano"],
      [["MTG Tenor Sax"], "saxophone"],
      [["Mixed Chorus"], "choir"],
      [["synth/ladder-bass"], "synth-bass"],
      [["Warm Lead"], "synth-lead"],
      [["TR808 Kit"], "drum-machine"],
      [["Hammond Organ"], "electric-organ"],
      [["Steel Drums"], "steelpan"],
    ] as const,
  )("reads %j as %s", (texts, instrument) => {
    expect(InstrumentRecognizer.of({ texts })).toBe(instrument);
  });

  it("reads a kit as a kit unless its own name names one drum", () => {
    expect(InstrumentRecognizer.of({ texts: ["Close Room", "naked,drums,kick"], kit: true })).toBe("drum-kit");
    expect(InstrumentRecognizer.of({ texts: ["Hats", "naked,drums,kick"], kit: true })).toBe("cymbal");
  });

  it("falls back to the role's instrument, then a synth", () => {
    expect(InstrumentRecognizer.of({ texts: ["aerial-sweep"], role: "pad" })).toBe("pad");
    expect(InstrumentRecognizer.of({ texts: ["cloud"], role: "unknown" })).toBe("synth");
  });
});
