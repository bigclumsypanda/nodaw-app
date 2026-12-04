import { ROOM_BUS_ID } from "../Config/AudioPlanConfig";
import { HEAVY_REVERB_SPACES, LIGHT_AMP_SIZE, LIGHT_MAX_VOICES, LIGHT_POLYPHONY_KINDS, LIGHT_REVERB_SPACE } from "../Config/PlaybackQualityConfig";
import type { PlaybackQuality } from "../Interfaces/PlaybackQuality";
import type { InsertPlan } from "../Types/InsertPlan";
import type { InstrumentPlan } from "../Types/InstrumentPlan";
import type { RenderPlan } from "../Types/RenderPlan";
import { PlanHashing } from "./PlanHashing";

export class PlaybackQualityReducer
{
  static reduce(plan: RenderPlan, quality: PlaybackQuality): RenderPlan
  {
    if (quality === "high") {
      return plan;
    }

    const light = quality === "light";
    const lighter = (inserts: readonly InsertPlan[]): InsertPlan[] => (light ? inserts.map((insert) => PlaybackQualityReducer.insert(insert)) : [...inserts]);

    const reduced: RenderPlan = {
      ...plan,
      tracks: plan.tracks.map((track) => ({
        ...track,
        instrument: light ? PlaybackQualityReducer.instrument(track.instrument) : track.instrument,
        sends: track.sends.filter((send) => send.bus !== ROOM_BUS_ID),
        inserts: lighter(track.inserts),
      })),
      buses: plan.buses.filter((bus) => bus.id !== ROOM_BUS_ID).map((bus) => ({ ...bus, inserts: lighter(bus.inserts) })),
      master: { ...plan.master, inserts: lighter(plan.master.inserts) },
    };

    return { ...reduced, hash: PlanHashing.planHash(reduced) };
  }

  private static instrument(instrument: InstrumentPlan): InstrumentPlan
  {
    const params = instrument.params;

    if (!LIGHT_POLYPHONY_KINDS.has(instrument.kind) || typeof params !== "object" || params === null) {
      return instrument;
    }

    const voices = (params as Record<string, unknown>)["voices"];

    if (typeof voices !== "number" || voices <= LIGHT_MAX_VOICES) {
      return instrument;
    }

    return { ...instrument, params: { ...params, voices: LIGHT_MAX_VOICES } };
  }

  private static insert(insert: InsertPlan): InsertPlan
  {
    if (typeof insert.params !== "object" || insert.params === null) {
      return insert;
    }

    const params = insert.params as Record<string, unknown>;

    const space = params["space"];

    if (insert.kind === "reverb" && typeof space === "string" && HEAVY_REVERB_SPACES.has(space)) {
      return { ...insert, params: { ...params, space: LIGHT_REVERB_SPACE } };
    }

    if (insert.kind === "amp" && typeof params["size"] === "number") {
      return { ...insert, params: { ...params, size: LIGHT_AMP_SIZE } };
    }

    return insert;
  }
}
