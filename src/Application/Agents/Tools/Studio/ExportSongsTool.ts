import { DEFAULT_SONG_FILE_PATTERN } from "@/Application/AssistantFiles/Config/AssistantFilesConfig";
import { SongFileName } from "@/Application/Songs/Models/SongFileName";
import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectSongs } from "@/Domain/Project/Models/ProjectSongs";

import { EXPORT_SONG_FORMATS, EXPORT_SONG_LOUDNESS, EXPORT_SONGS_WAIT_MS } from "../../Config/StudioToolConfig";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import { ExportSongsJobs } from "../../Models/ExportSongsJobs";
import type { ExportSongsToolContext } from "../../Types/ExportSongsToolContext";
import type { ExportSongsToolRequest } from "../../Types/ExportSongsToolRequest";
import type { NoDawToolInput } from "../../Types/NoDawToolInput";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class ExportSongsTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "export_songs",
    description:
      "Export whole songs of the project, mixed and mastered, as audio files into a folder (any absolute path, created when missing; default: NoDAW's exports folder, <Music>/NoDAW). songs: ids or names (default: every song); files are numbered in the project's song order. format mp3|wav|flac (default mp3). loudness: match brings every song's loud sections to one level (default), own keeps each as mastered. pattern names the files from {nn} {n} {song} {project} (default \"{nn} {song}\"; one named song may take a fixed name). An existing file is never replaced unless overwrite: true. Returns the paths and loudness. Waits up to 40 s: a longer export keeps running and returns a job id; call export_songs with {job} to wait for its files.",
    hints: { destructive: true },
    inputSchema: AgentToolValidation.objectSchema({
      folder: { type: "string", description: "Absolute folder (default: <Music>/NoDAW)." },
      songs: { type: "array", items: { type: "string" }, description: "Song ids or names (default: every song, in project order)." },
      format: { type: "string", enum: [...EXPORT_SONG_FORMATS] },
      loudness: { type: "string", enum: [...EXPORT_SONG_LOUDNESS] },
      pattern: { type: "string", description: "File name pattern with {nn}, {n}, {song}, {project}." },
      overwrite: { type: "boolean", description: "Replace files of the same name (default false)." },
      job: { type: "string", description: "Id of a running export to wait for; other fields are ignored." },
    }),
    validateFields: (input) => {
      if (input["job"] !== undefined && !AgentToolValidation.nonEmptyString(input["job"])) {
        return "job must be a non-empty string";
      }

      if (input["folder"] !== undefined && !AgentToolValidation.nonEmptyString(input["folder"])) {
        return "folder must be a non-empty string";
      }

      const songs = input["songs"];

      if (songs !== undefined && (!Array.isArray(songs) || songs.length === 0 || songs.length > 128 || !songs.every((song) => AgentToolValidation.nonEmptyString(song)))) {
        return "songs must hold 1 to 128 song ids or names";
      }

      if (input["format"] !== undefined && !(EXPORT_SONG_FORMATS as readonly unknown[]).includes(input["format"])) {
        return `format must be one of ${EXPORT_SONG_FORMATS.join(", ")}`;
      }

      if (input["loudness"] !== undefined && !(EXPORT_SONG_LOUDNESS as readonly unknown[]).includes(input["loudness"])) {
        return `loudness must be one of ${EXPORT_SONG_LOUDNESS.join(", ")}`;
      }

      const pattern = input["pattern"];

      const single = Array.isArray(songs) && songs.length === 1;

      if (pattern !== undefined && (typeof pattern !== "string" || pattern.length === 0 || pattern.length > 120 || !(single || SongFileName.distinguishes(pattern)))) {
        return "pattern must name each song apart with {nn}, {n} or {song} (at most 120 characters; a single song may take any name)";
      }

      return input["overwrite"] !== undefined && typeof input["overwrite"] !== "boolean" ? "overwrite must be a boolean" : null;
    },
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...ExportSongsTool.definition,
      handle: async (input, handler) => {
        const validation = ExportSongsTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        if (typeof input["job"] === "string") {
          return ExportSongsJobs.wait(input["job"], EXPORT_SONGS_WAIT_MS, handler.signal);
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        try {
          const context = { access, services, project: dependencies.projectFiles.get() };
          const request = await ExportSongsTool.request(context, input);

          if (typeof request === "string") {
            return { ok: false, error: request };
          }

          const job = ExportSongsJobs.start(
            request.songIds.length,
            (signal, onStep) => ExportSongsTool.run(context, request, { signal, onStep }).catch((error: unknown) => ({ ok: false, error: AssistantFileAccess.failure(error) })),
          );

          return await ExportSongsJobs.wait(job, EXPORT_SONGS_WAIT_MS, handler.signal);
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }
      },
    };
  }

  private static async request(context: ExportSongsToolContext, input: NoDawToolInput): Promise<ExportSongsToolRequest | string>
  {
    const { services, project } = context;
    const folder = typeof input["folder"] === "string" ? input["folder"] : (await services.studio.assistantLocations()).exports;
    const songIds = ExportSongsTool.songIds(project, input["songs"]);

    if (typeof songIds === "string") {
      return songIds;
    }

    const pattern = typeof input["pattern"] === "string" ? input["pattern"] : DEFAULT_SONG_FILE_PATTERN;
    const names = songIds.map((id, index) => SongFileName.from(pattern, { number: index + 1, name: ProjectSongs.find(project, id)?.name ?? id, project: project.name }));

    if (new Set(names).size !== names.length) {
      return `the pattern gives two songs the same file name (${names.join(", ")}); add {nn} or {song}`;
    }

    return {
      songIds,
      folder,
      format: input["format"] === "wav" || input["format"] === "flac" ? input["format"] : "mp3",
      loudness: input["loudness"] === "own" ? "own" : "match",
      fileNamePattern: pattern,
      overwrite: input["overwrite"] === true,
    };
  }

  private static async run(
    context: ExportSongsToolContext,
    request: ExportSongsToolRequest,
    run: { readonly signal: AbortSignal; readonly onStep: (step: SongsExportStep) => void },
  ): Promise<NoDawToolOutcome>
  {
    const { access, services } = context;
    const result = await services.exportSongs(request, run);

    if (result === null) {
      return { ok: false, error: "nothing was exported" };
    }

    const summary = `Exported ${result.files.length} songs to ${result.folder}`;

    await access.record(services, "export_songs", summary);

    return {
      ok: true,
      summary,
      data: {
        folder: result.folder,
        files: result.files.map((file) => ({ path: file.path, loudSectionsLufs: file.loudSectionsLufs, integratedLufs: file.integratedLufs, truePeakDb: file.truePeakDb, matchDb: file.matchDb })),
        referenceLufs: result.referenceLufs,
        warnings: result.warnings,
      },
    };
  }

  private static songIds(project: ProjectFile, asked: unknown): readonly string[] | string
  {
    if (!Array.isArray(asked)) {
      return project.songs.map((song) => song.id);
    }

    const ids: string[] = [];

    for (const reference of asked as readonly string[]) {
      const song = ProjectSongs.resolve(project, reference);

      if (song === undefined) {
        return `no song \`${reference}\` in this project; songs list names them`;
      }

      ids.push(song.id);
    }

    return project.songs.map((song) => song.id).filter((id) => ids.includes(id));
  }
}
