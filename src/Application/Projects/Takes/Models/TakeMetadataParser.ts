import type { TakeMetadata } from "@/Domain/Music/Takes/Interfaces/TakeMetadata";
import type { TakeMeter } from "@/Domain/Music/Takes/Types/TakeMeter";
import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";
import { TAKE_METADATA_KEY_SCALE, TAKE_METADATA_TAG_LINE } from "../Config/TakeMetadataConfig";

export class TakeMetadataParser
{
  static parse(text: string): TakeMetadata | null
  {
    let value: unknown;

    try {
      value = JSON.parse(text);
    } catch {
      return null;
    }

    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }

    const fields = value as Readonly<Record<string, unknown>>;

    const metadata: TakeMetadata = {
      tempo: TakeMetadataParser.tempo(fields["bpm"]),
      key: TakeMetadataParser.key(fields["keyscale"]),
      meter: TakeMetadataParser.meter(fields["timesignature"]),
      sections: TakeMetadataParser.sections(fields["lyrics"]),
    };

    return metadata.tempo === null && metadata.key === null && metadata.meter === null && metadata.sections.length === 0 ? null : metadata;
  }

  private static tempo(value: unknown): number | null
  {
    const tempo = typeof value === "string" ? Number(value) : value;

    return typeof tempo === "number" && Number.isFinite(tempo) && tempo >= 30 && tempo <= 300 ? tempo : null;
  }

  private static key(value: unknown): TakeMetadata["key"]
  {
    const match = typeof value === "string" ? TAKE_METADATA_KEY_SCALE.exec(value.trim()) : null;
    const tonic = match?.[1] === undefined ? null : MidiPitch.tonicPc(match[1].replace("♯", "#").replace("♭", "b"));

    return tonic === null || match?.[2] === undefined ? null : { tonic, mode: match[2].toLowerCase() === "minor" ? "minor" : "major" };
  }

  private static meter(value: unknown): TakeMeter | null
  {
    const text = typeof value === "number" || typeof value === "string" ? String(value).trim() : "";
    const [beats, unit] = text.split("/").map((part) => Number(part.trim()));

    if (beats === undefined || !Number.isInteger(beats) || beats < 2 || beats > 12) {
      return null;
    }

    if (unit === undefined) {
      return { beatsPerBar: beats, beatUnit: beats % 3 === 0 && beats > 3 ? 8 : 4 };
    }

    return unit === 4 || unit === 8 ? { beatsPerBar: beats, beatUnit: unit } : null;
  }

  private static sections(value: unknown): TakeMetadata["sections"]
  {
    if (typeof value !== "string") {
      return [];
    }

    const sections: { tag: string; lines: string[] }[] = [];

    for (const raw of value.split(/\r?\n/)) {
      const line = raw.trim();
      const tag = TAKE_METADATA_TAG_LINE.exec(line)?.[1];

      if (tag !== undefined) {
        sections.push({ tag: tag.trim(), lines: [] });
        continue;
      }

      if (line.length > 0) {
        sections.at(-1)?.lines.push(line);
      }
    }

    return sections;
  }
}
