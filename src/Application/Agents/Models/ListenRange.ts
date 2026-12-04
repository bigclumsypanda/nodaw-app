import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import { LoopRangeResolver } from "@/Application/Audio/Models/LoopRangeResolver";
import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import type { NoteEvent, PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { MAX_ANALYSIS_FRAMES } from "../Config/ListenStripConfig";
import type { ListenRangeRequest, ListenRangeResult } from "../Interfaces/ListenRangeRequest";

export class ListenRange
{
  private static readonly SOUND_TAIL_FRAMES = 48_000;
  private static readonly DEFAULT_WINDOW_MS = 1_000;

  static resolve(score: Score, performed: PerformedScore, request: ListenRangeRequest): ListenRangeResult
  {
    const tempo = TempoMapBuilder.build(score, performed);
    const hasSection = request.section !== null && request.section !== undefined;
    const hasBars = (request.fromBar !== null && request.fromBar !== undefined) || (request.toBar !== null && request.toBar !== undefined);
    const hasMs = (request.fromMs !== null && request.fromMs !== undefined) || (request.toMs !== null && request.toMs !== undefined);
    const hasSound = request.sound !== null && request.sound !== undefined && request.sound.trim() !== "";
    const modes = [hasSection, hasBars, hasMs, hasSound].filter(Boolean).length;

    if (modes > 1) {
      return { ok: false, error: "use one addressing mode: `section`/`occurrence`/`variant`, `fromBar`/`toBar`, `fromMs`/`toMs` or `sound`." };
    }

    if (hasSound) {
      return ListenRange.resolveSound(score, performed, request.sound ?? "", tempo);
    }

    if (hasMs) {
      return ListenRange.resolveMilliseconds(request, tempo);
    }

    if (hasSection) {
      const section = request.section;
      const candidates = performed.markers.filter((marker) => marker.section === section);

      if (candidates.length === 0) {
        const known = [...new Set(performed.markers.map((marker) => marker.section))].join(", ");

        return { ok: false, error: `unknown section \`${section}\`; known sections: ${known}.` };
      }

      const occurrences = [...new Set(candidates.map((marker) => marker.occurrence))].sort((left, right) => left - right);
      const variants = [...new Set(candidates.map((marker) => marker.variant).filter((variant): variant is string => variant !== null))];
      const occurrence = request.occurrence ?? null;
      const variant = request.variant ?? null;

      if (occurrence !== null && !occurrences.includes(occurrence)) {
        return { ok: false, error: `section \`${section}\` has no occurrence #${occurrence}; valid occurrences: ${occurrences.map((value) => `#${value}`).join(", ")}.` };
      }

      if (variant !== null && !variants.includes(variant)) {
        const valid = variants.length === 0 ? "(none; the base variant is unmarked)" : variants.join(", ");

        return { ok: false, error: `section \`${section}\` has no variant \`${variant}\`; valid variants: ${valid}.` };
      }

      const range = LoopRangeResolver.resolve(score, performed, {
        section,
        occurrence: occurrence ?? undefined,
        variant: variant ?? undefined,
      });

      if (range === null) {
        return { ok: false, error: `cannot resolve section \`${section}\`${occurrence === null ? "" : `#${occurrence}`}${variant === null ? "" : `/${variant}`}.` };
      }

      const label = [section, occurrence === null ? "" : `#${occurrence}`, variant === null ? "" : `/${variant}`].join("");

      return { ok: true, fromFrame: range.startFrame, toFrame: range.endFrame, label };
    }

    if (hasBars) {
      const fromBar = request.fromBar ?? 1;
      const toBar = request.toBar ?? null;

      if (fromBar < 1 || (toBar !== null && toBar < fromBar)) {
        return { ok: false, error: "bars must be 1-based and ordered (fromBar <= toBar)." };
      }

      const ticksPerBar = Math.max(1, score.header.meterNum * performed.ticksPerQuarter);
      const fromFrame = tempo.framesAt((fromBar - 1) * ticksPerBar);
      const toFrame = toBar === null ? tempo.durationFrames : Math.min(tempo.framesAt(toBar * ticksPerBar), tempo.durationFrames);

      if (toFrame <= fromFrame) {
        return { ok: false, error: "the requested bar range is outside the song." };
      }

      return { ok: true, fromFrame, toFrame, label: toBar === null ? `bars ${fromBar}–end` : `bars ${fromBar}–${toBar}` };
    }

    const first = performed.markers[0];

    if (first !== undefined) {
      const second = performed.markers[1] ?? null;
      const fromFrame = tempo.framesAt(first.startTick);
      const toFrame = second === null ? tempo.durationFrames : tempo.framesAt(second.startTick);
      const label = [first.section, first.occurrence > 1 ? `#${first.occurrence}` : "", first.variant === null ? "" : `/${first.variant}`].join("");

      return { ok: true, fromFrame, toFrame, label };
    }

    return { ok: true, fromFrame: 0, toFrame: Math.min(tempo.durationFrames, MAX_ANALYSIS_FRAMES), label: "start" };
  }

  private static resolveSound(score: Score, performed: PerformedScore, reference: string, tempo: ReturnType<typeof TempoMapBuilder.build>): ListenRangeResult
  {
    const name = reference.trim().replace(/^sfx\//u, "");

    const placed = new Set(
      [...score.tracks, ...score.layers]
        .filter((entry) => entry.sound === `sfx/${name}` || entry.sound === name)
        .map((entry) => entry.name),
    );

    if (placed.size === 0) {
      return { ok: false, error: `sound \`sfx/${name}\` is not placed on any track; assign it with set_sound; make_sfx reports an unplaced variant's metrics.` };
    }

    const notes = performed.events
      .filter((event): event is NoteEvent => event.kind === "note" && placed.has(event.source.track))
      .sort((left, right) => left.onsetTick - right.onsetTick);

    const first = notes[0];

    if (first === undefined) {
      return { ok: false, error: `tracks using \`sfx/${name}\` (${[...placed].join(", ")}) have no notes in the current score.` };
    }

    const fromFrame = tempo.framesAt(first.onsetTick);
    const toFrame = Math.min(tempo.framesAt(first.onsetTick + first.durationTicks) + ListenRange.SOUND_TAIL_FRAMES, tempo.durationFrames);

    if (toFrame <= fromFrame) {
      return { ok: false, error: `the first \`sfx/${name}\` event is outside the song.` };
    }

    return { ok: true, fromFrame, toFrame, label: `sfx/${name} @ ${(fromFrame / PLAN_SAMPLE_RATE).toFixed(2)} s` };
  }

  private static resolveMilliseconds(request: ListenRangeRequest, tempo: ReturnType<typeof TempoMapBuilder.build>): ListenRangeResult
  {
    const fromMs = request.fromMs ?? 0;
    const toMs = request.toMs ?? fromMs + ListenRange.DEFAULT_WINDOW_MS;

    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs < 0 || toMs <= fromMs) {
      return { ok: false, error: "milliseconds must be finite, 0-based and ordered (fromMs < toMs)." };
    }

    const fromFrame = Math.round((fromMs / 1_000) * PLAN_SAMPLE_RATE);
    const toFrame = Math.min(Math.round((toMs / 1_000) * PLAN_SAMPLE_RATE), tempo.durationFrames);

    if (toFrame <= fromFrame) {
      return { ok: false, error: "the requested time range is outside the song." };
    }

    return { ok: true, fromFrame, toFrame, label: `t ${(fromFrame / PLAN_SAMPLE_RATE).toFixed(2)}–${(toFrame / PLAN_SAMPLE_RATE).toFixed(2)} s` };
  }
}
