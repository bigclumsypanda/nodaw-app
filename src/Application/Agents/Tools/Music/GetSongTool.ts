import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { HEAVY_TRACK_PERCENT } from "../../Config/PlaybackLoadConfig";
import { READ_SONG_FIELD } from "../../Config/SongToolConfig";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AutoMixSummary } from "../../Models/AutoMixSummary";
import { HeavyTracks } from "../../Models/HeavyTracks";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { ScoreOutline } from "../../Models/ScoreOutline";
import { AgentToolValidation } from "../AgentToolValidation";

export class GetSongTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "get_song",
    description:
      "Read the active song's outline: header, form with occurrences, chords, tracks/layers, clips with addresses, macros, mix and what the automatic mix applied (trims, compressors, HPFs, cuts, pans). Call this first and after any stale-revision error. `song` reads another song of the project without switching to it.",
    inputSchema: AgentToolValidation.objectSchema({ song: READ_SONG_FIELD }),
    validateFields: (input) => (input["song"] === undefined || AgentToolValidation.nonEmptyString(input["song"]) ? null : "song must be a non-empty string"),
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...GetSongTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = GetSongTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const read = context.songs.snapshot(typeof input["song"] === "string" ? input["song"] : null);

        if (!read.ok) {
          return { ok: false, error: read.error };
        }

        const score = ScoreParser.parse({ text: read.score });
        const outline = ScoreOutline.build(score, read.revision, context.soundTexts());
        const warnings = read.active ? context.currentWarnings() : [];
        const song = { id: read.song.id, name: read.song.name, active: read.active };
        const where = read.active ? `Song ${song.id} "${song.name}"` : `Song ${song.id} "${song.name}" (read-only: not the active song)`;
        const heavy = read.active ? HeavyTracks.of(context.trackLoad?.(), HEAVY_TRACK_PERCENT) : [];
        const heavyNote = heavy.length === 0 ? "" : ` Heavy for playback: ${heavy.map((entry) => `${entry.track} ${entry.percent} % of the audio budget`).join(", ")}.`;

        return {
          ok: true,
          summary: `${where}: ${score.tracks.length} tracks, ${score.layers.length} layers, ${score.form.length} form entries, revision ${read.revision}.${
            warnings.length === 0 ? "" : ` Warnings: ${warnings.join(" ")}`
          }${heavyNote}`,
          data: { song, ...outline, warnings, ...(read.active ? { automix: AutoMixSummary.song(context.automix()) } : {}), ...(heavy.length === 0 ? {} : { heavyTracks: heavy }) },
        };
      }),
    };
  }
}
