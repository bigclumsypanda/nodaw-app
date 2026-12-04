import type { PlanPluginNode } from "@/Application/Audio/Interfaces/PlanPluginNode";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export class PlanPluginNodes
{
  static of(plan: RenderPlan): readonly PlanPluginNode[]
  {
    const inserts = (list: readonly InsertPlan[]): unknown[] => list.filter((insert) => insert.kind === "clapFx").map((insert) => insert.params);

    const params = [
      ...plan.tracks.filter((track) => track.instrument.kind === "clap").map((track) => track.instrument.params),
      ...plan.tracks.flatMap((track) => inserts(track.inserts)),
      ...plan.buses.flatMap((bus) => inserts(bus.inserts)),
      ...inserts(plan.master.inserts),
    ];

    return params.flatMap((entry) => {
      const record = (typeof entry === "object" && entry !== null ? entry : {}) as Readonly<Record<string, unknown>>;
      const node = record["node"];
      const plugin = record["pluginId"];

      return typeof node === "string" && typeof plugin === "string" ? [{ node, plugin }] : [];
    });
  }
}
