import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { VinylCue } from "@/Application/Audio/Types/VinylCue";
import type { VinylParams } from "@/Application/Audio/Types/VinylParams";
import type { VinylPoint } from "@/Application/Audio/Types/VinylPoint";
import { ScratchGestureCurves } from "@/Domain/Music/Expansion/Models/ScratchGestureCurves";
import type { PerformedScratch } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { TrackDef } from "@/Domain/Music/Score/Types/ScoreAst";

import { PROJECT_SAMPLE_PATH } from "../Config/SampleSourceConfig";
import { SCRATCH_DECK_LIMITS } from "../Config/ScratchDeckConfig";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { ScratchDeckSource } from "../Interfaces/ScratchDeckSource";
import type { ScratchTrackInput } from "../Interfaces/ScratchTrackInput";
import { ScratchRecordSource } from "./ScratchRecordSource";
import { TakeClipRequests } from "./TakeClipRequests";

export class ScratchTrackResolver
{
  static resolve(input: ScratchTrackInput): InstrumentPlan | null
  {
    const hits = input.sources.performed.scratches.filter((hit) => hit.track === input.track.name).sort((left, right) => left.onsetTick - right.onsetTick);

    if (hits.length === 0) {
      return null;
    }

    const params: VinylParams = { sources: [], cues: [], motion: [], fader: [] };
    const reported = new Set<string>();

    const say = (key: string, warning: RenderPlanWarning): void => {
      if (!reported.has(key)) {
        reported.add(key);
        input.warnings.push(warning);
      }
    };

    hits.forEach((hit, index) => {
      if (Math.max(params.motion.length + hit.curves.motion.length, params.fader.length + hit.curves.fader.length) + 1 > SCRATCH_DECK_LIMITS.points) {
        say(
          "points",
          ScratchTrackResolver.warning(
            input.track,
            hit.sample ?? input.track.sound,
            `track \`${input.track.name}\`: a scratch track plays at most ${SCRATCH_DECK_LIMITS.points} curve points; its gestures from ${hit.section} occurrence ${hit.occurrence} on are left out.`,
          ),
        );

        return;
      }

      const source = ScratchTrackResolver.source(input, hit, hits, say);

      if (source === null) {
        return;
      }

      const key = JSON.stringify(source.deck.source);
      let deck = params.sources.findIndex((known) => JSON.stringify(known) === key);

      if (deck === -1) {
        if (params.sources.length >= SCRATCH_DECK_LIMITS.sources) {
          say(
            `sources`,
            ScratchTrackResolver.warning(
              input.track,
              hit.sample ?? input.track.sound,
              `track \`${input.track.name}\`: a scratch track plays at most ${SCRATCH_DECK_LIMITS.sources} recordings; \`${hit.sample ?? input.track.sound ?? ""}\` is left out.`,
            ),
          );

          return;
        }

        params.sources.push(source.deck.source);
        deck = params.sources.length - 1;
      }

      const start = input.sources.framesAt(hit.onsetTick);
      const next = hits[index + 1];
      const until = next === undefined ? Number.POSITIVE_INFINITY : input.sources.framesAt(next.onsetTick);
      const frame = (at: number): number => Math.min(until, start + Math.round(at * PLAN_SAMPLE_RATE));
      const level = Math.min(SCRATCH_DECK_LIMITS.fader, Math.pow(10, (hit.gainDb + source.levelDb) / 20));
      const cue: VinylCue = { frame: start, source: deck, position: (source.deck.cueSeconds + hit.curves.startOffset) * PLAN_SAMPLE_RATE };
      const motion: VinylPoint[] = hit.curves.motion.map((point) => ({ frame: frame(point.at), value: point.value }));
      const fader: VinylPoint[] = hit.curves.fader.map((point) => ({ frame: frame(point.at), value: point.value * level }));

      params.cues.push(cue);
      params.motion.push(...motion, { frame: frame(hit.seconds), value: 0 });
      params.fader.push(...fader, { frame: frame(hit.seconds), value: 0 });
    });

    return { kind: "vinyl", gainDb: 0, params };
  }

