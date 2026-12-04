import type { TakeAnalysis } from "@/Domain/Music/Takes/Interfaces/TakeAnalysis";
import type { TakeNote } from "@/Domain/Music/Takes/Interfaces/TakeNote";
import { SYNTHETIC_TRIADS } from "./Config/SyntheticTakeConfig";
import type { SyntheticTakeInput } from "./Types/SyntheticTakeInput";

export class SyntheticTake
{
  static analysis(input: SyntheticTakeInput): TakeAnalysis
  {
    const beatSeconds = 60 / input.tempo;
    const beats: number[] = [];
    const bars: TakeAnalysis["bars"][number][] = [];
    const chords: TakeAnalysis["chords"][number][] = [];
    const bass: TakeNote[] = [];
    const vocals: TakeNote[] = [];
    const contour: TakeAnalysis["vocalContour"][number][] = [];
    const other: TakeNote[] = [];
    const drums: TakeAnalysis["drums"][number][] = [];
    const lyrics: TakeAnalysis["lyrics"]["segments"][number][] = [];
    const sung: { start: number; end: number }[] = [];
    let time = 0;
    let barIndex = 0;

    for (const section of input.sections) {
      const sectionStart = time;

      for (let bar = 0; bar < section.bars; bar += 1) {
        const length = 4 * beatSeconds + (input.drift ?? 0) * barIndex;
        const beat = length / 4;
        const [root, quality] = (section.chords[bar % section.chords.length] ?? "0:maj").split(":");
        const rootPc = Number(root);
        const tones = (SYNTHETIC_TRIADS[quality ?? "maj"] ?? [0, 4, 7]).map((interval) => (rootPc + interval) % 12);
        const chroma = Array.from({ length: 12 }, (_, pc) => (tones.includes(pc) ? 1 : 0.05));

        for (let index = 0; index < 4; index += 1) {
          const at = time + index * beat;
          const offbeat = at + beat * (input.swing === true ? 2 / 3 : 1 / 2);

          beats.push(at);
          drums.push({ time: at, lane: index % 2 === 0 ? "k" : "s", velocity: 100 }, { time: at, lane: "h", velocity: 70 }, { time: offbeat, lane: "h", velocity: 60 });
          bass.push({ start: at, end: at + beat * 0.9, pitch: 36 + rootPc, velocity: 90, confidence: 0.9 });
          bass.push({ start: offbeat, end: offbeat + beat * 0.4, pitch: 36 + rootPc, velocity: 80, confidence: 0.9 });

          for (const [half, riff] of [section.riff?.[(bar * 8 + index * 2) % section.riff.length], section.riff?.[(bar * 8 + index * 2 + 1) % section.riff.length]].entries()) {
            if (riff !== undefined) {
              other.push({ start: at + (half * beat) / 2, end: at + (half * beat) / 2 + beat * 0.4, pitch: 72 + input.tonic + riff, velocity: 90, confidence: 0.8 });
            }
          }

          if (section.lyrics !== null) {
            const melody = section.melody ?? [0, 2, 4, 2];

            const pitch = 60 + input.tonic + (melody[(bar * 4 + index) % melody.length] ?? 0);

            vocals.push({ start: at, end: at + beat * 0.9, pitch, velocity: 80, confidence: 0.8 });
            contour.push({ start: at, end: at + beat, pitch, voiced: 0.9, confidence: 0.9 });
          }
        }

        chords.push({ start: time, end: time + length, label: `${rootPc}:${quality ?? "maj"}`, root: rootPc, quality: quality ?? "maj", bass: null, confidence: 0.9 });

        const loudness = section.barLoudness?.[bar % section.barLoudness.length] ?? section.loudness;

        bars.push({
          start: time,
          end: time + length,
          chroma,
          chord: `${rootPc}:${quality ?? "maj"}`,
          timbre: Array.from({ length: 20 }, (_, band) => section.timbre + band),
          loudness,
          vocalLoudness: section.lyrics === null ? -70 : (section.vocalLoudness ?? loudness - 4),
          vocals: section.lyrics === null ? 0 : 0.9,
          onsetDensity: section.onsets ?? 8,
        });

        time += length;
        barIndex += 1;
      }

      if (section.lyrics !== null) {
        lyrics.push({ start: sectionStart + 0.1, end: time - 0.1, text: section.lyrics });
        sung.push({ start: sectionStart, end: time });
      }
    }

    beats.push(time);

    return {
      durationSeconds: time,
      grid: { beats, beatsPerBar: 4, beatUnit: 4, tempo: input.tempo, tempoStable: (input.drift ?? 0) === 0 },
      key: { tonic: input.tonic, tonicName: "", mode: input.mode, confidence: 0.9 },
      chords,
      notes: { bass, vocals, other },
      drums,
      vocalActivity: sung,
      vocalContour: contour,
      lyrics: { language: sung.length === 0 ? null : "en", segments: lyrics },
      bars,
      vocalSeparation: "demucs",
    };
  }
}
