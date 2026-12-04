import {
  AUTOMIX_BYPASSED_RATIO,
  AUTOMIX_EQ_BANDS,
  AUTOMIX_FLAT_BAND,
  HPF_BELOW_LOWEST_NOTE,
  HPF_BELOW_LOWEST_NOTE_ALONE,
  HPF_CEILING_HZ,
  HPF_MIN_HZ,
  MASKING_CUT_Q,
  TILT_SHELF_HZ,
  TILT_SHELF_Q,
} from "@/Application/Audio/Config/AutoMixConfig";
import { COMPRESSOR_KIND, HPF_KIND, PEQ_KIND, ROLE_CHANNEL_CHAIN } from "@/Application/Audio/Config/DefaultMixChainConfig";
import type { AutoMixCompressor } from "@/Application/Audio/Interfaces/AutoMixCompressor";
import type { AutoMixCut } from "@/Application/Audio/Interfaces/AutoMixCut";
import type { AutoMixTrackContext } from "@/Application/Audio/Interfaces/AutoMixTrackContext";
import type { CompressorParams } from "@/Application/Audio/Types/CompressorParams";
import type { HpfParams } from "@/Application/Audio/Types/HpfParams";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { PeqBand } from "@/Application/Audio/Types/PeqBand";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";

export class AutoMixChannel
{
  static hpfHz(role: string, lowestMidi: number | null, sharedLowEnd: boolean): number | null
  {
    const ceiling = HPF_CEILING_HZ[role];
    const spec = ROLE_CHANNEL_CHAIN[role];

    if (ceiling === undefined || spec === undefined || spec.hpf === null || lowestMidi === null) {
      return null;
    }

    const fundamental = 440 * 2 ** ((lowestMidi - 69) / 12);
    const below = sharedLowEnd ? HPF_BELOW_LOWEST_NOTE : HPF_BELOW_LOWEST_NOTE_ALONE;

    return Math.round(Math.max(HPF_MIN_HZ, Math.min(ceiling, fundamental * below)));
  }

  static apply(track: TrackPlan, context: AutoMixTrackContext, decision: { hpfHz: number | null; compressor: AutoMixCompressor | null; cuts: readonly AutoMixCut[]; tiltDb: number }): void
  {
    const spec = ROLE_CHANNEL_CHAIN[context.role];

    if (spec === undefined) {
      return;
    }

    const hpfIndex = spec.hpf === null ? null : context.instrumentInserts;
    const eqEnd = context.instrumentInserts + (spec.hpf === null ? 0 : 1) + (spec.eq === null ? 0 : 1);
    const compressorIndex = spec.compressor === null ? null : eqEnd;
    const inserts = [...track.inserts];

    // Back to front, so earlier positions stay valid.
    if (compressorIndex !== null && decision.compressor !== null) {
      AutoMixChannel.compressor(inserts, compressorIndex, decision.compressor);
    }

    if (!context.autoOff) {
      inserts.splice(eqEnd, 0, { kind: PEQ_KIND, params: { bands: AutoMixChannel.bands(decision.cuts, decision.tiltDb) } });
    }

    if (hpfIndex !== null && decision.hpfHz !== null && inserts[hpfIndex]?.kind === HPF_KIND) {
      inserts[hpfIndex] = { kind: HPF_KIND, params: { ...(inserts[hpfIndex].params as HpfParams), cutoffHz: decision.hpfHz } };
    }

    track.inserts = inserts;
  }

  private static compressor(inserts: InsertPlan[], index: number, decision: AutoMixCompressor): void
  {
    const insert = inserts[index];

    if (insert?.kind !== COMPRESSOR_KIND) {
      return;
    }

    if (decision.kind === "removed") {
      inserts[index] = { kind: COMPRESSOR_KIND, params: { ...(insert.params as CompressorParams), ratio: AUTOMIX_BYPASSED_RATIO } };

      return;
    }

    inserts[index] = { kind: COMPRESSOR_KIND, params: { ...(insert.params as CompressorParams), thresholdDb: decision.thresholdDb } };
  }

  private static bands(cuts: readonly AutoMixCut[], tiltDb: number): PeqBand[]
  {
    const bands: PeqBand[] = cuts.map((cut) => ({ shape: "peak", hz: cut.hz, gainDb: cut.gainDb, q: MASKING_CUT_Q }));

    if (tiltDb !== 0) {
      bands.push({ shape: "highShelf", hz: TILT_SHELF_HZ, gainDb: tiltDb, q: TILT_SHELF_Q });
    }

    while (bands.length < AUTOMIX_EQ_BANDS) {
      bands.push({ ...AUTOMIX_FLAT_BAND });
    }

    return bands;
  }
}
