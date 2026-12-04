import { AUDIO_CLIP_PARAMS } from "../../Score/Config/AudioClipParams";
import { SCRATCH_CLIP_PARAMS } from "../../Score/Config/ScratchClipParams";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class ClipKindParams
{
  static checkAudio(params: Readonly<Record<string, string | number | boolean>>, pattern: string | null, line: number, diagnostics: ScoreDiagnostic[]): void
  {
    const known = Object.keys(AUDIO_CLIP_PARAMS);

    for (const [key, value] of Object.entries(params)) {
      const spec = Object.hasOwn(AUDIO_CLIP_PARAMS, key) ? AUDIO_CLIP_PARAMS[key] : undefined;

      if (spec === undefined) {
        diagnostics.push(ScoreLineReader.fail(line, 1, "unknown-param", `Unknown audio clip parameter \`${key}\`.`, `Audio clip parameters are ${known.join(", ")}.`));
      } else if (!spec.valid(value)) {
        diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Invalid audio clip value \`${key}=${String(value)}\`.`, spec.hint));
      }
    }

    ClipKindParams.checkAudioSource(params, line, diagnostics);

    if (pattern !== null) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "An audio clip has no pattern.", "Name the take's bars instead: `from=21 bars=8`."));
    }
  }

  static checkScratch(params: Readonly<Record<string, string | number | boolean>>, pattern: string | null, line: number, diagnostics: ScoreDiagnostic[]): void
  {
    for (const [key, value] of Object.entries(params)) {
      const spec = Object.hasOwn(SCRATCH_CLIP_PARAMS, key) ? SCRATCH_CLIP_PARAMS[key] : undefined;

      if (spec === undefined) {
        diagnostics.push(ScoreLineReader.fail(line, 1, "unknown-param", `Unknown scratch clip parameter \`${key}\`.`, `Scratch clip parameters are ${Object.keys(SCRATCH_CLIP_PARAMS).join(", ")}.`));
      } else if (!spec.valid(value)) {
        diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", `Invalid scratch clip value \`${key}=${String(value)}\`.`, spec.hint));
      }
    }

    if (pattern === null) {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "A scratch clip needs its gestures.", 'Write e.g. `scr chorus scratch "baby . chirp chirp | transformer*4" sample=sfx/lib/…`.'));
    }
  }

  private static checkAudioSource(params: Readonly<Record<string, string | number | boolean>>, line: number, diagnostics: ScoreDiagnostic[]): void
  {
    const bars = "Write e.g. `vox chorus audio from=21 bars=8` (the take's bars as its card numbers them), or `vox intro audio warp=off` to play the file as it is.";

    if (Object.hasOwn(params, "from")) {
      if (!Object.hasOwn(params, "bars")) {
        diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Audio clip misses `bars`.", bars));
      }

      if (Object.hasOwn(params, "offset")) {
        diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "An audio clip names either `from` or `offset`.", "`from=` takes the take's bars; `offset=` seconds of a file played as it is."));
      }

      return;
    }

    if (params["warp"] !== "off") {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", "Audio clip misses `from`.", bars));
    }
  }
}