  private static source(
    input: ScratchTrackInput,
    hit: PerformedScratch,
    hits: readonly PerformedScratch[],
    say: (key: string, warning: RenderPlanWarning) => void,
  ): { readonly deck: ScratchDeckSource; readonly levelDb: number } | null
  {
    const sample = hit.sample ?? (input.track.sound === "" ? null : input.track.sound);

    if (sample === null) {
      say("none", ScratchTrackResolver.warning(input.track, "", `track \`${input.track.name}\`: a scratch clip needs \`sample=\` or a sample sound on the track; its gestures are silent.`));

      return null;
    }

    if (sample.startsWith("asset:")) {
      const name = sample.slice("asset:".length);

      if (!input.sources.samples.has(name)) {
        say(sample, ScratchTrackResolver.warning(input.track, sample, `track \`${input.track.name}\`: project sample \`${name}\` is not in the project; its gestures are silent.`));

        return null;
      }

      return { deck: { source: `${PROJECT_SAMPLE_PATH}${name}`, cueSeconds: hit.from }, levelDb: 0 };
    }

    if (sample.startsWith("take:")) {
      const deck = ScratchTrackResolver.takeStem(input, hit, hits, say);

      return deck === null ? null : { deck, levelDb: 0 };
    }

    const library = ScratchRecordSource.library(input, hit, sample);

    if (typeof library === "string") {
      say(sample, ScratchTrackResolver.warning(input.track, sample, `track \`${input.track.name}\`: ${library}; its gestures are silent.`));

      return null;
    }

    return library;
  }

  private static takeStem(input: ScratchTrackInput, hit: PerformedScratch, hits: readonly PerformedScratch[], say: (key: string, warning: RenderPlanWarning) => void): ScratchDeckSource | null
  {
    const name = (hit.sample ?? "").slice("take:".length);
    const declared = input.score.takes.find((take) => take.name === name);
    const take = declared === undefined ? null : (input.sources.takes?.take(declared.file) ?? null);
    const key = `${hit.sample ?? ""}:${hit.stem}:${hit.from}`;

    if (take === null) {
      say(key, ScratchTrackResolver.warning(input.track, hit.sample ?? "", `track \`${input.track.name}\`: take \`${name}\` is not an audio file of this project; its gestures are silent.`));

      return null;
    }

    const reach = hits
      .filter((other) => other.sample === hit.sample && other.stem === hit.stem && other.from === hit.from)
      .reduce((longest, other) => Math.max(longest, other.curves.startOffset + ScratchTrackResolver.farthest(other)), 0);

    const bars = Math.max(1, Math.ceil((reach + 0.5) / 2));
    const placement = { bars, tempo: 120, meterNum: 4, meterDen: 4, keyTonic: "C", keyMode: "major", params: { warp: "off", offset: hit.from, bars }, following: [] };
    const plan = TakeClipRequests.plan(take, { take: name, stem: hit.stem }, placement);

    if (plan === null) {
      input.sources.takeNeeds.analyses.add(take.sha256);
      say(key, ScratchTrackResolver.warning(input.track, hit.sample ?? "", `track \`${input.track.name}\`: take ${name} is not analyzed yet; its scratches play once it is.`, "take-preparing"));

      return null;
    }

    const request = plan.ok ? TakeClipRequests.request(take.sha256, plan) : null;

    if (request === null) {
      say(
        key,
        ScratchTrackResolver.warning(
          input.track,
          hit.sample ?? "",
          `track \`${input.track.name}\`: the ${hit.stem} of take ${name} cannot be scratched${plan.ok ? "" : ` (${plan.reason})`}.`,
          "take-refused",
        ),
      );

      return null;
    }

    const prepared = input.sources.takes?.prepared(TakeClipRequests.key(request));

    if (prepared === undefined) {
      input.sources.takeNeeds.clips.set(TakeClipRequests.key(request), request);

      say(
        key,
        ScratchTrackResolver.warning(
          input.track,
          hit.sample ?? "",
          `track \`${input.track.name}\`: the ${hit.stem} of take ${name} is being prepared; its scratches play once ready.`,
          "take-preparing",
        ),
      );

      return null;
    }

    return { source: prepared.path, cueSeconds: 0 };
  }

  private static farthest(hit: PerformedScratch): number
  {
    let farthest = 0;

    for (let index = 2; index <= hit.curves.motion.length; index += 1) {
      farthest = Math.max(farthest, ScratchGestureCurves.travel(hit.curves.motion.slice(0, index)));
    }

    return farthest;
  }

  private static warning(track: TrackDef, requested: string, message: string, reason: RenderPlanWarning["reason"] = "unknown"): RenderPlanWarning
  {
    return { kind: requested.startsWith("take:") ? "take" : "soundSubstitution", track: track.name, requested, resolved: "", reason, message };
  }
}
