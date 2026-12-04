import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { PluginTrackInput } from "../Interfaces/PluginTrackInput";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { TrackPlanSources } from "../Interfaces/TrackPlanSources";

export class TrackPluginInputs
{
  static of(score: Score, track: string, sound: string, warnings: RenderPlanWarning[], sources: TrackPlanSources): PluginTrackInput
  {
    const plugins = sources.plugins ?? { installed: new Map(), sounds: [], frozen: [], locks: [] };

    return { score, performed: sources.performed, track, sound, sources: plugins, warnings, locks: sources.pluginLocks, fingerprints: sources.fingerprints };
  }
}
