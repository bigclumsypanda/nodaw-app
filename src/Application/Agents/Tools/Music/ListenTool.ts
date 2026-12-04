import { MAX_DESCRIBE, MAX_DESCRIBE_CHARS } from "../../Config/ListenPerceptionConfig";
import { PRE_ROLL_FRAMES, SPECTROGRAM_HEIGHT, STRIP_HEIGHT, STRIP_WIDTH } from "../../Config/ListenStripConfig";
import type { ListenView } from "../../Interfaces/ListenStripInput";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { ListenAnalysisRunner } from "../../Models/ListenAnalysisRunner";
import { ListenAutomation } from "../../Models/ListenAutomation";
import { ListenBackingMeasure } from "../../Models/ListenBackingMeasure";
import { ListenEventWindowReport } from "../../Models/ListenEventWindowReport";
import { ListenFindings } from "../../Models/ListenFindings";
import { ListenHarmonyTracks } from "../../Models/ListenHarmonyTracks";
import { ListenPerceptionStep } from "../../Models/ListenPerceptionStep";
import { ListenRange } from "../../Models/ListenRange";
import { ListenSolo } from "../../Models/ListenSolo";
import { ListenStripBuilder } from "../../Models/ListenStripBuilder";
import { ListenStripImage } from "../../Models/ListenStripImage";
import { ListenWindow } from "../../Models/ListenWindow";
import type { MusicToolContext } from "../../Models/MusicToolContext";

import { AgentToolValidation } from "../AgentToolValidation";

