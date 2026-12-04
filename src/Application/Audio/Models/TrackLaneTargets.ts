import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { FX_BUS_ID, ROOM_BUS_ID, sendGainDbFromSpace } from "../Config/AudioPlanConfig";
import { BITCRUSH_KIND, FILTER_KIND, filterCutoffHz, GATE_KIND, lowcutHz, STUTTER_KIND } from "../Config/SoundShapingConfig";
import type { PlacedLaneTarget } from "../Interfaces/PlacedLaneTarget";
import type { TrackPlan } from "../Types/TrackPlan";
import { FxParamPlan } from "./FxParamPlan";

export class TrackLaneTargets
{
  static resolve(score: Score, target: string, track: TrackPlan, fxSlots: ReadonlyMap<number, number> | undefined): PlacedLaneTarget | null
  {
    const place = (planTarget: PlacedLaneTarget["target"], value: (value: number) => number, exp = false): PlacedLaneTarget => ({ owner: track.id, scope: null, target: planTarget, exp, value });

    const insert = (find: (kind: string, params: unknown) => boolean, param: "cutoffHz" | "amount", convert: (value: number) => number, exp: boolean): PlacedLaneTarget | null => {
      const slot = track.inserts.map((candidate) => find(candidate.kind, candidate.params)).lastIndexOf(true);

      return slot === -1 || slot > 255 ? null : place({ insert: { slot, param } }, convert, exp);
    };

    const send = (bus: string): PlacedLaneTarget | null => {
      const slot = track.sends.findIndex((candidate) => candidate.bus === bus);

      return slot === -1 ? null : place({ sendDb: { slot } }, sendGainDbFromSpace);
    };

    const mode = (params: unknown): unknown => (params as { mode?: unknown } | null)?.mode;
    const identity = (value: number): number => value;

    switch (target) {
      case "level":
        return place("gainDb", (value) => track.gainDb + value);
      case "pan":
        return place("pan", (value) => Math.max(-1, Math.min(1, value)));
      case "space":
        return send(FX_BUS_ID);
      case "room":
        return send(ROOM_BUS_ID);
      case "filter":
        return insert((kind, params) => kind === FILTER_KIND && mode(params) === "lowpass", "cutoffHz", filterCutoffHz, true);
      case "lowcut":
        return insert((kind, params) => kind === FILTER_KIND && mode(params) === "highpass", "cutoffHz", lowcutHz, true);
      case "gate":
        return insert((kind) => kind === GATE_KIND, "amount", identity, false);
      case "crush":
        return insert((kind) => kind === BITCRUSH_KIND, "amount", identity, false);
      case "stutter":
        return insert((kind) => kind === STUTTER_KIND, "amount", identity, false);
      default:
        return TrackLaneTargets.effect(score, target, track, fxSlots);
    }
  }

  private static effect(score: Score, target: string, track: TrackPlan, fxSlots: ReadonlyMap<number, number> | undefined): PlacedLaneTarget | null
  {
    if (!FxParamTarget.is(target)) {
      return null;
    }

    const address = FxParamTarget.resolve(target, score.effects.find((chain) => chain.target === track.id));
    const slot = typeof address === "string" ? undefined : fxSlots?.get(address.index);
    const param = typeof address === "string" ? null : FxParamPlan.param(address);

    if (typeof address === "string" || slot === undefined || slot > 255 || param === null) {
      return null;
    }

    return { owner: track.id, scope: null, target: { insert: { slot, param } }, exp: FxParamPlan.exponential(address), value: (value) => value };
  }
}
