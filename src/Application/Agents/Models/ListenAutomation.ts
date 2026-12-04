import { FX_CHAIN_BUS_PLAN_IDS } from "@/Application/Audio/Config/AudioPlanConfig";
import type { AutomationLane } from "@/Application/Audio/Types/AutomationLane";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export class ListenAutomation
{
  static report(plan: RenderPlan, from: number, to: number): { automation?: string[] }
  {
    const inRange = (lane: AutomationLane): number => lane.points.filter((point) => point.frame >= from && point.frame <= to).length;
    const moving = plan.automation.filter((lane) => inRange(lane) > 0);

    if (moving.length === 0) {
      return {};
    }

    return { automation: moving.map((lane) => `${ListenAutomation.owner(lane)} ${ListenAutomation.targetName(lane.target)}: ${inRange(lane)} points`) };
  }

  private static owner(lane: AutomationLane): string
  {
    if (lane.scope === "master") {
      return "master";
    }

    const bus = Object.entries(FX_CHAIN_BUS_PLAN_IDS).find(([, id]) => id === lane.track)?.[0] ?? lane.track;

    return lane.scope === "bus" ? `bus:${bus}` : lane.track;
  }

  private static targetName(target: AutomationLane["target"]): string
  {
    return typeof target === "string" ? target : JSON.stringify(target);
  }
}
