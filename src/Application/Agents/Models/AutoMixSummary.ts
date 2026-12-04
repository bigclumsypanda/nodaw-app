import type { AutoMasterReport } from "@/Application/Audio/Interfaces/AutoMasterReport";
import type { AutoMixDecision } from "@/Application/Audio/Interfaces/AutoMixDecision";
import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";

export class AutoMixSummary
{
  static song(report: AutoMixReport | null): Readonly<Record<string, unknown>> | null
  {
    if (report === null) {
      return null;
    }

    const master = AutoMixSummary.master(report.master);

    if (!report.enabled) {
      return { enabled: false, master };
    }

    return { enabled: true, profile: report.profile, tracks: report.tracks.map((decision) => AutoMixSummary.track(decision)), master };
  }

  static master(master: AutoMasterReport): Readonly<Record<string, unknown>>
  {
    return {
      tone: master.tone,
      state: master.state,
      ...(master.reference === null ? { profile: master.profile } : { reference: master.reference }),
      ...(master.bands.length === 0 ? {} : { eq: master.bands.map((band) => `${band.gainDb > 0 ? "+" : ""}${band.gainDb} dB @ ${band.hz} Hz`) }),
      loudness: `${master.loudness.gainDb} dB (${master.loudness.source}) toward ${master.loudness.targetLufs} LUFS`,
      glue: master.glue,
      ...(master.width === 1 ? {} : { width: master.width }),
      monoBelowHz: master.monoBelowHz,
    };
  }

  static track(decision: AutoMixDecision): Readonly<Record<string, unknown>>
  {
    const compressor = decision.compressor;

    return {
      track: decision.track,
      role: decision.role,
      state: decision.state,
      ...(decision.trimDb === 0 ? {} : { trimDb: decision.trimDb }),
      ...(compressor === null ? {} : { compressor: compressor.kind === "adaptive" ? `threshold ${compressor.thresholdDb} dB` : `removed (crest ${compressor.crestDb} dB)` }),
      ...(decision.hpfHz === null ? {} : { hpfHz: decision.hpfHz }),
      ...(decision.tiltDb === 0 ? {} : { tiltDb: decision.tiltDb }),
      ...(decision.cuts.length === 0 ? {} : { cuts: decision.cuts.map((cut) => `${cut.gainDb} dB at ${cut.hz} Hz under ${cut.against}`) }),
      ...(decision.pan === null ? {} : { pan: decision.pan }),
      ...(decision.optedOut.length === 0 ? {} : { off: decision.optedOut }),
    };
  }
}
