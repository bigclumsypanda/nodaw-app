import { MAX_PLAN_GAIN_DB, PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { PerformedScratch } from "@/Domain/Music/Expansion/Types/PerformedTypes";

import { SCRATCH_RECORD_SECONDS } from "../Config/ScratchDeckConfig";
import type { ScratchDeckSource } from "../Interfaces/ScratchDeckSource";
import type { ScratchTrackInput } from "../Interfaces/ScratchTrackInput";
import { KitSamplesBinding } from "./KitSamplesBinding";

export class ScratchRecordSource
{
  static library(input: ScratchTrackInput, hit: PerformedScratch, sample: string): { readonly deck: ScratchDeckSource; readonly levelDb: number } | string
  {
    if (sample.startsWith("plugin/")) {
      return `\`${sample}\` is a plugin sound; freeze its track or scratch a library sound`;
    }

    const resolution = SoundPresetCatalog.resolveWithContent(sample, input.track.role, input.sources.content);

    if (resolution.substitution !== null) {
      return `\`${sample}\` is not an installed sound (find_sounds lists them)`;
    }

    if (resolution.dependency !== null) {
      input.sources.packRefs.set(resolution.dependency.id, { id: resolution.dependency.id, version: resolution.dependency.version, hash: resolution.dependency.hash });
    }

    if (resolution.preset.sample !== undefined) {
      return { deck: { source: resolution.preset.sample, cueSeconds: hit.from }, levelDb: resolution.gainDb };
    }

    const instrument = structuredClone(resolution.preset.instrument);

    if (resolution.path !== null && typeof instrument.params === "object" && instrument.params !== null) {
      instrument.params = instrument.kind === "kit" ? KitSamplesBinding.bind(instrument, resolution.path) : { ...(instrument.params as Record<string, unknown>), path: resolution.path };
    }

    const lift = Math.max(0, Math.min(resolution.gainDb, MAX_PLAN_GAIN_DB - instrument.gainDb));

    instrument.gainDb += lift;

    return {
      deck: {
        source: {
          instrument,
          pitches: [...hit.notes],
          velocity: 100,
          heldFrames: Math.round(SCRATCH_RECORD_SECONDS.held * PLAN_SAMPLE_RATE),
          frames: Math.round(SCRATCH_RECORD_SECONDS.total * PLAN_SAMPLE_RATE),
        },
        cueSeconds: hit.from,
      },
      levelDb: resolution.gainDb - lift,
    };
  }
}
