import type { InsertParamsUpdate } from "@/Application/Audio/Types/InsertParamsUpdate";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { InsertScope } from "@/Application/Audio/Types/InsertScope";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export class InsertParamsDiffer
{
  static kinds(inserts: readonly InsertPlan[]): readonly string[]
  {
    return inserts.map((insert) => insert.kind);
  }

  static updates(previous: RenderPlan, next: RenderPlan): InsertParamsUpdate[]
  {
    const updates: InsertParamsUpdate[] = [];

    for (const [index, track] of next.tracks.entries()) {
      updates.push(...InsertParamsDiffer.chain("track", track.id, previous.tracks[index]?.inserts ?? [], track.inserts));
    }

    for (const [index, bus] of next.buses.entries()) {
      updates.push(...InsertParamsDiffer.chain("bus", bus.id, previous.buses[index]?.inserts ?? [], bus.inserts));
    }

    updates.push(...InsertParamsDiffer.chain("master", "", previous.master.inserts, next.master.inserts));

    return updates;
  }

  private static chain(scope: InsertScope, owner: string, before: readonly InsertPlan[], after: readonly InsertPlan[]): InsertParamsUpdate[]
  {
    return after.flatMap((insert, index) => {
      const old = before[index];

      if (old === undefined || JSON.stringify(old.params) === JSON.stringify(insert.params)) {
        return [];
      }

      return [{ scope, owner, index, params: insert.params }];
    });
  }
}