export class ListenTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "listen",
    description:
      "Render a range and inspect it: a piano-roll/spectrogram/waveform strip of the real render plus findings (faults, contract violations, observations with confidence). Call after edits; the revision and plan hash say which score was heard. Without a range it renders the first section. Only when the user asks whether the render sounds like a description, pass `describe` (their words plus a contrast) for perceptual scores from the optional perception pack: quality, enjoyment and text matches, with changes since the last listen of the range. They are coarse model opinions, not a target: DSP findings come first.",
    inputSchema: AgentToolValidation.objectSchema({
      section: { type: "string", description: "Section to listen to, e.g. `B`." },
      occurrence: { type: "integer", minimum: 1, description: "Form occurrence number." },
      variant: { type: "string", description: "Variant to listen to." },
      fromBar: { type: "integer", minimum: 1, description: "First bar (1-based) when no section is given." },
      toBar: { type: "integer", minimum: 1, description: "Last bar (inclusive); defaults to the end of the song." },
      fromMs: { type: "number", minimum: 0, description: "Start of a millisecond window (event windows for SFX), e.g. 0." },
      toMs: { type: "number", minimum: 0, description: "End of the millisecond window; defaults to fromMs + 1000." },
      sound: { type: "string", description: "Measure the first event window of a placed `sfx/<name>` sound instead of a musical range." },
      tracks: { type: "array", items: { type: "string" }, description: "Render these tracks alone (with their layers): strip, metrics and findings describe them; mix findings are left out." },
      loop: { type: "boolean", description: "With section: the section must loop (game music); it is rendered twice and the seam is checked." },
      view: { type: "string", enum: ["strip", "pianoroll", "spectrogram", "waveform"], description: "Panel layout; `strip` is the default combined view." },
      describe: {
        type: "array",
        maxItems: MAX_DESCRIBE,
        items: { type: "string", maxLength: MAX_DESCRIBE_CHARS },
        description: "Descriptions to score the render against (perception pack); an empty list asks for the quality scores alone.",
      },
    }),
    validateFields: (input) => {
      if (input["loop"] !== undefined && typeof input["loop"] !== "boolean") {
        return "loop must be a boolean";
      }

      if (input["occurrence"] !== undefined && (typeof input["occurrence"] !== "number" || !Number.isInteger(input["occurrence"]) || input["occurrence"] < 1)) {
        return "occurrence must be a positive integer";
      }

      for (const key of ["fromBar", "toBar"]) {
        const value = input[key];

        if (value !== undefined && (typeof value !== "number" || !Number.isInteger(value) || value < 1)) {
          return `${key} must be a positive integer`;
        }
      }

      for (const key of ["fromMs", "toMs"]) {
        const value = input[key];

        if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
          return `${key} must be a non-negative finite number`;
        }
      }

      const sound = input["sound"];

      if (sound !== undefined && (typeof sound !== "string" || sound.trim() === "")) {
        return "sound must be a non-empty string";
      }

      const tracks = input["tracks"];

      if (tracks !== undefined && (!Array.isArray(tracks) || tracks.some((entry) => !AgentToolValidation.nonEmptyString(entry)))) {
        return "tracks must be an array of track ids";
      }

      const describeProblem = ListenPerceptionStep.validate(input["describe"]);

      if (describeProblem !== null) {
        return describeProblem;
      }

      const view = input["view"];

      if (view !== undefined && (typeof view !== "string" || !["strip", "pianoroll", "spectrogram", "waveform"].includes(view))) {
        return "view must be strip, pianoroll, spectrogram or waveform";
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...ListenTool.definition,
      handle: async (input, handler) => {
        const validation = ListenTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        // Read afresh after each await: a stopped turn or another song opened meanwhile returns nothing.
        const stamp = context.compiler.stamp();
        const stopped = (): string | null => context.compiler.stopped(stamp, handler.signal, "listen canceled");
        const compilation = await context.mixedCompilation(handler.signal, stamp);

        if (!compilation.ok) {
          return { ok: false, error: compilation.error };
        }

        const { score, performed, plan, framesAt } = compilation;
        const section = typeof input["section"] === "string" ? input["section"] : null;

        const range = ListenRange.resolve(score, performed, {
          section,
          occurrence: typeof input["occurrence"] === "number" ? input["occurrence"] : null,
          variant: typeof input["variant"] === "string" ? input["variant"] : null,
          fromBar: typeof input["fromBar"] === "number" ? input["fromBar"] : null,
          toBar: typeof input["toBar"] === "number" ? input["toBar"] : null,
          fromMs: typeof input["fromMs"] === "number" ? input["fromMs"] : null,
          toMs: typeof input["toMs"] === "number" ? input["toMs"] : null,
          sound: typeof input["sound"] === "string" ? input["sound"] : null,
        });

        if (!range.ok) {
          return { ok: false, error: range.error };
        }

        const tracks = Array.isArray(input["tracks"]) ? input["tracks"].map(String) : null;
        const knownTracks = new Set([...plan.tracks.map((track) => track.id)]);

        if (tracks !== null) {
          const unknown = tracks.filter((track) => !knownTracks.has(track));

          if (unknown.length > 0) {
            return { ok: false, error: `unknown track${unknown.length === 1 ? "" : "s"} ${unknown.map((track) => `\`${track}\``).join(", ")}; known tracks: ${[...knownTracks].join(", ")}.` };
          }
        }

        const soloed = tracks === null ? null : ListenSolo.tracks(score, tracks);
        const heard = soloed === null ? plan : ListenSolo.plan(plan, soloed);
        const view = (typeof input["view"] === "string" ? input["view"] : "strip") as ListenView;
        const describe = Array.isArray(input["describe"]) ? input["describe"].map(String) : null;
        const perceptionTexts = ListenPerceptionStep.texts(context, describe);
        const analysisPort = context.analysisPort();
        const { toFrame, clamped, seamPeriod, analysisToFrame, note } = ListenWindow.of(range, section !== null && input["loop"] === true);
        let analysisNote = note;

        const listened = await ListenAnalysisRunner.listen(context, analysisPort, {
          request: {
            plan: heard,
            fromFrame: range.fromFrame,
            toFrame: analysisToFrame,
            preRollFrames: PRE_ROLL_FRAMES,
            periodFrames: seamPeriod ?? undefined,
            spectrogramWidth: STRIP_WIDTH,
            spectrogramHeight: SPECTROGRAM_HEIGHT,
            ...(perceptionTexts === null ? {} : { describe: perceptionTexts }),
          },
          planHash: heard.hash,
          recompile: () => ListenSolo.recompiled(() => context.compiler.mixed(snapshot.score, handler.signal, stamp), soloed),
          ...(handler.signal === undefined ? {} : { signal: handler.signal }),
        });

        const analysis = listened.analysis;

        analysisNote = listened.note ?? analysisNote;

        const backing = await ListenBackingMeasure.measure({ score, performed, plan, framesAt, takes: context.compiler.takes, stems: context.compiler.stems, signal: handler.signal });
        const stop = stopped();

        if (stop !== null) {
          return { ok: false, error: stop };
        }

        const findings = ListenFindings.build({
          plan,
          score,
          performed,
          fromFrame: range.fromFrame,
          toFrame,
          framesAt,
          metrics: analysis?.metrics ?? null,
          dependencyIds: context.dependencyIds(),
          loopRequested: seamPeriod !== null,
          harmonyTracks: ListenHarmonyTracks.of(score),
          residualMasking: compilation.automix.residualMasking,
          master: compilation.automix.master,
          takes: context.compiler.takes,
          mixTracks: compilation.automix.tracks,
          backing,
          solo: tracks,
        });

        if (seamPeriod !== null) {
          analysisNote = `${analysisNote === null ? "" : `${analysisNote}; `}two periods rendered for the loop-seam metric`;
        }

        const svg = ListenStripBuilder.build({
          revision: snapshot.revision,
          planHash: plan.hash,
          label: seamPeriod === null ? range.label : `${range.label} ×2`,
          fromFrame: range.fromFrame,
          toFrame: analysisToFrame,
          plan,
          performed,
          score,
          analysis,
          tracks,
          view,
          width: STRIP_WIDTH,
          height: STRIP_HEIGHT,
          framesAt,
        });

        const strip = await ListenStripImage.render(analysisPort, svg);
        const image = strip.image;

        analysisNote = strip.failure === null ? analysisNote : `${analysisNote === null ? "" : `${analysisNote}; `}${strip.failure}`;

        const late = stopped();

        if (late !== null) {
          return { ok: false, error: late };
        }

        const perception = ListenPerceptionStep.outcome(context, { describe, value: analysis?.perception, planHash: plan.hash, range: `${range.label}@${range.fromFrame}-${analysisToFrame}` });

        const summary = `${tracks === null ? "" : `Solo of ${tracks.join(", ")}: `}${findings.summary}${ListenEventWindowReport.summary(ListenEventWindowReport.read(analysis?.metrics ?? null))}${
          analysisNote === null ? "" : ` (${analysisNote})`
        }${perception?.summary ?? ""}`;

        return {
          ok: true,
          summary,
          data: {
            revision: snapshot.revision,
            planHash: plan.hash,
            ...(tracks === null ? {} : { solo: tracks }),
            method: analysis?.method ?? "analysis-v1",
            range: { fromFrame: range.fromFrame, toFrame: analysisToFrame, label: range.label, clamped, seamPeriodFrames: seamPeriod },
            eventWindow: ListenEventWindowReport.read(analysis?.metrics ?? null),
            findings: findings.findings,
            ...ListenAutomation.report(plan, range.fromFrame, analysisToFrame),
            ...(perception === null ? {} : { perception: perception.block }),
            warnings: context.currentWarnings(),
            subject: `listen ${range.label}`,
            ...(image === null ? {} : { image, requestedDimensions: { width: STRIP_WIDTH, height: STRIP_HEIGHT } }),
          },
        };
      },
    };
  }
}
