import { AudioClipPlacement } from "../../Expansion/Models/AudioClipPlacement";
import { ClipExpander } from "../../Expansion/Models/ClipExpander";
import { DeterministicRandom } from "../../Expansion/Models/DeterministicRandom";
import { ExpandHelpers } from "../../Expansion/Models/ExpandHelpers";
import { ExpansionLimits } from "../../Expansion/Models/ExpansionLimits";
import { GrooveLibrary } from "../../Expansion/Models/GrooveLibrary";
import { MacroActivity } from "../../Expansion/Models/MacroActivity";
import { OccurrencePlanner } from "../../Expansion/Models/OccurrencePlanner";
import { ScratchClipExpander } from "../../Expansion/Models/ScratchClipExpander";
import { SectionHarmonies } from "../../Expansion/Models/SectionHarmonies";
import type { ClipExpandInput } from "../../Expansion/Types/ClipExpansion";
import type { ControlEvent, NoteEvent, PerformedAudioClip, PerformedLayer, PerformedMarker, PerformedScore, PerformedScratch } from "../../Expansion/Types/PerformedTypes";
import { SCORE_LIMITS } from "../../Score/Config/ScoreLimits";
import type { Score, ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { MidiPitch } from "../../Theory/Models/MidiPitch";

export class ExpansionEngine
{
  static expand(score: Score): PerformedScore
  {
    const diagnostics: ScoreDiagnostic[] = [...score.diagnostics];
    const notes: NoteEvent[] = [];
    const controls: ControlEvent[] = [];
    const markers: PerformedMarker[] = [];
    const audio: PerformedAudioClip[] = [];
    const scratches: PerformedScratch[] = [];
    const layers: PerformedLayer[] = score.layers.map((l) => ({ track: l.name, parent: l.parent, level: l.level }));
    const knownTracks = new Set<string>([...score.tracks.map((t) => t.name), ...score.layers.map((l) => l.name)]);
    const voicings = new Map<string, ReadonlyArray<number> | null>();
    const eventBudget = { remaining: SCORE_LIMITS.maxEvents };
    let eventId = 0;
    let tick = 0;
    let capped = false;
    const sounding = new Map<string, number>();

    diagnostics.push(...GrooveLibrary.diagnostics(score));

    for (const clip of score.clips) {
      if (!knownTracks.has(clip.track)) {
        diagnostics.push({
          line: clip.line,
          column: 1,
          code: "unknown-track",
          message: `Clip addresses unknown track \`${clip.track}\`.`,
          hint: "Declare it with a `track` line (or a `layer … of …` line) first.",
        });
      }
    }

    const refusal = ExpansionLimits.refusal(score);

    if (refusal !== null) {
      diagnostics.push(refusal);
    } else {
      for (const [index, entry] of score.form.entries()) {
        if (capped) {
          break;
        }

        const section = score.sections.find((s) => s.name === entry.section);
        const meterNum = section?.meterNum ?? score.header.meterNum;
        const meterDen = section?.meterDen ?? score.header.meterDen;
        const barTicks = Math.round(meterNum * (4 / meterDen) * 960);
        const keyTonic = section?.keyTonic ?? score.header.keyTonic;
        const keyMode = section?.keyMode ?? score.header.keyMode;
        const swing = score.header.swing;
        let tonicPc = MidiPitch.tonicPc(keyTonic);

        if (tonicPc === null) {
          diagnostics.push({
            line: section?.line ?? 1,
            column: 1,
            code: "impossible-reference",
            message: `Unknown tonic \`${keyTonic}\`.`,
            hint: "Write the key as e.g. `D:dorian`, `C:major`, `F#:mixolydian`.",
          });

          tonicPc = 0;
        }

        markers.push({ section: entry.section, variant: entry.variant, occurrence: entry.occurrence, startTick: tick, bars: entry.bars });

        const harmonies = SectionHarmonies.of(score, entry, tonicPc, diagnostics);
        const { planned, diagnostics: planDiagnostics } = OccurrencePlanner.plan(score.clips, entry);
        diagnostics.push(...planDiagnostics);

        for (const item of planned) {
          if (item.clip.kind === "audio") {
            const playing = `${item.clip.track}:${item.clip.line}`;

            if (item.clip.occurrence === null && tick < (sounding.get(playing) ?? -1)) {
              continue;
            }

            const following = AudioClipPlacement.following(score, index);

            sounding.set(playing, AudioClipPlacement.endTick(score, index, tick, item.clip));
            audio.push(AudioClipPlacement.of(item.clip, entry, { startTick: tick, barTicks, tempo: section?.tempo ?? score.header.tempo, meterNum, meterDen, keyTonic, keyMode, following }));
            continue;
          }

          if (item.clip.kind === "scratch") {
            capped = ScratchClipExpander.collect(
              item.clip,
              entry,
              { startTick: tick, barTicks, tempo: section?.tempo ?? score.header.tempo, tonicPc, budget: eventBudget },
              scratches,
              diagnostics,
              capped,
            );

            continue;
          }

          const trackDef = score.tracks.find((t) => t.name === item.clip.track);
          const layerDef = score.layers.find((l) => l.name === item.clip.track);
          const parentDef = layerDef === undefined ? undefined : score.tracks.find((t) => t.name === layerDef.parent);
          const degreesMajor = (trackDef ?? parentDef)?.degrees === "major";

          const input: ClipExpandInput = {
            clip: item.clip,
            track: item.clip.track,
            role: (trackDef ?? parentDef)?.role ?? "",
            songFeel: { name: score.header.feel, amount: score.header.feelAmount },
            section: entry.section,
            occurrence: entry.occurrence,
            variant: entry.variant,
            startTick: tick,
            barTicks,
            bars: entry.bars,
            harmonies,
            tonicPc,
            mode: keyMode,
            degreesMajor,
            swing,
            meterNum,
            tempo: section?.tempo ?? score.header.tempo,
            namespace: item.namespace,
            fillEvery: ExpansionEngine.fillEvery(item.clip),
            previousVoicing: voicings.get(item.clip.track) ?? null,
            eventIdStart: eventId,
            eventBudget,
          };

          const out = ClipExpander.expand(input);
          diagnostics.push(...out.diagnostics);

          if (item.clip.kind === "chord") {
            voicings.set(item.clip.track, out.closingVoicing);
          }

          for (const note of [...out.notes, ...out.controls]) {
            if (notes.length + controls.length >= SCORE_LIMITS.maxEvents) {
              capped = ExpansionLimits.reportCapped(diagnostics, item.clip.line, capped);
              break;
            }

            if (note.kind === "note") {
              notes.push(note);
            } else {
              controls.push(note);
            }
          }

          eventId = out.eventIdNext;

          if (capped || eventBudget.remaining <= 0) {
            capped = ExpansionLimits.reportCapped(diagnostics, item.clip.line, capped);
            break;
          }
        }

        tick += entry.bars * barTicks;
      }
    }

    const report = MacroActivity.report(score);
    diagnostics.push(...report.diagnostics);

    const events = [...notes, ...controls].sort((a, b) => a.onsetTick - b.onsetTick);

    return {
      ticksPerQuarter: 960,
      tempo: score.header.tempo,
      durationTicks: tick,
      events,
      audio,
      scratches,
      markers,
      layers,
      macros: report.macros,
      diagnostics,
      gen: score.header.gen,
      prng: DeterministicRandom.spec,
    };
  }

  private static fillEvery(clip: { params: Readonly<Record<string, string | number | boolean>> }): number | null
  {
    const raw = ExpandHelpers.strParam(clip.params, "fill", "");
    const match = /^every:(\d+)$/.exec(raw);

    if (match === null) {
      return null;
    }

    const every = Number(match[1]);

    return Number.isFinite(every) && every > 0 ? every : null;
  }
}
