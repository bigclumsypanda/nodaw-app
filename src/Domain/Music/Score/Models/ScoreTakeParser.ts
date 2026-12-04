import { SCORE_TAKE_FILE_PATTERN, SCORE_TAKE_NAME_PATTERN, TAKE_STEMS } from "../../Score/Config/ScorePatterns";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { ClipLine, LayerDef, ScoreDiagnostic, TakeDef, TrackDef } from "../../Score/Types/ScoreAst";

export class ScoreTakeParser
{
  static parse(stripped: string, line: number, takes: TakeDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const match = /^take\s+(\S+)\s*=\s*(\S+)(?:\s+"([^"]*)")?$/u.exec(stripped);
    const hint = 'Write e.g. `take B = f3 "takeB.mp3"` (the project file id, then its name).';

    if (match === null) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Invalid take line.", hint));

      return;
    }

    const name = match[1] ?? "";
    const file = match[2] ?? "";

    if (!SCORE_TAKE_NAME_PATTERN.test(name)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Invalid take name \`${name}\`.`, "A take name is a letter, then letters, digits, `-` or `_` (at most 32)."));

      return;
    }

    if (!SCORE_TAKE_FILE_PATTERN.test(file)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `\`${file}\` is not a project file id.`, hint));

      return;
    }

    if (takes.some((take) => take.name === name)) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Duplicate take \`${name}\`.`, "Declare each take once."));

      return;
    }

    takes.push({ name, file, label: match[3] ?? null, line });
  }

  static check(
    input: { readonly takes: readonly TakeDef[]; readonly tracks: readonly TrackDef[]; readonly layers: readonly LayerDef[]; readonly clips: readonly ClipLine[] },
    diagnostics: ScoreDiagnostic[],
  ): void
  {
    for (const track of input.tracks) {
      if (track.take === null) {
        continue;
      }

      if (!input.takes.some((take) => take.name === track.take?.take)) {
        diagnostics.push(
          ScoreLineReader.fail(track.line, 1, "unknown-take", `Track \`${track.name}\` plays take \`${track.take.take}\`, which is not declared.`, 'Declare it first, e.g. `take B = f3 "takeB.mp3"`.'),
        );
      }

      if (!TAKE_STEMS.includes(track.take.stem)) {
        diagnostics.push(ScoreLineReader.fail(track.line, 1, "syntax", `\`${track.take.stem}\` is not a stem of a take.`, `Use stem=${TAKE_STEMS.join("|")}.`));
      }
    }

    for (const layer of input.layers) {
      if (input.tracks.some((track) => track.name === layer.parent && track.take !== null)) {
        diagnostics.push(ScoreLineReader.fail(layer.line, 1, "syntax", `Audio track \`${layer.parent}\` cannot have layers.`, "Add another audio track instead."));
      }
    }

    for (const clip of input.clips) {
      const audioTrack = input.tracks.some((track) => track.name === clip.track && track.take !== null);

      if (clip.kind === "audio" && !audioTrack) {
        diagnostics.push(
          ScoreLineReader.fail(clip.line, 1, "syntax", `Track \`${clip.track}\` is not an audio track.`, "An `audio` clip needs a track that plays a take: `track vox take=B stem=vocals role=lead`."),
        );
      }

      if (clip.kind !== "audio" && audioTrack) {
        diagnostics.push(ScoreLineReader.fail(clip.line, 1, "syntax", `Audio track \`${clip.track}\` plays only \`audio\` clips.`, "Write e.g. `vox chorus audio from=21 bars=8`."));
      }
    }
  }
}
