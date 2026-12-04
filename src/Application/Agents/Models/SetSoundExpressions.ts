import { PluginExpressionEditor } from "@/Application/Plugins/Models/PluginExpressionEditor";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { PluginSoundBatch } from "../Interfaces/PluginSoundBatch";
import type { SetSoundExpression } from "../Types/SetSoundExpression";

export class SetSoundExpressions
{
  static plan(
    entries: ReadonlyArray<Record<string, unknown>>,
    context: { readonly score: Score; readonly project: ProjectFile | null; readonly batch: Pick<PluginSoundBatch, "assigned"> | null },
  ): { readonly expressions: readonly SetSoundExpression[]; readonly rejected: readonly string[] }
  {
    const expressions: SetSoundExpression[] = [];
    const rejected: string[] = [];

    for (const entry of entries) {
      const raw = entry["expression"] as Record<string, unknown> | undefined;

      if (raw === undefined) {
        continue;
      }

      const track = String(entry["track"]);
      const assigned = context.batch?.assigned.find((item) => item.track === track)?.sound;
      const sound = assigned ?? context.score.tracks.find((item) => item.name === track)?.sound ?? "";
      const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(sound);
      const known = assigned !== undefined || context.project?.pluginSounds.some((item) => match !== null && item.slug === match[1] && item.name === match[2]) === true;

      if (match === null || !known) {
        rejected.push(`track ${track}: expression applies to a plugin instrument sound; the track plays \`${sound || "nothing"}\``);
        continue;
      }

      expressions.push({ track, sound, control: { cc: raw["cc"] as number, fine: raw["fine"] === true } });
    }

    return { expressions, rejected };
  }

  static edit(expressions: readonly SetSoundExpression[]): (project: ProjectFile) => ProjectFile
  {
    return (project) =>
      expressions.reduce((current, item) => {
        const edited = PluginExpressionEditor.edit(current, item.sound, item.control);

        return typeof edited === "string" ? current : edited;
      }, project);
  }

  static details(expressions: readonly SetSoundExpression[]): Record<string, unknown>
  {
    return expressions.length === 0 ? {} : { pluginExpression: expressions.map((item) => ({ track: item.track, sound: item.sound, cc: item.control.cc, fine: item.control.fine })) };
  }
}
