import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ScoreTrackInstrument } from "../Interfaces/ScoreTrackInstrument";
import type { TrackInstrumentSource } from "../Interfaces/TrackInstrumentSource";
import type { Instrument } from "../Types/Instrument";
import { InstrumentRecognizer } from "./InstrumentRecognizer";

export class TrackInstrument
{
  static of(track: TrackInstrumentSource, content: ContentLookup | null = null): Instrument
  {
    const preset = TrackInstrument.preset(track, content);

    if (preset !== null) {
      return InstrumentRecognizer.named({ texts: [preset.id, track.name ?? "", preset.tags.join(" ")], kit: preset.drumMap !== undefined }) ?? InstrumentRecognizer.ofRole(track.role);
    }

    return InstrumentRecognizer.of({ texts: [track.sound, track.name ?? ""], role: track.role });
  }

  static inScore(score: Score, name: string, content: ContentLookup | null = null): ScoreTrackInstrument | null
  {
    const layer = score.layers.find((candidate) => candidate.name === name);
    const track = score.tracks.find((candidate) => candidate.name === (layer?.parent ?? name));

    if (track === undefined) {
      return null;
    }

    const sound = layer?.sound ?? track.take?.stem ?? track.sound;

    return { instrument: TrackInstrument.of({ sound, role: track.role, name }, content), role: track.role };
  }

  static ofPreset(preset: SoundPreset): Instrument
  {
    return InstrumentRecognizer.of({ texts: [preset.id, preset.tags.join(" ")], kit: preset.drumMap !== undefined, role: preset.roles[0] ?? null });
  }

  private static preset(track: TrackInstrumentSource, content: ContentLookup | null): SoundPreset | null
  {
    if (track.sound === "") {
      return null;
    }

    const preset = SoundPresetCatalog.resolveWithContent(track.sound, track.role, content).preset;

    return preset.id === track.sound ? preset : null;
  }
}
