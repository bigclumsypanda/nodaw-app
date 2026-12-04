import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { LayerDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { MIX_RANGES } from "@/Domain/Transactions/Config/MixRanges";
import { ScoreTrackDuplicator } from "@/Domain/Transactions/Models/ScoreTrackDuplicator";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { ClipSelection } from "../Types/ClipSelection";
import type { SongBoardColumn } from "../Types/SongBoardColumn";

export class SongBoardCommands
{
  static moveFormEntry(from: number, to: number): readonly ScoreCommand[]
  {
    return [{ kind: "moveFormEntry", from, to }];
  }

  static duplicateFormEntry(column: SongBoardColumn): readonly ScoreCommand[]
  {
    return [{ kind: "insertFormEntry", index: column.index + 1, section: column.section, variant: column.variant, bars: column.bars }];
  }

  static removeFormEntry(index: number): readonly ScoreCommand[]
  {
    return [{ kind: "removeFormEntry", index }];
  }

  static setFormEntryVariant(index: number, variant: string | null): readonly ScoreCommand[]
  {
    return [{ kind: "setFormEntryVariant", index, variant }];
  }

  static moveTrack(from: number, to: number): readonly ScoreCommand[]
  {
    return [{ kind: "moveTrack", from, to }];
  }

  static reorderTracks(current: readonly string[], order: readonly string[]): readonly ScoreCommand[]
  {
    const working = [...current];
    const commands: ScoreCommand[] = [];

    for (const [index, name] of order.entries()) {
      const from = working.indexOf(name);

      if (from === -1 || from === index) {
        continue;
      }

      working.splice(from, 1);
      working.splice(index, 0, name);
      commands.push({ kind: "moveTrack", from, to: index });
    }

    return commands;
  }

  static addTrack(score: Score, role: string, content: ContentLookup | null): { readonly track: string; readonly commands: readonly ScoreCommand[] }
  {
    const names = new Set([...score.tracks.map((track) => track.name), ...score.layers.map((layer) => layer.name)]);
    let track = role;
    let suffix = 2;

    while (names.has(track)) {
      track = `${role}-${suffix}`;
      suffix += 1;
    }

    return { track, commands: [{ kind: "setTrack", track, role, sound: SoundPresetCatalog.resolveWithContent(null, role, content).preset.id }] };
  }

  static moveLayer(from: number, to: number): readonly ScoreCommand[]
  {
    return [{ kind: "moveLayer", from, to }];
  }

  // Hyphen keeps the name within `[a-z0-9_-]` (the parser rejects a slash); level 1 makes the layer audible.
  static addLayer(track: string, existing: readonly LayerDef[]): readonly ScoreCommand[]
  {
    const names = new Set(existing.map((layer) => layer.name));
    let name = `${track}-layer`;
    let suffix = 2;

    while (names.has(name)) {
      name = `${track}-layer${suffix}`;
      suffix += 1;
    }

    return [{ kind: "setLayer", name, parent: track, level: 1 }];
  }

  static removeLayer(name: string): readonly ScoreCommand[]
  {
    return [{ kind: "removeLayer", name }];
  }

  static removeTrack(track: string): readonly ScoreCommand[]
  {
    return [{ kind: "removeTrack", track }];
  }

  static duplicateTrack(score: Score, track: string): readonly ScoreCommand[]
  {
    return [{ kind: "duplicateTrack", track, as: ScoreTrackDuplicator.copyName(score, track) }];
  }

  static clearClips(track: string): readonly ScoreCommand[]
  {
    return [{ kind: "clearClips", track, section: null }];
  }

  static removeClip(score: Score, clip: ClipSelection): readonly ScoreCommand[]
  {
    const exists = score.clips.some((line) => line.track === clip.track && line.section === clip.section && line.occurrence === clip.occurrence && line.variant === clip.variant);

    return exists ? [{ kind: "removeClip", address: clip }] : [];
  }

  static setTrackLevel(track: string, level: number): readonly ScoreCommand[]
  {
    const [low, high] = MIX_RANGES["level"] ?? [-60, 12];
    const clamped = Math.min(Math.max(level, low), high);

    return [{ kind: "setMix", track, params: { level: Math.round(clamped * 10) / 10 } }];
  }
}
