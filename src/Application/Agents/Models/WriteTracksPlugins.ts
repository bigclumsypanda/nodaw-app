import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { PluginLibraryAssigner } from "@/Application/Plugins/Models/PluginLibraryAssigner";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { MusicToolApplyOptions } from "../Interfaces/MusicToolApplyOptions";
import type { WriteTracksCapture } from "../Interfaces/WriteTracksCapture";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import type { MusicToolContext } from "./MusicToolContext";
import { NewTrackRoles } from "./NewTrackRoles";
import { PluginSoundGuidance } from "./PluginSoundGuidance";

export class WriteTracksPlugins
{
  static async capture(context: MusicToolContext, score: Score, entries: readonly Record<string, unknown>[]): Promise<WriteTracksCapture | { readonly error: string } | null>
  {
    const project = context.project();

    const wanted = entries.filter((entry) =>
      typeof entry["sound"] === "string" && (entry["sound"].startsWith("plugin/") || PluginLibraryAssigner.isReference(entry["sound"])) && entry["layer"] === undefined
    );

    if (wanted.length === 0 || context.plugins === undefined || project === null) {
      return null;
    }

    const requests = wanted.map((entry) => ({ track: String(entry["id"]), role: entry["role"], preset: String(entry["sound"]) }));
    const created = NewTrackRoles.create(score, requests, context.contentLibrary()).score;
    const outcome = await context.plugins.forSetSound(created, project, requests);

    if ("error" in outcome) {
      return { error: outcome.error };
    }

    return outcome.batch === null ? null : { batch: outcome.batch, handled: new Set(requests.filter((request) => outcome.handled.has(request.preset)).map((request) => request.track)) };
  }

  static creations(score: Score, entries: readonly Record<string, unknown>[], plugins: WriteTracksCapture | null, content: ContentLookup): readonly ScoreCommand[]
  {
    if (plugins === null) {
      return [];
    }

    const requests = entries.filter((entry) => plugins.handled.has(String(entry["id"]))).map((entry) => ({ track: entry["id"], role: entry["role"] }));

    return NewTrackRoles.create(score, requests, content).commands;
  }

  static apply(context: MusicToolContext, revision: string, commands: readonly ScoreCommand[], plugins: WriteTracksCapture | null, options: MusicToolApplyOptions): NoDawToolOutcome
  {
    if (plugins === null) {
      return context.apply(revision, commands, "write_tracks", options);
    }

    if (context.plugins?.isCurrent(plugins.batch) !== true) {
      return { ok: false, error: "The project changed while the plugin sounds were captured; nothing was applied." };
    }

    const details = { ...options.details, pluginSounds: plugins.batch.assigned, guidance: PluginSoundGuidance.of(plugins.batch.assigned) };

    return context.apply(revision, [...commands, ...plugins.batch.commands], "write_tracks", { ...options, projectEdit: plugins.batch.projectEdit, details });
  }
}
