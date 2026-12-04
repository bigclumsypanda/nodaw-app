import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { FX_CHAIN_BUS_PLAN_IDS } from "../Config/AudioPlanConfig";
import { FILTER_KIND, lowcutParams, lowpassParams } from "../Config/SoundShapingConfig";
import type { MixLaneChain } from "../Interfaces/MixLaneChain";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { TrackPlanSources } from "../Interfaces/TrackPlanSources";
import type { InsertPlan } from "../Types/InsertPlan";
import { FxChainCompiler } from "./FxChainCompiler";
import { PluginTrackResolver } from "./PluginTrackResolver";
import { TrackPluginInputs } from "./TrackPluginInputs";

export class MixFxChains
{
  static compile(
    score: Score,
    { warnings, roomBus, sources }: { readonly warnings: RenderPlanWarning[]; readonly roomBus: boolean; readonly sources: TrackPlanSources },
  ): { readonly buses: Readonly<Record<string, readonly InsertPlan[]>>; readonly master: readonly InsertPlan[]; readonly lanes: readonly MixLaneChain[] }
  {
    const buses: Record<string, readonly InsertPlan[]> = {};
    let master: readonly InsertPlan[] = [];
    const lanes: MixLaneChain[] = [];
    const owners = new Set([...score.effects.map((chain) => chain.target), ...score.automation.map((lane) => lane.track)]);

    for (const owner of owners) {
      const target = FxChainTarget.of(owner);

      if (target === null || target.kind === "track") {
        continue;
      }

      const chain = score.effects.find((candidate) => candidate.target === owner);

      const context = {
        track: owner,
        tempo: score.header.tempo,
        warnings,
        plugin: (sound: string, slot: number) => PluginTrackResolver.fxSlot(TrackPluginInputs.of(score, owner, sound, warnings, sources), slot),
        ...FxChainCompiler.timeline(sources),
      };

      const compiled = chain === undefined ? { inserts: [], slots: new Map<number, number>() } : FxChainCompiler.compile(chain, context);
      const laneChain = MixFxChains.withLaneFilters(score, owner, compiled.inserts, compiled.slots);

      lanes.push(laneChain);

      if (target.kind === "master") {
        master = laneChain.inserts;
        continue;
      }

      if (target.bus === "room" && !roomBus && chain !== undefined) {
        warnings.push(MixFxChains.silentRoom(owner));
      }

      buses[FX_CHAIN_BUS_PLAN_IDS[target.bus]] = laneChain.inserts;
    }

    return { buses, master, lanes };
  }

  private static withLaneFilters(score: Score, owner: string, chain: readonly InsertPlan[], fxSlots: ReadonlyMap<number, number>): MixLaneChain
  {
    const targets = new Set(score.automation.filter((lane) => lane.track === owner).map((lane) => lane.target));
    const inserts = [...chain];
    const lowcut = targets.has("lowcut") ? inserts.push({ kind: FILTER_KIND, params: lowcutParams(0) }) - 1 : null;
    const filter = targets.has("filter") ? inserts.push({ kind: FILTER_KIND, params: lowpassParams(0) }) - 1 : null;

    return { owner, inserts, fxSlots, filter, lowcut };
  }

  private static silentRoom(target: string): RenderPlanWarning
  {
    return {
      kind: "fx",
      track: target,
      requested: target,
      resolved: "",
      reason: "unknown-effect",
      message: `\`fx ${target}\` plays nothing until a track sends to the room bus (\`mix <track> room=0.3\`).`,
    };
  }
}
