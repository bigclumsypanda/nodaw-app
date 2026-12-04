import fs from "node:fs";
import path from "node:path";

import { SectionBackingStems } from "@/Application/Agents/Models/SectionBackingStems";
import { SongVocalMap } from "@/Application/Agents/Models/SongVocalMap";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import { TakeClipRequests } from "@/Application/Audio/Models/TakeClipRequests";
import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type { MusicAnalysisStatus } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import { TakeClipStore } from "@/Application/Projects/Takes/Models/TakeClipStore";
import { WorkspaceFileReader } from "@/Application/Projects/Workspace/Models/WorkspaceFileReader";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { TakeReading } from "@/Domain/Music/Takes/Models/TakeReading";
import { TakeSketchBuilder } from "@/Domain/Music/Takes/Models/TakeSketchBuilder";
import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";

import { FakeMusicAnalysisPort } from "../Fakes/FakeMusicAnalysisPort";
import { EVAL_TAKES, EVAL_VOCAL_TAKE } from "./Config/EvalTakesConfig";
import { EvalVocalTake } from "./EvalVocalTake";

export class EvalTakes
{
  static add(service: ProjectFileService): { readonly reader: WorkspaceFileReader; readonly clips: TakeClipStore }
  {
    const port = new FakeMusicAnalysisPort();

    const analyses = [
      ...EVAL_TAKES.map((take) => ({ name: take.name, analysis: JSON.parse(fs.readFileSync(path.join(__dirname, "Fixtures", take.fixture), "utf8")) as SongAnalysis })),
      { name: EVAL_VOCAL_TAKE, analysis: EvalVocalTake.analysis() },
    ];

    port.requestStatus = { state: "ready" };
    port.requestCleanVocals = (): Promise<MusicAnalysisStatus> => Promise.resolve({ state: "unavailable", message: "the vocal-separation pack is not installed" });

    for (const { analysis } of analyses) {
      port.analyses.set(analysis.sha256, analysis);
    }

    const added = WorkspaceFileEdits.add(
      service.get(),
      analyses.map(({ name, analysis }) => ({ name, mediaType: "audio/wav", sizeBytes: 1_000_000, sha256: analysis.sha256 })),
      new Date().toISOString(),
    );

    const blobs = { readWorkspaceFile: (): Promise<Uint8Array> => Promise.reject(new Error("eval takes have no bytes")) };

    service.update(added.project, "add takes", "files");

    const takes = new TakeAnalyses(service, port);
    const cards = new TakeCardReader(takes, service, blobs);
    const clips = new TakeClipStore({ files: service, takes, cards, port });

    takes.start();
    clips.start();

    return { reader: new WorkspaceFileReader(blobs, { takes: cards }), clips };
  }

  static keptVocal(score: string): { readonly problems: readonly string[] }
  {
    const parsed = ScoreParser.parse({ text: score });
    const fixture = EVAL_TAKES[1]!;
    const analysis = JSON.parse(fs.readFileSync(path.join(__dirname, "Fixtures", fixture.fixture), "utf8")) as SongAnalysis;
    const sketch = TakeSketchBuilder.build({ name: fixture.name, analysis, metadata: null });
    const choruses = sketch.sections.filter((section) => section.role === "chorus").map((section) => section.startBar);
    const take = parsed.takes.find((candidate) => candidate.file === "f2");
    const track = parsed.tracks.find((candidate) => candidate.take?.take === take?.name && candidate.take?.stem === "vocals");
    const clips = parsed.clips.filter((clip) => clip.kind === "audio" && clip.track === track?.name);
    const problems: string[] = [];

    if (take === undefined || track === undefined) {
      problems.push("no audio track plays takeB's vocals");
    }

    if (!clips.some((clip) => /chorus/iu.test(clip.section) && choruses.includes(Number(clip.params["from"])))) {
      problems.push(`no audio clip on a chorus takes takeB's chorus bars (${choruses.join(", ")}): ${clips.map((clip) => `${clip.section} from=${String(clip.params["from"])}`).join("; ")}`);
    }

    const tonic = MidiPitch.tonicPc(parsed.header.keyTonic) ?? 0;
    const expected = (((tonic - analysis.key.tonic) % 12) + 12) % 12;
    const nearest = expected > 6 ? expected - 12 : expected;

    for (const clip of clips.filter((candidate) => typeof candidate.params["semitones"] === "number" && candidate.params["semitones"] !== nearest)) {
      problems.push(`clip on ${clip.section} moves ${String(clip.params["semitones"])} semitones; the song's key asks for ${nearest}`);
    }

    return { problems };
  }

