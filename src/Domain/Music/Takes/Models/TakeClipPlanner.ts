import { TAKE_CLIP } from "../Config/TakeClipConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeClipInput } from "../Interfaces/TakeClipInput";
import type { TakeClipPlan } from "../Types/TakeClipPlan";
import { TakeBarBeats } from "./TakeBarBeats";
import { TakeClipBars } from "./TakeClipBars";
import { TakeClipSourcePicker } from "./TakeClipSourcePicker";
import { TakeClipTimeline } from "./TakeClipTimeline";
import { TakeClipTransposition } from "./TakeClipTransposition";
import { TakeReading } from "./TakeReading";

export class TakeClipPlanner
{
  static needsAnalysis(stem: string, params: TakeClipInput["params"]): boolean
  {
    return stem !== TAKE_CLIP.originalStem || params["from"] !== undefined;
  }

  static plan(input: TakeClipInput): TakeClipPlan
  {
    const name = input.take.name;
    const at = TakeClipPlanner.whole(input.params["at"], 1);

    if (at > input.section.bars) {
      return { ok: false, reason: `at=${at} is past the section's ${input.section.bars} bars.` };
    }

    if (TakeClipPlanner.beat(input) > input.section.meterNum) {
      return { ok: false, reason: `beat=${TakeClipPlanner.beat(input)} is past the bar's ${input.section.meterNum} beats.` };
    }

    if (input.params["from"] === undefined && input.params["warp"] === "off") {
      return TakeClipPlanner.asIs(input, at);
    }

    if (input.params["from"] === undefined) {
      return { ok: false, reason: `A clip of take ${name} without from= plays the file as it is: write warp=off, or name the take's bars with from= and bars=.` };
    }

    if (input.take.analysis === null) {
      return { ok: false, reason: `Take ${name} is not analyzed yet; its bars play once it is.` };
    }

    return TakeClipPlanner.bars(input, at, input.take.analysis);
  }

  private static bars(input: TakeClipInput, at: number, heard: TakeAnalysis): TakeClipPlan
  {
    const { analysis, facts } = TakeReading.of(heard, input.take.metadata);
    const { params, section } = input;
    const name = input.take.name;
    const from = TakeClipPlanner.whole(params["from"], 1);
    const bars = TakeClipPlanner.whole(params["bars"], 1);
    const songMeter = `${section.meterNum}/${section.meterDen}`;
    const warp = params["warp"] !== "off";

    if (from + bars - 1 > analysis.bars.length) {
      return { ok: false, reason: `Take ${name} has ${analysis.bars.length} bars; from=${from} bars=${bars} reaches bar ${from + bars - 1}.` };
    }

    const counts = TakeBarBeats.of(analysis);
    const unit = facts.meter.split("/")[1] ?? "4";
    const meters = (index: number): string[] => [facts.meter, `${counts[from - 1 + index] ?? analysis.grid.beatsPerBar}/${unit}`];

    if (warp && !meters(0).includes(songMeter)) {
      return { ok: false, reason: `Take ${name} is in ${facts.meter} and this section in ${songMeter}; a clip keeps its meter, so it cannot play here.` };
    }

    const warnings: string[] = [];
    const song = warp ? TakeClipTimeline.bars(input, at, bars, meters) : null;
    const takeBars = TakeClipBars.of(analysis, counts, from - 1, song === null ? bars : song.bars.length);
    const first = takeBars[0]?.beats[0] ?? 0;
    const last = takeBars[takeBars.length - 1]?.end ?? first;
    let sourceBeats: number[] = [first, last];
    let targetBeats: number[] = [0, last - first];
    let playSeconds = last - first;

    if (song === null) {
      const runway = Math.max(0, TakeClipTimeline.seconds(input, at) - TakeClipPlanner.beatSeconds(input));

      if (playSeconds > runway + 1e-6) {
        warnings.push(`The clip from take ${name} runs past the song's end; it stops there.`);
        playSeconds = runway;
      }
    } else {
      if (song.stop !== null) {
        warnings.push(`The clip from take ${name} stops after ${song.bars.length} of its ${bars} bars: ${song.stop}.`);
      }

      sourceBeats = takeBars.flatMap((bar) => bar.beats).concat(last);

      targetBeats = takeBars.flatMap((bar, index) => {
        const target = song.bars[index] ?? { start: 0, seconds: 0 };
        const full = bar.fill < 1 ? analysis.grid.beatsPerBar : bar.beats.length;

        return bar.beats.map((_, beat) => target.start + (beat / full) * target.seconds);
      });

      const end = song.bars[song.bars.length - 1];
      const lastFill = takeBars[takeBars.length - 1]?.fill ?? 1;

      targetBeats.push(end === undefined ? 0 : end.start + lastFill * end.seconds);
      playSeconds = targetBeats[targetBeats.length - 1] ?? 0;
      TakeClipBars.stretchWarning(input, { tempo: facts.tempo, from, counts }, takeBars, song.bars, warnings);
    }

    const chosen = TakeClipSourcePicker.pick(input, { start: first, end: last });

    return {
      ok: true,
      file: chosen.file,
      sourceSha256: chosen.sha256,
      missing: chosen.missing,
      fileStartSeconds: chosen.fileStart,
      separation: chosen.separation,
      clean: chosen.clean,
      sourceBeats,
      targetBeats,
      semitones: TakeClipTransposition.of(input, facts.key, warnings),
      keepFormants: TakeClipPlanner.keepFormants(input),
      reverse: input.params["reverse"] === "on",
      atSeconds: TakeClipPlanner.atSeconds(input, at),
      playSeconds,
      gainDb: TakeClipPlanner.gain(input),
      fadeInSeconds: TakeClipPlanner.fade(input, "fadein"),
      fadeOutSeconds: TakeClipPlanner.fade(input, "fadeout"),
      sourceSpan: { start: first, end: last },
      warnings,
    };
  }

