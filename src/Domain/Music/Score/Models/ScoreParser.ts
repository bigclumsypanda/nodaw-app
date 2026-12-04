import { SCORE_LIMITS } from "../../Score/Config/ScoreLimits";
import { SCORE_GEN_VERSION } from "../../Score/Config/ScoreVersions";
import type { ParseScoreInput } from "../../Score/Interfaces/ParseScoreInput";
import { ClipLineParser } from "../../Score/Models/ClipLineParser";
import { ScoreAutomationChecks } from "../../Score/Models/ScoreAutomationChecks";
import { ScoreAutomationParser } from "../../Score/Models/ScoreAutomationParser";
import { ScoreContentParser } from "../../Score/Models/ScoreContentParser";
import { ScoreControlParser } from "../../Score/Models/ScoreControlParser";
import { ScoreFxParser } from "../../Score/Models/ScoreFxParser";
import { ScoreGearParser } from "../../Score/Models/ScoreGearParser";
import { ScoreHeaderParser } from "../../Score/Models/ScoreHeaderParser";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import { ScorePluginParser } from "../../Score/Models/ScorePluginParser";
import { ScoreReferenceParser } from "../../Score/Models/ScoreReferenceParser";
import { ScoreTakeParser } from "../../Score/Models/ScoreTakeParser";
import { ScratchTrackRules } from "../../Score/Models/ScratchTrackRules";
import type {
  AutomationDef,
  ChordsLine,
  ClipLine,
  FormEntry,
  FxChainDef,
  GearDef,
  ImpliedClip,
  LayerDef,
  MacroDef,
  MixEntry,
  PatchDef,
  PluginDef,
  ReferenceDef,
  Score,
  ScoreDiagnostic,
  SectionDef,
  SongHeader,
  TakeDef,
  TrackDef,
} from "../../Score/Types/ScoreAst";

export class ScoreParser
{
  static parse(input: ParseScoreInput): Score
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const text = input.text;

    if (text.length > SCORE_LIMITS.maxInputChars) {
      diagnostics.push(
        ScoreLineReader.fail(1, 1, "limit-exceeded", "Score text exceeds the input size limit.", `Split the song or shorten patterns; the limit is ${SCORE_LIMITS.maxInputChars} characters.`),
      );

      return ScoreParser.emptyScore(diagnostics);
    }

    const form: FormEntry[] = [];
    const sections: SectionDef[] = [];
    const chords: ChordsLine[] = [];
    const tracks: TrackDef[] = [];
    const layers: LayerDef[] = [];
    const patches: PatchDef[] = [];
    const plugins: PluginDef[] = [];
    const gear: GearDef[] = [];
    const takes: TakeDef[] = [];
    const references: ReferenceDef[] = [];
    const clips: ClipLine[] = [];
    const implied: ImpliedClip[] = [];
    const macros: MacroDef[] = [];
    const mix: MixEntry[] = [];
    const automation: AutomationDef[] = [];
    const effects: FxChainDef[] = [];
    let master: Record<string, string> = {};
    let header: SongHeader = { tempo: 120, keyTonic: "C", keyMode: "ionian", meterNum: 4, meterDen: 4, swing: 0, seed: 1, gen: SCORE_GEN_VERSION, feel: null, feelAmount: null, line: 0 };
    let sawSong = false;

    const lines = text.split("\n");

    for (let index = 0; index < lines.length; index += 1) {
      const lineNo = index + 1;
      const raw = lines[index] ?? "";
      const stripped = ScoreLineReader.stripComment(raw).trim();

      if (stripped === "") {
        continue;
      }

      const head = ScoreLineReader.headWord(stripped);

      if (head === "song") {
        sawSong = true;
        header = ScoreHeaderParser.parseSong(stripped, lineNo, diagnostics);
        continue;
      }

      if (head === "form") {
        ScoreHeaderParser.parseForm(stripped, lineNo, form, diagnostics);
        continue;
      }

      if (head === "section") {
        ScoreHeaderParser.parseSection(stripped, lineNo, sections, diagnostics);
        continue;
      }

      if (head === "chords") {
        ScoreContentParser.parseChords(stripped, lineNo, chords, diagnostics);
        continue;
      }

      if (head === "track") {
        ScoreContentParser.parseTrack(stripped, lineNo, tracks, diagnostics);
        continue;
      }

      if (head === "layer") {
        ScoreContentParser.parseLayer(stripped, lineNo, layers, diagnostics);
        continue;
      }

      if (head === "patch") {
        ScoreContentParser.parsePatch(stripped, lineNo, patches, diagnostics);
        continue;
      }

      if (head === "plugin") {
        ScorePluginParser.parse(stripped, lineNo, plugins, diagnostics);
        continue;
      }

      if (head === "amp" || head === "cab") {
        ScoreGearParser.parse(stripped, lineNo, gear, diagnostics);
        continue;
      }

      if (head === "take") {
        ScoreTakeParser.parse(stripped, lineNo, takes, diagnostics);
        continue;
      }

      if (head === "reference") {
        ScoreReferenceParser.parse(stripped, lineNo, references, diagnostics);
        continue;
      }

      if (head === "macro") {
        ScoreControlParser.parseMacro(stripped, lineNo, macros, diagnostics);
        continue;
      }

      if (head === "mix") {
        ScoreControlParser.parseMix(stripped, lineNo, mix, diagnostics);
        continue;
      }

      if (head === "auto") {
        ScoreAutomationParser.parse(stripped, lineNo, automation, diagnostics);
        continue;
      }

      if (head === "fx" && ScoreFxParser.claims(stripped)) {
        ScoreFxParser.parse(stripped, lineNo, effects, diagnostics);
        continue;
      }

      if (head === "master") {
        master = ScoreControlParser.parseMaster(stripped, lineNo, diagnostics);
        continue;
      }

      ClipLineParser.parseClip(stripped, lineNo, clips, implied, diagnostics);
    }

    if (!sawSong) {
      diagnostics.push(ScoreLineReader.fail(1, 1, "syntax", "Missing `song` header line.", "Start the score with e.g. `song tempo=92 key=D:dorian meter=4/4 swing=0.12 seed=7 gen=1`."));
    }

    ScoreHeaderParser.assignOccurrences(form);
    ClipLineParser.resolveImpliedKinds(implied, tracks, layers, clips, diagnostics);
    ScratchTrackRules.check(tracks, layers, clips, diagnostics);
    ClipLineParser.checkReservedPitch(clips, diagnostics);
    ScoreTakeParser.check({ takes, tracks, layers, clips }, diagnostics);
    ScoreGearParser.check(gear, tracks, diagnostics);
    ScoreFxParser.check(effects, tracks, layers, diagnostics);
    ScoreAutomationChecks.check(automation, effects, macros, diagnostics);

    return { header, form, sections, chords, tracks, layers, patches, plugins, gear, takes, references, clips, macros, mix, automation, effects, master, diagnostics };
  }

  private static emptyScore(diagnostics: ScoreDiagnostic[]): Score
  {
    return {
      header: { tempo: 120, keyTonic: "C", keyMode: "ionian", meterNum: 4, meterDen: 4, swing: 0, seed: 1, gen: SCORE_GEN_VERSION, feel: null, feelAmount: null, line: 0 },
      form: [],
      sections: [],
      chords: [],
      tracks: [],
      layers: [],
      patches: [],
      plugins: [],
      gear: [],
      takes: [],
      references: [],
      clips: [],
      macros: [],
      mix: [],
      automation: [],
      effects: [],
      master: {},
      diagnostics,
    };
  }
}
