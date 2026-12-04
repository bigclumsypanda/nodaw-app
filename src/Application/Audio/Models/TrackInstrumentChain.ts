import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { InstrumentChainRequest } from "../Interfaces/InstrumentChainRequest";
import type { TrackPlanSources } from "../Interfaces/TrackPlanSources";
import type { InsertPlan } from "../Types/InsertPlan";
import { InstrumentChainBuilder } from "./InstrumentChainBuilder";
import { PluginTrackResolver } from "./PluginTrackResolver";
import { TrackPluginInputs } from "./TrackPluginInputs";

export class TrackInstrumentChain
{
  static of(score: Score, request: InstrumentChainRequest, sources: TrackPlanSources): { inserts: InsertPlan[]; makeupDb: number }
  {
    if (request.requested?.startsWith("plugin/") === true) {
      return PluginTrackResolver.chain(TrackPluginInputs.of(score, request.track, request.requested, request.warnings, sources));
    }

    return InstrumentChainBuilder.forTrack(request);
  }
}
