import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { SOUND_CANDIDATE_DEFAULT_HEADER, SOUND_CANDIDATE_TAIL_MS } from "../Config/AgentInquiryConfig";
import type { SoundCandidateRequest } from "../Interfaces/SoundCandidateRequest";

export class SoundCandidatePlans
{
  // A name no song track takes: the plugin host reuses a running instance by its track.
  private static readonly TRACK = "offer-candidate";
  private static readonly SECTION = "A";

  static of(request: SoundCandidateRequest, content: ContentLookup): RenderPlan
  {
    const text = SoundCandidatePlans.score(request);
    const score = ScoreParser.parse({ text });

    if (score.diagnostics.length > 0) {
      throw new Error(score.diagnostics[0]?.message ?? "the phrase does not parse");
    }

    const performed = ExpansionEngine.expand(score);

    if (performed.diagnostics.length > 0) {
      throw new Error(performed.diagnostics[0]?.message ?? "the phrase does not expand");
    }

    if (!performed.events.some((event) => event.kind === "note")) {
      throw new Error("the phrase plays no notes");
    }

    const plugin = request.plugin;
    const plugins = plugin === null ? null : { installed: plugin.installed, sounds: [plugin.sound], frozen: [], locks: [] };
    const compiled = RenderPlanCompiler.compile({ score, performed, dependencies: [], content, plugins });
    const replaced = compiled.warnings.find((warning) => warning.kind === "soundSubstitution" || warning.kind === "pack");

    if (replaced !== undefined) {
      throw new Error(replaced.message);
    }

    return compiled.plan;
  }

  static milliseconds(plan: RenderPlan): number
  {
    return (plan.durationFrames / plan.sampleRate) * 1000 + SOUND_CANDIDATE_TAIL_MS;
  }

  static chordBars(chords: string): number
  {
    return chords.split("|").filter((bar) => bar.trim() !== "").length;
  }

  static header(score: string): string
  {
    return score.split("\n").find((line) => line.trimStart().startsWith("song "))?.trim() ?? SOUND_CANDIDATE_DEFAULT_HEADER;
  }

  private static score(request: SoundCandidateRequest): string
  {
    const { TRACK, SECTION } = SoundCandidatePlans;
    const bars = Math.max(request.bars, SoundCandidatePlans.chordBars(request.chords));

    const text = [
      request.header,
      `form ${SECTION}:${bars}`,
      `chords ${SECTION}: ${request.chords}`,
      `track ${TRACK} sound=${SoundCandidatePlans.reference(request)} role=${request.role}`,
      "",
    ].join("\n");

    const command: ScoreCommand = {
      kind: "setClip",
      address: { track: TRACK, section: SECTION, occurrence: null, variant: null },
      patch: {
        kind: request.clip.kind,
        ...(request.clip.pattern === undefined ? {} : { pattern: request.clip.pattern }),
        ...(request.clip.params === undefined ? {} : { params: request.clip.params }),
      },
    };

    const declare: ScoreCommand[] = request.plugin === null ? [] : [{ kind: "setPlugin", slug: request.plugin.sound.slug, id: request.plugin.sound.pluginId }];
    const outcome = ScoreTransactionEngine.applyBatch(text, [...declare, command]);

    if (!outcome.ok) {
      throw new Error(outcome.error);
    }

    return outcome.text;
  }

  private static reference(request: SoundCandidateRequest): string
  {
    return request.plugin === null ? request.sound : `plugin/${request.plugin.sound.slug}/${request.plugin.sound.name}`;
  }
}
