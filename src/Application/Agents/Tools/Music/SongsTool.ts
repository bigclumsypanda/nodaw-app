import { StudioReadiness } from "@/Application/Audio/Models/StudioReadiness";
import { SongSummarizer } from "@/Application/Songs/Models/SongSummarizer";
import { ProjectSongError } from "@/Domain/Project/Models/ProjectSongError";
import { ProjectSongs } from "@/Domain/Project/Models/ProjectSongs";
import { ScoreRevision } from "@/Domain/Transactions/Models/ScoreRevision";

import { SONG_ACTIVATING_ACTIONS, SONG_TOOL_ACTIONS } from "../../Config/SongToolConfig";
import { STUDIO_SWITCH_WAIT_MS } from "../../Config/StudioReadinessConfig";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { MusicToolSongs } from "../../Models/MusicToolSongs";
import { StudioReadinessGate } from "../../Models/StudioReadinessGate";
import type { NoDawToolInput } from "../../Types/NoDawToolInput";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";
import { SongMetadataToolEdit } from "./SongMetadataToolEdit";

export class SongsTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "songs",
    description:
      "The project's songs. list: every song with its facts and metadata. create: a new empty song. duplicate: a copy of a song. switch: make a song active. rename, delete. metadata: a song's credits, genre, year, ISRC, comment, lyrics and cover (a project picture) in its exported files; album: the album name, cover, genre, year, credits and whether the files credit anyone. Set only what the user gives you; never invent credits or ISRCs; an empty text clears a field (it falls back to the album and the user's own credits). Every other tool reads and edits only the active song; create, duplicate and switch make that song active and return its revision.",
    hints: { destructive: true },
    inputSchema: AgentToolValidation.objectSchema({
      action: { type: "string", enum: [...SONG_TOOL_ACTIONS] },
      song: { type: "string", description: "Song id or name for duplicate, switch, rename and delete (default: the active song)." },
      name: { type: "string", description: "Name of the new song (create, duplicate) or the new name (rename)." },
      metadata: {
        ...AgentToolValidation.objectSchema(Object.fromEntries(SongMetadataToolEdit.FIELDS.map((field) => [field, SongMetadataToolEdit.schema(field)]))),
        description:
          'metadata, album: the fields to set, e.g. {artist, composer, genre, year: "2026", isrc, lyrics, cover: "f3"}; album also takes album, albumArtist, label, website and authorship (false: no credits in the files); exclude: ["lyricist", "cover"] leaves an inherited credit (or, for a song, the album cover) out.',
      },
    }, ["action"]),
    validateFields: (input) => {
      const action = input["action"];

      if (typeof action !== "string" || !(SONG_TOOL_ACTIONS as readonly string[]).includes(action)) {
        return `action must be one of ${SONG_TOOL_ACTIONS.join(", ")}`;
      }

      for (const key of ["song", "name"]) {
        if (input[key] !== undefined && !AgentToolValidation.nonEmptyString(input[key])) {
          return `${key} must be a non-empty string`;
        }
      }

      if (action === "rename" && input["name"] === undefined) {
        return "rename needs a name";
      }

      const metadata = input["metadata"];

      if ((action === "metadata" || action === "album") && (typeof metadata !== "object" || metadata === null || Object.keys(metadata).length === 0)) {
        return `${action} needs the metadata fields to set`;
      }

      return null;
    },
  });

  static bind(context: MusicToolContext, studio?: StudioReadiness): NoDawBoundTool
  {
    const handle = AgentToolValidation.syncHandler((input) => {
      const validation = SongsTool.definition.validate(input);

      if (!validation.ok) {
        return { ok: false, error: validation.reason };
      }

      try {
        return SongsTool.run(context, input);
      } catch (error) {
        if (error instanceof ProjectSongError) {
          return { ok: false, error: error.message };
        }

        throw error;
      }
    });

    return {
      ...SongsTool.definition,
      handle: async (input, handlerContext) => {
        const outcome = await handle(input, handlerContext);

        return studio === undefined || !outcome.ok || !SONG_ACTIVATING_ACTIONS.has(String(input["action"])) ? outcome : SongsTool.loaded(context, studio, outcome, handlerContext.signal);
      },
    };
  }

  private static async loaded(context: MusicToolContext, studio: StudioReadiness, outcome: NoDawToolOutcome & { readonly ok: true }, signal?: AbortSignal): Promise<NoDawToolOutcome>
  {
    const expected = (): string | null => {
      const project = context.project();
      const song = context.songs.active();

      return project === null || song === null ? null : StudioReadiness.songKey(project.id, song.id);
    };

    const state = await studio.whenReady(expected, STUDIO_SWITCH_WAIT_MS, signal);

    if (state.phase === "ready") {
      return outcome;
    }

    return { ...outcome, summary: `${outcome.summary ?? ""} ${StudioReadinessGate.describe(state)}; edits wait for it.`.trim() };
  }

  private static run(context: MusicToolContext, input: NoDawToolInput): NoDawToolOutcome
  {
    const project = context.project();
    const active = context.songs.active();

    if (project === null || active === null) {
      return { ok: false, error: "No project is open." };
    }

    const name = typeof input["name"] === "string" ? input["name"] : undefined;
    const reference = typeof input["song"] === "string" ? input["song"] : active.id;
    const target = ProjectSongs.resolve(project, reference);
    const action = String(input["action"]);

    if (action === "list") {
      return SongsTool.list(context);
    }

    if (action === "album") {
      return SongMetadataToolEdit.album(context.songs, project, input["metadata"] as Readonly<Record<string, unknown>>);
    }

    if (action === "create") {
      return SongsTool.opened(context.songs.service().create(name), "Created");
    }

    if (target === undefined) {
      return { ok: false, error: `No song \`${reference}\`; the songs are ${MusicToolSongs.list(project, active.id)}.` };
    }

    switch (action) {
      case "duplicate":
        return SongsTool.opened(context.songs.service().duplicate(target.id, name), `Duplicated ${target.id} "${target.name}" as`);

      case "switch":
        context.songs.activate(target.id);

        return SongsTool.opened(target, "Switched to");

      case "rename":
        context.songs.service().rename(target.id, name ?? target.name);

        return { ok: true, summary: `Renamed song ${target.id} to "${(name ?? target.name).trim()}".`, data: { song: { id: target.id, name: (name ?? target.name).trim() } } };

      case "delete":
        return SongsTool.remove(context, target.id);

      case "metadata":
        return SongMetadataToolEdit.song(context.songs, project, target, input["metadata"] as Readonly<Record<string, unknown>>);

      default:
        return { ok: false, error: `Unknown action \`${action}\`.` };
    }
  }

  private static list(context: MusicToolContext): NoDawToolOutcome
  {
    const project = context.project();
    const active = context.songs.active()?.id ?? null;

    const songs = (project?.songs ?? []).map((song) => {
      const summary = SongSummarizer.summarize(song);
      const metadata = project === null ? null : SongMetadataToolEdit.describe(project, song.metadata);

      return {
        id: song.id,
        name: song.name,
        ...(song.id === active ? { active: true } : {}),
        header: `${summary.tempo} bpm, ${summary.key}, ${summary.meter}`,
        seconds: Math.round(summary.durationSeconds),
        bars: summary.bars,
        tracks: summary.tracks.map((track) => `${track.name}:${track.role}`).join(" "),
        ...(metadata === null ? {} : { metadata }),
      };
    });

    const album = project === null ? null : SongMetadataToolEdit.describe(project, project.metadata);

    return { ok: true, summary: `${songs.length} songs; active ${active ?? "none"}.`, data: { songs, ...(album === null ? {} : { album }) } };
  }

  private static opened(song: { readonly id: string; readonly name: string; readonly score: string }, verb: string): NoDawToolOutcome
  {
    const empty = song.score.trim() === "";
    const next = empty ? "It is empty: write it from scratch (set_song, write_tracks or make_template)." : "Call get_song for its outline before editing.";

    return {
      ok: true,
      summary: `${verb} song ${song.id} "${song.name}"; it is the active song now. ${next}`,
      data: { song: { id: song.id, name: song.name, active: true }, revision: ScoreRevision.of(song.score) },
    };
  }

  private static remove(context: MusicToolContext, id: string): NoDawToolOutcome
  {
    const project = context.project();
    const removed = project === null ? undefined : ProjectSongs.find(project, id);

    context.songs.service().remove(id);

    const active = context.songs.active();

    return {
      ok: true,
      summary: `Deleted song ${id} "${removed?.name ?? id}" (Undo brings it back). Active song: ${active?.id ?? "none"} "${active?.name ?? ""}".`,
      data: { deleted: id, active: active === null ? null : { id: active.id, name: active.name } },
    };
  }
}
