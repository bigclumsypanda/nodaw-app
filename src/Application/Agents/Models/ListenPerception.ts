import { DISTORTION_PROMPT, DISTORTION_RISE, MAX_DESCRIBE, MAX_DESCRIBE_CHARS, PERCEPTION_NOISE } from "../Config/ListenPerceptionConfig";
import type { PerceptionReading } from "../Interfaces/PerceptionReading";

export class ListenPerception
{
  static texts(describe: readonly string[]): string[]
  {
    const own = [...new Set(describe.map((text) => text.trim().slice(0, MAX_DESCRIBE_CHARS)).filter((text) => text !== ""))].slice(0, MAX_DESCRIBE);

    return [...own.filter((text) => text !== DISTORTION_PROMPT), DISTORTION_PROMPT];
  }

  static read(value: unknown, planHash: string): { readonly ok: true; readonly reading: PerceptionReading } | { readonly ok: false; readonly reason: string }
  {
    if (typeof value !== "object" || value === null) {
      return { ok: false, reason: "the perception model did not answer" };
    }

    const record = value as Readonly<Record<string, unknown>>;

    if (record["status"] !== "ok") {
      return { ok: false, reason: typeof record["reason"] === "string" ? record["reason"] : "the perception model is unavailable" };
    }

    const aesthetics = record["aesthetics"] as Readonly<Record<string, unknown>> | undefined;
    const quality = aesthetics?.["quality"];
    const enjoyment = aesthetics?.["enjoyment"];

    if (typeof quality !== "number" || typeof enjoyment !== "number" || !Array.isArray(record["similarity"])) {
      return { ok: false, reason: "the perception model answered in an unknown shape" };
    }

    const similarity: Record<string, number> = {};

    for (const entry of record["similarity"] as readonly { readonly text?: unknown; readonly score?: unknown }[]) {
      if (typeof entry.text === "string" && typeof entry.score === "number") {
        similarity[entry.text] = entry.score;
      }
    }

    return { ok: true, reading: { planHash, quality, enjoyment, similarity } };
  }

  static report(reading: PerceptionReading, previous: PerceptionReading | null): { readonly block: Record<string, unknown>; readonly summary: string }
  {
    const before = previous !== null && previous.planHash !== reading.planHash ? previous : null;
    const change = (now: number, then: number | undefined): number | null => (then === undefined ? null : ListenPerception.round(now - then));

    const matches = Object.entries(reading.similarity)
      .filter(([text]) => text !== DISTORTION_PROMPT)
      .sort((left, right) => right[1] - left[1])
      .map(([text, score]) => ({ text, score: ListenPerception.round(score), change: change(score, before?.similarity[text]) }));

    const distortion = reading.similarity[DISTORTION_PROMPT];
    const distortionChange = distortion === undefined ? null : change(distortion, before?.similarity[DISTORTION_PROMPT]);

    const block = {
      scale: "Audiobox Aesthetics 1..10 and CLAP similarity on mono audio: coarse model opinions; DSP findings come first, changes of the same range are what count",
      quality: ListenPerception.round(reading.quality),
      enjoyment: ListenPerception.round(reading.enjoyment),
      previous: before === null ? null : { quality: ListenPerception.round(before.quality), enjoyment: ListenPerception.round(before.enjoyment) },
      matches,
      distortionChange,
    };

    return { block, summary: ListenPerception.sentence(reading, before, matches, distortionChange) };
  }

  private static sentence(reading: PerceptionReading, before: PerceptionReading | null, matches: readonly { readonly text: string; readonly score: number }[], distortionChange: number | null): string
  {
    const scores = `production quality ${ListenPerception.scoreText(reading.quality, before?.quality)}, enjoyment ${ListenPerception.scoreText(reading.enjoyment, before?.enjoyment)}`;
    const matched = matches.length === 0 ? "" : `; matches ${matches.map((match) => `"${match.text}" ${match.score.toFixed(2)}`).join(" vs ")}`;
    const distortion = distortionChange !== null && distortionChange > DISTORTION_RISE ? "; sounds more distorted than before" : "";

    return ` Perception (coarse): ${scores}${matched}${distortion}.`;
  }

  private static scoreText(now: number, then: number | undefined): string
  {
    if (then === undefined) {
      return now.toFixed(1);
    }

    const delta = now - then;

    return Math.abs(delta) < PERCEPTION_NOISE ? `${now.toFixed(1)} (unchanged)` : `${now.toFixed(1)} (previous render ${then.toFixed(1)})`;
  }

  private static round(value: number): number
  {
    return Math.round(value * 100) / 100;
  }
}
