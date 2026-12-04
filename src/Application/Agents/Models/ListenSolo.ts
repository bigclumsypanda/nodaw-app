import { PlanHashing } from "@/Application/Audio/Models/PlanHashing";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { MusicToolCompilation } from "../Interfaces/MusicToolCompilation";

export class ListenSolo
{
  static tracks(score: Score, tracks: readonly string[]): ReadonlySet<string>
  {
    const named = new Set(tracks);

    return new Set([...named, ...score.layers.filter((layer) => named.has(layer.parent)).map((layer) => layer.name)]);
  }

  static async recompiled(compile: () => Promise<MusicToolCompilation>, soloed: ReadonlySet<string> | null): Promise<MusicToolCompilation>
  {
    const compilation = await compile();

    return compilation.ok && soloed !== null ? { ...compilation, plan: ListenSolo.plan(compilation.plan, soloed) } : compilation;
  }

  static plan(plan: RenderPlan, soloed: ReadonlySet<string>): RenderPlan
  {
    const solo = { ...plan, tracks: plan.tracks.map((track) => (soloed.has(track.id) ? { ...track, solo: true } : track)) };

    return { ...solo, hash: PlanHashing.planHash(solo) };
  }
}