  private static asIs(input: TakeClipInput, at: number): TakeClipPlan
  {
    const { params } = input;
    const offset = typeof params["offset"] === "number" ? params["offset"] : 0;
    const runway = TakeClipTimeline.seconds(input, at);
    const limit = params["bars"] === undefined ? null : TakeClipPlanner.whole(params["bars"], 1);
    const seconds = limit === null ? Math.max(0, runway - TakeClipPlanner.beatSeconds(input)) : TakeClipTimeline.bars(input, at, limit, null).bars.reduce((sum, bar) => sum + bar.seconds, 0);
    const written = params["semitones"];
    const semitones = typeof written === "number" ? written : 0;
    const warnings: string[] = [];
    const chosen = TakeClipSourcePicker.pick(input, { start: offset, end: offset + seconds });

    if (Math.abs(semitones) > TAKE_CLIP.naturalSemitones) {
      warnings.push(TakeClipTransposition.warning(input.take.name, semitones));
    }

    return {
      ok: true,
      file: chosen.file,
      sourceSha256: chosen.sha256,
      missing: chosen.missing,
      fileStartSeconds: chosen.fileStart,
      separation: chosen.separation,
      clean: chosen.clean,
      sourceBeats: [offset, offset + seconds],
      targetBeats: [0, seconds],
      semitones,
      keepFormants: TakeClipPlanner.keepFormants(input),
      reverse: input.params["reverse"] === "on",
      atSeconds: TakeClipPlanner.atSeconds(input, at),
      playSeconds: seconds,
      gainDb: TakeClipPlanner.gain(input),
      fadeInSeconds: TakeClipPlanner.fade(input, "fadein"),
      fadeOutSeconds: TakeClipPlanner.fade(input, "fadeout"),
      sourceSpan: { start: offset, end: offset + seconds },
      warnings,
    };
  }

  private static keepFormants(input: TakeClipInput): boolean
  {
    return (input.params["formants"] ?? (input.stem === "vocals" ? "keep" : "shift")) === "keep";
  }

  private static atSeconds(input: TakeClipInput, at: number): number
  {
    const { section } = input;

    return ((at - 1) * section.meterNum * (4 / section.meterDen) * 60) / section.tempo + TakeClipPlanner.beatSeconds(input);
  }

  private static beat(input: TakeClipInput): number
  {
    return Math.max(1, TakeClipPlanner.whole(input.params["beat"], 1));
  }

  private static beatSeconds(input: TakeClipInput): number
  {
    const { section } = input;

    return ((TakeClipPlanner.beat(input) - 1) * (4 / section.meterDen) * 60) / section.tempo;
  }

  private static gain(input: TakeClipInput): number
  {
    const gain = input.params["gain"];

    return typeof gain === "number" ? gain : 0;
  }

  private static fade(input: TakeClipInput, end: "fadein" | "fadeout"): number
  {
    const own = input.params[end];
    const both = input.params["fade"];

    if (typeof own === "number") {
      return own / 1000;
    }

    return (typeof both === "number" ? both : TAKE_CLIP.fadeMs) / 1000;
  }

  private static whole(value: string | number | boolean | undefined, fallback: number): number
  {
    return typeof value === "number" && Number.isInteger(value) ? value : fallback;
  }
}
