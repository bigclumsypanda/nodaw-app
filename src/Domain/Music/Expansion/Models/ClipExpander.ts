import { ArpClipExpander } from "../../Expansion/Models/ArpClipExpander";
import { BassIdiomExpander } from "../../Expansion/Models/BassIdiomExpander";
import { ChordClipExpander } from "../../Expansion/Models/ChordClipExpander";
import { DrumClipExpander } from "../../Expansion/Models/DrumClipExpander";
import { ExplicitClipExpander } from "../../Expansion/Models/ExplicitClipExpander";
import { GuitarPickExpander } from "../../Expansion/Models/GuitarPickExpander";
import { GuitarStrumExpander } from "../../Expansion/Models/GuitarStrumExpander";
import { MelodicClipExpander } from "../../Expansion/Models/MelodicClipExpander";
import { PhrasingPass } from "../../Expansion/Models/PhrasingPass";
import { PianoClipExpander } from "../../Expansion/Models/PianoClipExpander";
import type { ClipExpandInput, ClipExpandOutput } from "../../Expansion/Types/ClipExpansion";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { CHORD_STYLES } from "../Config/IdiomData";
import { ARTICULATION_NAMES } from "../Config/PlayingTechniques";

export class ClipExpander
{
  static expand(input: ClipExpandInput): ClipExpandOutput
  {
    const output = ClipExpander.dispatch(input);
    const technique = input.clip.params["articulation"];

    if (typeof technique !== "string" || input.clip.kind === "drums") {
      return PhrasingPass.apply(input, output);
    }

    const notes = output.notes.map((note) => (note.technique === undefined ? { ...note, technique } : note));
    const diagnostics = ARTICULATION_NAMES.includes(technique) ? output.diagnostics : [...output.diagnostics, ClipExpander.unknownTechnique(input, technique)];

    return PhrasingPass.apply(input, { ...output, notes, diagnostics });
  }

  private static chordStyle(input: ClipExpandInput, style: string | number | boolean | undefined): ClipExpandOutput
  {
    if (style === "strum") {
      return GuitarStrumExpander.expand(input);
    }

    if (style === "pick") {
      return GuitarPickExpander.expand(input);
    }

    if (style === "piano") {
      return PianoClipExpander.expand(input);
    }

    const output = ChordClipExpander.expand(input);

    if (style === undefined) {
      return output;
    }

    const unknown: ScoreDiagnostic = {
      line: input.clip.line,
      column: 1,
      code: "syntax",
      message: `Unknown chord style \`${String(style)}\`; the clip plays block chords.`,
      hint: `Use style=${CHORD_STYLES.join("|")}, or leave it out for block chords.`,
    };

    return { ...output, diagnostics: [...output.diagnostics, unknown] };
  }

  private static unknownTechnique(input: ClipExpandInput, technique: string): ScoreDiagnostic
  {
    return {
      line: input.clip.line,
      column: 1,
      code: "syntax",
      message: `Unknown articulation \`${technique}\`; the instrument plays its default.`,
      hint: `Use an articulation the sound lists in find_sounds: ${ARTICULATION_NAMES.join(", ")}.`,
    };
  }

  private static dispatch(input: ClipExpandInput): ClipExpandOutput
  {
    const style = input.clip.params["style"];

    if (input.clip.kind === "chord") {
      return ClipExpander.chordStyle(input, style);
    }

    if (input.clip.kind === "line" && style !== undefined) {
      return BassIdiomExpander.expand(input);
    }

    if (input.clip.kind === "drums") {
      return DrumClipExpander.expand(input);
    }

    if (input.clip.kind === "notes" || input.clip.kind === "abc") {
      return ExplicitClipExpander.expand(input);
    }

    if (input.clip.kind === "arp") {
      return ArpClipExpander.expand(input);
    }

    return MelodicClipExpander.expand(input);
  }
}
