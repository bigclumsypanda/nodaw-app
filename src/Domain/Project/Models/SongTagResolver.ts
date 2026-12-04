import { TKEY_MINOR_MODES } from "../Config/SongMetadataConfig";
import type { SongTagInput } from "../Interfaces/SongTagInput";
import type { SongTagValues } from "../Interfaces/SongTagValues";
import { SongCreditResolver } from "./SongCreditResolver";
import { SongMetadataRules } from "./SongMetadataRules";

export class SongTagResolver
{
  static resolve(input: SongTagInput): SongTagValues
  {
    const { project, song } = input;
    const credits = SongCreditResolver.resolve(project.metadata, song.metadata, input.authorship);
    const year = song.metadata.year ?? project.metadata.year ?? input.year;
    const artist = credits.artist?.value ?? null;
    const copyright = credits.copyright === undefined ? null : SongCreditResolver.copyright(credits.copyright.value, year, artist);
    const cover = SongTagResolver.cover(input);
    const tempo = input.header === null ? null : Math.round(input.header.tempo);

    const values: Record<string, string | number | null | undefined> = {
      title: input.title ?? song.name,
      artist,
      albumArtist: credits.albumArtist?.value,
      album: project.metadata.album ?? project.name,
      composer: credits.composer?.value,
      lyricist: credits.lyricist?.value,
      producer: credits.producer?.value,
      copyright,
      label: credits.label?.value,
      website: credits.website?.value,
      isrc: song.metadata.isrc,
      genre: song.metadata.genre ?? project.metadata.genre,
      date: year,
      track: project.songs.indexOf(song) + 1,
      trackTotal: project.songs.length,
      bpm: tempo !== null && tempo >= 1 && tempo <= 999 ? tempo : null,
      key: input.header === null ? null : SongTagResolver.key(input.header.keyTonic, input.header.keyMode),
      comment: song.metadata.comment,
      lyrics: song.metadata.lyrics,
      cover,
    };

    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && value !== undefined && value !== 0));
  }

  static key(tonic: string, mode: string): string | null
  {
    const match = /^([a-gA-G])([#b]?)$/.exec(tonic.trim());

    if (match === null) {
      return null;
    }

    return `${(match[1] ?? "").toUpperCase()}${match[2] ?? ""}${TKEY_MINOR_MODES.has(mode.toLowerCase()) ? "m" : ""}`;
  }

  private static cover(input: SongTagInput): string | null
  {
    if (input.song.metadata.excluded.includes("cover")) {
      return null;
    }

    const id = input.song.metadata.cover ?? input.project.metadata.cover;

    if (id === null || !SongMetadataRules.isCover(input.project.files, id)) {
      return null;
    }

    return input.project.files.find((file) => file.id === id)?.sha256 ?? null;
  }
}
