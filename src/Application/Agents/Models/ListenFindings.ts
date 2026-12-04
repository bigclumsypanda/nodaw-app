import { LOUDNESS_TOLERANCE, RESIDUAL_MASKING_SHOWN, SAFETY_CEILING_DB, SEAM_DELTA_LIMIT, SEAM_RMS_LIMIT, STREAMING_TARGET_LUFS, WHOLE_SONG_SHARE } from "../Config/ListenFindingsConfig";
import type { ListenFinding } from "../Interfaces/ListenFinding";
import type { ListenFindingsInput } from "../Interfaces/ListenFindingsInput";
import { ListenObservations } from "./ListenObservations";
import { ListenSoundingTracks } from "./ListenSoundingTracks";
import { ListenTonalDistance } from "./ListenTonalDistance";
import { ListenVocalFollow } from "./ListenVocalFollow";

export class ListenFindings
{
  static build(input: ListenFindingsInput): { readonly findings: readonly ListenFinding[]; readonly summary: string }
  {
    const findings: ListenFinding[] = [];
    const range = { fromFrame: input.fromFrame, toFrame: input.toFrame, bar: null };
    const loudness = ListenFindings.record(input.metrics?.["loudness"]);

    const nonFinite = ListenFindings.number(loudness?.["nonFinite"]) ?? 0;

    if (nonFinite > 0) {
      findings.push({
        id: "non-finite",
        class: "fault",
        location: range,
        evidence: `${nonFinite} non-finite samples in the render`,
        confidence: 1,
      });
    }

    const truePeakDb = ListenFindings.number(loudness?.["truePeakDb"]);

    if (truePeakDb !== null && truePeakDb > SAFETY_CEILING_DB) {
      findings.push({
        id: "ceiling",
        class: "fault",
        location: range,
        evidence: `true peak ${truePeakDb.toFixed(2)} dBFS is above the ${SAFETY_CEILING_DB} dBFS ceiling`,
        confidence: 1,
      });
    }

    for (const dependency of input.plan.dependencies) {
      if (!input.dependencyIds.includes(dependency.id)) {
        findings.push({
          id: `missing:${dependency.id}`,
          class: "fault",
          location: range,
          evidence: `missing asset ${dependency.id}@${dependency.version} (not in the project lock)`,
          confidence: 1,
        });
      }
    }

    const seam = ListenFindings.record(input.metrics?.["seam"]);

    if (input.loopRequested && seam !== null) {
      const periodRms = ListenFindings.number(seam["periodRms"]) ?? 0;
      const delta = ListenFindings.number(seam["delta"]) ?? 0;

      if (periodRms > SEAM_RMS_LIMIT || delta > SEAM_DELTA_LIMIT) {
        findings.push({
          id: "seam",
          class: "contract",
          location: range,
          evidence: `loop seam is not seamless: period RMS ${(periodRms * 100).toFixed(1)}%, boundary jump ${delta.toFixed(3)}`,
          confidence: 0.9,
        });
      }
    }

    const target = input.score.master["target"];
    const integrated = ListenFindings.number(loudness?.["integratedLufs"]);

    const silent = loudness !== null
      && (ListenFindings.number(loudness["samplePeak"]) ?? 0) <= 0
      && integrated === null;

    const solo = input.solo ?? null;

    if (silent) {
      findings.push({
        id: "silent",
        class: "observation",
        location: range,
        evidence: solo === null ? "range is silent — nothing to analyze" : `${solo.join(", ")} ${solo.length === 1 ? "is" : "are"} silent in this range (solo render)`,
        confidence: 1,
      });
    }

    if (solo !== null) {
      findings.push(...ListenObservations.build(input), ...ListenFindings.signal(input, range, silent));

      return { findings, summary: ListenFindings.summarize(findings) };
    }

    if (target === "streaming" && integrated !== null && Math.abs(integrated - STREAMING_TARGET_LUFS) > LOUDNESS_TOLERANCE) {
      findings.push(ListenFindings.loudness(input, integrated, range));
    }

    findings.push(...ListenObservations.build(input));

    const tonal = ListenTonalDistance.finding(input.master, range);

    if (tonal !== null) {
      findings.push(tonal);
    }

    const sounding = ListenSoundingTracks.of(input.plan, input.fromFrame, input.toFrame);
    const maskings = input.residualMasking.filter((masking) => sounding.has(masking.track) && sounding.has(masking.by)).sort((left, right) => right.excessDb - left.excessDb);
    const rest = maskings.slice(RESIDUAL_MASKING_SHOWN);

    for (const masking of maskings.slice(0, RESIDUAL_MASKING_SHOWN)) {
      findings.push({
        id: `masking:${masking.track}:${masking.by}`,
        class: "observation",
        location: range,
        evidence:
          `${masking.track} is masked by ${masking.by} around ${masking.hz} Hz (${masking.excessDb} dB past the margin after the automatic cut); carve room in its chain (set_effects ${masking.by} eq ${masking.hz}:-3) or give ${masking.by} a different register, voicing or sound`,
        confidence: 0.6,
      });
    }

    if (rest.length > 0) {
      findings.push({
        id: "masking:more",
        class: "observation",
        location: range,
        evidence: `${rest.length} weaker masking pairs: ${rest.map((entry) => `${entry.by}→${entry.track}`).join(", ")}; doublings are often intended`,
        confidence: 0.4,
      });
    }

    findings.push(...ListenVocalFollow.findings({
      score: input.score,
      performed: input.performed,
      plan: input.plan,
      framesAt: input.framesAt,
      takes: input.takes ?? null,
      mix: input.mixTracks ?? [],
      backing: input.backing ?? null,
    }));

    findings.push(...ListenFindings.signal(input, range, silent));

    return { findings, summary: ListenFindings.summarize(findings) };
  }

