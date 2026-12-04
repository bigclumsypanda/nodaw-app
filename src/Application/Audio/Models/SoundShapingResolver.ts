import type { SoundShapingOptions } from "@/Application/Audio/Interfaces/TrackChainOptions";
import type { SendPlan } from "@/Application/Audio/Types/SendPlan";
import type { StutterRate } from "@/Application/Audio/Types/StutterRate";
import type { MixEntry, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { FX_BUS_ID, MIN_AUDIBLE_SEND, ROOM_BUS_ID, sendGainDbFromSpace } from "../Config/AudioPlanConfig";
import { DEFAULT_STUTTER_RATE, STUTTER_RATES } from "../Config/SoundShapingConfig";
import { TrackMixParams } from "./TrackMixParams";

export class SoundShapingResolver
{
  static options(score: Score, track: string, mix: MixEntry | undefined): SoundShapingOptions | null
  {
    const lanes = SoundShapingResolver.laneTargets(score, track);

    const value = (key: string): number | null => {
      const set = TrackMixParams.unit(mix, key);

      if (set !== null && set > 0) {
        return set;
      }

      return lanes.has(key) ? (set ?? 0) : null;
    };

    const rate = mix?.params["stutter.rate"];

    const options: SoundShapingOptions = {
      filter: value("filter"),
      lowcut: value("lowcut"),
      gate: value("gate"),
      crush: value("crush"),
      stutter: value("stutter"),
      stutterRate: typeof rate === "string" && STUTTER_RATES.has(rate as StutterRate) ? (rate as StutterRate) : DEFAULT_STUTTER_RATE,
      stutterMode: mix?.params["stutter.mode"] === "repeat" ? "repeat" : "gate",
    };

    const any = [options.filter, options.lowcut, options.gate, options.crush, options.stutter].some((entry) => entry !== null);

    return any ? options : null;
  }

  static sends(score: Score, track: string, sends: readonly SendPlan[], room: number | null): SendPlan[]
  {
    const lanes = SoundShapingResolver.laneTargets(score, track);
    let result = [...sends];

    if ((room !== null && room > MIN_AUDIBLE_SEND) || lanes.has("room")) {
      result = [...result, { bus: ROOM_BUS_ID, gainDb: sendGainDbFromSpace(room ?? 0) }];
    }

    if (lanes.has("space") && !result.some((send) => send.bus === FX_BUS_ID)) {
      result = [{ bus: FX_BUS_ID, gainDb: sendGainDbFromSpace(0) }, ...result];
    }

    return result;
  }

  static laneTargets(score: Score, track: string): ReadonlySet<string>
  {
    return new Set(score.automation.filter((lane) => lane.track === track).map((lane) => lane.target));
  }
}