  static wholeVocal(score: string): { readonly problems: readonly string[] }
  {
    const parsed = ScoreParser.parse({ text: score });
    const fixture = EVAL_TAKES[1]!;
    const analysis = JSON.parse(fs.readFileSync(path.join(__dirname, "Fixtures", fixture.fixture), "utf8")) as SongAnalysis;
    const take = parsed.takes.find((candidate) => candidate.file === "f2");
    const track = parsed.tracks.find((candidate) => candidate.take?.take === take?.name && candidate.take?.stem === "vocals");
    const total = TakeReading.of(analysis, null).analysis.bars.length;
    const source = { sha256: "b".repeat(64), name: fixture.name, analysis, metadata: null, stems: { vocals: "v".repeat(64) }, clean: [] };
    const covered = new Set<number>();
    const problems: string[] = [];

    if (take === undefined || track?.take === null || track === undefined) {
      return { problems: ["no audio track plays takeB's vocals"] };
    }

    for (const clip of ExpansionEngine.expand(parsed).audio.filter((candidate) => candidate.track === track.name)) {
      const plan = TakeClipRequests.plan(source, track.take, clip);
      const from = Number(clip.params["from"]);

      if (plan === null || !plan.ok) {
        problems.push(`clip on ${clip.section}: ${plan?.ok === false ? plan.reason : "not planned"}`);
        continue;
      }

      problems.push(...plan.warnings.filter((warning) => warning.includes("stops after")).map((warning) => `clip on ${clip.section}: ${warning}`));

      for (let bar = from; bar < from + Number(clip.params["bars"]); bar += 1) {
        covered.add(bar);
      }
    }

    if (covered.size < total * 0.9) {
      problems.push(`the clips play ${covered.size} of takeB's ${total} bars`);
    }

    return { problems };
  }

  static async vocalFollow(score: string, stems: StemMeasurementStore | undefined): Promise<{ readonly problems: readonly string[]; readonly sections: readonly string[] }>
  {
    if (stems === undefined) {
      return { problems: ["the backing is measured by rendering: run with NODAW_EVAL_LISTEN=1"], sections: [] };
    }

    const parsed = ScoreParser.parse({ text: score });
    const take = parsed.takes.find((candidate) => candidate.file === "f3");
    const voices = parsed.tracks.filter((track) => track.take !== null && (track.take.stem === "vocals" || track.take.stem === "original"));

    if (take === undefined || !voices.some((track) => track.take?.take === take.name)) {
      return { problems: ["no audio track plays takeC's vocals"], sections: [] };
    }

    const source = { sha256: EvalVocalTake.SHA256, name: EVAL_VOCAL_TAKE, analysis: EvalVocalTake.analysis(), metadata: null, stems: { vocals: "v".repeat(64) }, clean: [] };
    const takes = { take: (fileId: string) => (fileId === "f3" ? source : null), prepared: () => undefined, failure: () => undefined };
    const performed = ExpansionEngine.expand(parsed);
    const plan = RenderPlanCompiler.compile({ score: parsed, performed, dependencies: [], takes }).plan;
    const bars = SongVocalMap.bars(performed, TempoMapBuilder.build(parsed, performed).framesAt);
    const counts = new Map<string, number>();

    for (const bar of bars) {
      counts.set(bar.section, (counts.get(bar.section) ?? 0) + 1);
    }

    const spans = [...counts.keys()].map((label) => ({ label, start: bars.find((bar) => bar.section === label)?.start ?? 0, end: bars.filter((bar) => bar.section === label).at(-1)?.end ?? 0 }));
    const items = SectionBackingStems.items(plan, new Set(voices.map((track) => track.name)), spans);

    await stems.measure([...items.values()].flat());

    const measured = SectionBackingStems.read(items, counts, stems);
    const level = (prefix: string): number[] => [...measured].filter(([label]) => label.startsWith(prefix)).map(([, section]) => section.lufs);
    const verses = level("verse");
    const choruses = level("chorus");
    const problems: string[] = [];

    if (measured.size < counts.size) {
      problems.push(`${counts.size - measured.size} sections could not be measured`);
    }

    if (verses.length === 0 || choruses.length === 0) {
      problems.push("the song has no verse and chorus sections to compare");
    } else if (Math.min(...choruses) < Math.max(...verses) + 1) {
      problems.push(`the quietest chorus backing (${Math.min(...choruses).toFixed(1)} LUFS) is not 1 dB over the loudest verse's (${Math.max(...verses).toFixed(1)} LUFS)`);
    }

    return { problems, sections: [...measured].map(([label, section]) => `${label}: ${section.lufs.toFixed(1)} LUFS, ${section.onsetsPerBar} onsets/bar`) };
  }
}
