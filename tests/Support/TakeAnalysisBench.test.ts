import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { TakeAnalysis } from "@/Domain/Music/Takes/Interfaces/TakeAnalysis";
import { TakeSketchBuilder } from "@/Domain/Music/Takes/Models/TakeSketchBuilder";

import { REFERENCE_SONG_DIRECTORY } from "./Bench/Config/ReferenceSongBenchConfig";
import { ReferenceSongBench } from "./Bench/ReferenceSongBench";
import { TakeBenchReport } from "./Bench/Takes/TakeBenchReport";
import { TakeBenchScorer } from "./Bench/Takes/TakeBenchScorer";
import { TakeBenchTruth } from "./Bench/Takes/TakeBenchTruth";

const output = process.env["NODAW_TAKES_OUT"] ?? "";

describe.skipIf(output === "")("take analysis benchmark", () => {
  it("scores the analyzed reference renders", () => {
    const analyses = path.join(output, "analyses");
    const saved = fs.readdirSync(analyses).filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -".json".length));
    const sources = new Map(ReferenceSongBench.sources(REFERENCE_SONG_DIRECTORY, saved).map((source) => [source.name, source.text]));
    const songs = saved.filter((song) => sources.has(song)).sort();
    const sketches = path.join(output, "sketches");

    fs.mkdirSync(sketches, { recursive: true });

    const results = songs.map((song) => {
      const analysis = JSON.parse(fs.readFileSync(path.join(analyses, `${song}.json`), "utf8")) as TakeAnalysis;
      const sketch = TakeSketchBuilder.build({ name: `${song}.wav`, analysis, metadata: null });

      fs.writeFileSync(path.join(sketches, `${song}.nds`), `${sketch.score}\n`);
      fs.writeFileSync(path.join(sketches, `${song}.card.md`), `${sketch.card}\n`);

      return TakeBenchScorer.score(song, new TakeBenchTruth(sources.get(song) ?? ""), analysis, sketch);
    });

    fs.writeFileSync(path.join(output, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
    fs.writeFileSync(path.join(output, "report.md"), TakeBenchReport.markdown(process.env["NODAW_TAKES_LABEL"] ?? path.basename(output), results));
    expect(results.length).toBe(songs.length);
  });
});
