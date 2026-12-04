import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreCommandApplier } from "@/Domain/Transactions/Models/ScoreCommandApplier";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export class NewTrackRoles
{
  static problem(score: Score, entries: readonly Record<string, unknown>[]): string | null
  {
    const missing = entries.find((entry) => !NewTrackRoles.exists(score, String(entry["track"])) && typeof entry["role"] !== "string");

    if (missing === undefined) {
      return null;
    }

    return `Track \`${String(missing["track"])}\` does not exist yet; give its role (bass, pad, keys, lead, arp, drums or fx) in the same entry to create it. Nothing was applied.`;
  }

  static create(score: Score, entries: readonly Record<string, unknown>[], content: ContentLookup): { readonly score: Score; readonly commands: readonly ScoreCommand[] }
  {
    const commands: ScoreCommand[] = [];
    let next = score;

    for (const entry of entries) {
      const track = String(entry["track"]);
      const role = entry["role"];

      if (typeof role !== "string" || NewTrackRoles.exists(next, track)) {
        continue;
      }

      const command: ScoreCommand = { kind: "setTrack", track, role, sound: SoundPresetCatalog.resolveWithContent(null, role, content).preset.id };
      const result = ScoreCommandApplier.apply(next, command);

      next = result.error === undefined ? result.score : next;
      commands.push(command);
    }

    return { score: next, commands };
  }

  private static exists(score: Score, track: string): boolean
  {
    return score.tracks.some((candidate) => candidate.name === track) || score.layers.some((candidate) => candidate.name === track);
  }
}