  private static signal(input: ListenFindingsInput, range: ListenFinding["location"], silent: boolean): ListenFinding[]
  {
    const found: ListenFinding[] = [];
    const transients = input.metrics?.["transients"];

    if (Array.isArray(transients)) {
      const sharp = transients.filter((entry) => (ListenFindings.number(ListenFindings.record(entry)?.["strength"]) ?? 0) > 8);

      if (sharp.length > 0) {
        found.push({
          id: "transients",
          class: "observation",
          location: range,
          evidence: `${sharp.length} sharp transients (strength up to ${
            Math.round(Math.max(...sharp.map((entry) => ListenFindings.number(ListenFindings.record(entry)?.["strength"]) ?? 0)))
          }× the local flux) — check for unintended clicks`,
          confidence: 0.5,
        });
      }
    }

    const bands = ListenFindings.record(input.metrics?.["bands"]);

    if (bands !== null && !silent) {
      const high = ListenFindings.number(bands["highDb"]);
      const mid = ListenFindings.number(bands["midDb"]);
      const low = ListenFindings.number(bands["lowDb"]);

      if (high !== null && mid !== null && low !== null) {
        found.push({
          id: "bands",
          class: "observation",
          location: range,
          evidence: `band balance (per-bin average power, not band energy) low/mid/high ${low.toFixed(1)}/${mid.toFixed(1)}/${high.toFixed(1)} dB`,
          confidence: 0.4,
        });
      }
    }

    return found;
  }

  private static summarize(findings: readonly ListenFinding[]): string
  {
    if (findings.length === 0) {
      return "listen: no findings; nothing categorical to fix.";
    }

    const faults = findings.filter((finding) => finding.class === "fault").length;
    const contracts = findings.filter((finding) => finding.class === "contract").length;
    const observations = findings.filter((finding) => finding.class === "observation").length;
    const parts: string[] = [];

    if (faults > 0) {
      parts.push(`${faults} fault${faults === 1 ? "" : "s"} (${findings.find((finding) => finding.class === "fault")?.evidence})`);
    }

    if (contracts > 0) {
      parts.push(`${contracts} contract violation${contracts === 1 ? "" : "s"}`);
    }

    if (observations > 0) {
      parts.push(`${observations} observation${observations === 1 ? "" : "s"}`);
    }

    return `listen: ${parts.join("; ")}. Observations are not orders to fix.`;
  }

  private static loudness(input: ListenFindingsInput, integrated: number, range: ListenFinding["location"]): ListenFinding
  {
    const songFrames = input.framesAt(input.performed.durationTicks);
    const wholeSong = input.toFrame - input.fromFrame >= songFrames * WHOLE_SONG_SHARE;
    const override = input.score.master["loudness"];
    const measured = integrated.toFixed(1);
    let overrideNote = "";

    if (override !== undefined) {
      overrideNote = `; master loudness=${override} overrides the automatic gain: remove it (set_mix master loudness="") to let the automatic master reach the target`;
    }

    if (wholeSong) {
      return {
        id: "loudness",
        class: "contract",
        location: range,
        evidence: `integrated ${measured} LUFS misses the streaming target ${STREAMING_TARGET_LUFS} ±${LOUDNESS_TOLERANCE}${overrideNote}`,
        confidence: 0.9,
      };
    }

    const part = `this range plays at ${measured} LUFS; the ${STREAMING_TARGET_LUFS} LUFS target applies to the whole song (the automatic master sets it), so a part may sit below or above it`;

    return { id: "loudness", class: "observation", location: range, evidence: `${part}${overrideNote}`, confidence: 0.3 };
  }

  private static record(value: unknown): Record<string, unknown> | null
  {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
  }

  private static number(value: unknown): number | null
  {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
}
