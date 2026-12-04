import { FX_AIRWINDOWS, FX_DELAY_NOTES, FX_KINDS } from "@/Domain/Music/Score/Config/FxKinds";
import type { FxKind } from "@/Domain/Music/Score/Config/FxKinds";
import { FxStopPositions } from "@/Domain/Music/Score/Models/FxStopPositions";
import type { FxChainDef, FxEqBandDef, FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import { DELAY_SYNC_BEATS, MAX_DELAY_FRAMES, PLAN_SAMPLE_RATE } from "../Config/AudioPlanConfig";
import {
  AIRWINDOWS_KIND,
  CHORUS_KIND,
  COMPRESSOR_KIND,
  DELAY_KIND,
  LIMITER_KIND,
  PEQ_KIND,
  REVERB_KIND,
  SATURATION_KIND,
  STEREO_IMAGE_KIND,
  TRANSIENT_KIND,
  TREMOLO_KIND,
} from "../Config/DefaultMixChainConfig";
import { REVERB_SPACES } from "../Config/ReverbSpacesConfig";
import { TAPESTOP_KIND } from "../Config/SoundShapingConfig";
import type { FxChainCompilation } from "../Interfaces/FxChainCompilation";
import type { FxChainContext } from "../Interfaces/FxChainContext";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { TrackPlanSources } from "../Interfaces/TrackPlanSources";
import type { DelaySync } from "../Types/DelaySync";
import type { InsertPlan } from "../Types/InsertPlan";
import type { PeqBand } from "../Types/PeqBand";
import type { ReverbSpace } from "../Types/ReverbSpace";
import type { TapestopStop } from "../Types/TapestopStop";
import { SongBarTimeline } from "./SongBarTimeline";

export class FxChainCompiler
{
  private static readonly MONO_SPLIT_MIN_HZ = 40;
  private static readonly LOOKAHEAD_MS = 3;
  private static readonly MAX_STOP_FRAMES = 10 * PLAN_SAMPLE_RATE;
  private static readonly SHAPES = { bell: "peak", lowshelf: "lowShelf", highshelf: "highShelf", lowcut: "lowCut", highcut: "highCut" } satisfies Record<FxEqBandDef["shape"], PeqBand["shape"]>;

  static timeline(sources: Pick<TrackPlanSources, "performed" | "framesAt">): Pick<FxChainContext, "performed" | "framesAt">
  {
    return { performed: sources.performed, framesAt: sources.framesAt };
  }

  static compile(chain: FxChainDef | undefined, context: FxChainContext): FxChainCompilation
  {
    const inserts: InsertPlan[] = [];
    const slots = new Map<number, number>();
    const playing = (chain?.slots ?? []).map((slot, index) => ({ slot, index })).filter(({ slot }) => !slot.bypass);

    for (const { slot, index } of playing) {
      const insert = slot.kind === "plugin" ? context.plugin(`plugin/${slot.arg ?? ""}`, index) : FxChainCompiler.insert(slot, context);

      if (insert !== null) {
        slots.set(index, inserts.length);
        inserts.push(insert);
      }
    }

    const played = playing.map(({ slot }) => slot);
    const eqs = played.filter((slot) => slot.kind === "eq");

    return {
      inserts,
      slots,
      compressor: played.some((slot) => slot.kind === "comp"),
      lowCut: eqs.some((slot) => slot.params["hp"] !== undefined || slot.bands.some((band) => band.shape === "lowcut")),
      shelves: eqs.some((slot) => slot.bands.some((band) => band.shape === "lowshelf" || band.shape === "highshelf")),
    };
  }

  private static insert(slot: FxSlotDef, context: FxChainContext): InsertPlan | null
  {
    const value = (name: string): number => slot.params[name] ?? (FX_KINDS[slot.kind as FxKind]?.params as Record<string, { fallback: number }> | undefined)?.[name]?.fallback ?? 0;

    switch (slot.kind) {
      case "eq":
        return { kind: PEQ_KIND, params: { bands: FxChainCompiler.bands(slot) } };

      case "comp":
        return {
          kind: COMPRESSOR_KIND,
          params: {
            thresholdDb: value("thr"),
            ratio: value("ratio"),
            attackMs: value("att"),
            releaseMs: value("rel"),
            kneeDb: value("knee"),
            makeupDb: value("makeup"),
            mix: value("mix"),
            sidechain: slot.words["sc"] ?? null,
            metered: true,
          },
        };

      case "sat":
        return { kind: SATURATION_KIND, params: { driveDb: value("drive"), tone: value("tone"), mix: value("mix") } };

      case "transient":
        return { kind: TRANSIENT_KIND, params: { attack: value("attack"), sustain: value("sustain"), outputDb: value("out") } };

      case "chorus":
        return { kind: CHORUS_KIND, params: { voices: Math.round(value("voices")), rateHz: value("rate"), depthMs: value("depth"), spread: value("spread"), mix: value("mix") } };

      case "tremolo":
        return { kind: TREMOLO_KIND, params: { rateHz: value("rate"), depth: value("depth"), spread: value("spread") } };

      case "delay":
        return FxChainCompiler.delay(slot, value, context);

      case "reverb":
        return FxChainCompiler.reverb(slot, value, context);

      case "limit":
        return { kind: LIMITER_KIND, params: { ceilingDb: value("ceiling"), releaseMs: value("rel"), lookaheadMs: FxChainCompiler.LOOKAHEAD_MS } };

      case "width": {
        const mono = value("mono");

        return { kind: STEREO_IMAGE_KIND, params: { width: value("width"), monoBelowHz: mono <= 0 ? null : Math.max(FxChainCompiler.MONO_SPLIT_MIN_HZ, mono) } };
      }

      case "aw":
        return FxChainCompiler.airwindows(slot);

      case "tapestop":
        return FxChainCompiler.tapestop(slot, value, context);

      default:
        return null;
    }
  }

  private static tapestop(slot: FxSlotDef, value: (name: string) => number, context: FxChainContext): InsertPlan | null
  {
    const stops: TapestopStop[] = [];
    const ticks = value("beats") * context.performed.ticksPerQuarter;
    const dropped: string[] = [];

    for (const position of FxStopPositions.parse(slot.arg ?? "") ?? []) {
      const tick = SongBarTimeline.tickAt(context.performed, position);
      const label = `${position.bar}.${position.beat}`;

      if (tick === null) {
        dropped.push(label);
        continue;
      }

      const atFrame = context.framesAt(tick);
      const lengthFrames = Math.min(FxChainCompiler.MAX_STOP_FRAMES, Math.max(1, context.framesAt(tick + ticks) - atFrame));
      const previous = stops.at(-1);

      if (previous !== undefined && atFrame < previous.atFrame + previous.lengthFrames) {
        dropped.push(label);
        continue;
      }

      stops.push({ atFrame, lengthFrames });
    }

    if (dropped.length > 0) {
      context.warnings.push({
        kind: "fx",
        track: context.track,
        requested: "tapestop",
        resolved: "",
        reason: "unknown",
        message: `track \`${context.track}\`: tape stop at ${dropped.join(", ")} is left out (past the song's end, or inside the stop before).`,
      });
    }

    return stops.length === 0 ? null : { kind: TAPESTOP_KIND, params: { stops, curve: value("curve") } };
  }

  private static bands(slot: FxSlotDef): PeqBand[]
  {
    const cut = (shape: "lowCut" | "highCut", hz: number | undefined): PeqBand[] => (hz === undefined ? [] : [{ shape, hz, gainDb: 0, q: 0.71 }]);
    const bands = slot.bands.map((band) => ({ shape: FxChainCompiler.SHAPES[band.shape], hz: band.hz, gainDb: band.gainDb, q: band.q }));

    return [...cut("lowCut", slot.params["hp"]), ...bands, ...cut("highCut", slot.params["lp"])];
  }

  private static delay(slot: FxSlotDef, value: (name: string) => number, context: { readonly track: string; readonly tempo: number; readonly warnings: RenderPlanWarning[] }): InsertPlan
  {
    const ms = slot.params["ms"];
    const note = FX_DELAY_NOTES[slot.arg ?? "1/8"] ?? "1/8";
    const beatFrames = (60 / context.tempo) * PLAN_SAMPLE_RATE;
    const noteFrames = (DELAY_SYNC_BEATS[note] ?? 0.5) * beatFrames;
    const tooLong = ms === undefined && noteFrames > MAX_DELAY_FRAMES;
    const sync = ms === undefined && !tooLong ? (note as DelaySync) : null;
    const frames = Math.min(MAX_DELAY_FRAMES, Math.round(ms === undefined ? noteFrames : (ms * PLAN_SAMPLE_RATE) / 1000));

    if (tooLong) {
      context.warnings.push({
        kind: "fx",
        track: context.track,
        requested: `delay ${slot.arg ?? ""}`,
        resolved: "delay ms=2000",
        reason: "unknown-effect",
        message: `track \`${context.track}\`: a ${slot.arg ?? ""} delay at ${context.tempo} bpm is longer than two seconds; it plays two seconds.`,
      });
    }

    return {
      kind: DELAY_KIND,
      params: { frames: Math.max(1, frames), feedback: value("fb"), mix: value("mix"), damping: value("damp"), pingPong: slot.flags.includes("pingpong"), sync, bpm: context.tempo },
    };
  }

  private static reverb(slot: FxSlotDef, value: (name: string) => number, context: { readonly track: string; readonly warnings: RenderPlanWarning[] }): InsertPlan | null
  {
    const space = slot.arg ?? "";

    if (!Object.hasOwn(REVERB_SPACES, space)) {
      context.warnings.push({
        kind: "fx",
        track: context.track,
        requested: `reverb ${space}`,
        resolved: "",
        reason: "unknown-effect",
        message: `track \`${context.track}\`: reverb space \`${space}\` does not exist (${Object.keys(REVERB_SPACES).join(", ")}); the chain plays without it.`,
      });

      return null;
    }

    return {
      kind: REVERB_KIND,
      params: {
        space: space as ReverbSpace,
        room: value("room"),
        mix: value("mix"),
        predelayFrames: Math.round((value("pre") * PLAN_SAMPLE_RATE) / 1000),
        lowCutHz: value("lowcut"),
        highCutHz: value("highcut"),
      },
    };
  }

  private static airwindows(slot: FxSlotDef): InsertPlan | null
  {
    const algorithm = FX_AIRWINDOWS[slot.arg ?? ""];

    if (algorithm === undefined) {
      return null;
    }

    const values = Object.fromEntries(Object.entries(slot.params).filter(([name]) => name !== "mix"));

    return { kind: AIRWINDOWS_KIND, params: { algorithm: algorithm.algorithm, values, mix: slot.params["mix"] ?? 1 } };
  }
}
