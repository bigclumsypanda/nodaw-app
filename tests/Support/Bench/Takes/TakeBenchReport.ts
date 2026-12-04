import type { TakeBenchResult } from "./TakeBenchResult";

export class TakeBenchReport
{
  static markdown(label: string, results: readonly TakeBenchResult[]): string
  {
    const mark = (ok: boolean): string => (ok ? "✓" : "✗");
    const value = (score: number | null): string => (score === null ? "—" : score.toFixed(2));

    const rows = results.map((result) =>
      [
        result.song,
        `${result.tempo.found.toFixed(1)} / ${result.tempo.truth} ${mark(result.tempo.ok)}`,
        `${result.meter.found} ${mark(result.meter.ok)}`,
        `${result.key.found} / ${result.key.truth} ${TakeBenchReport.keyMark(result.key)}`,
        value(result.chords.root),
        value(result.chords.exact),
        `${value(result.boundaries.f)} (${result.boundaries.found.join(",")} vs ${result.boundaries.truth.join(",")})`,
        value(result.kick),
        value(result.snare),
        result.form,
      ].join(" | ")
    );

    const mean = (values: readonly (number | null)[]): string => {
      const known = values.filter((entry): entry is number => entry !== null);

      return known.length === 0 ? "—" : (known.reduce((sum, entry) => sum + entry, 0) / known.length).toFixed(2);
    };

    const count = (values: readonly boolean[]): string => `${values.filter(Boolean).length}/${values.length}`;

    return [
      `# Take analysis benchmark: ${label}`,
      "",
      "Reference renders analyzed and read as score sketches, against the scores that made them. Tempo within 0.5 BPM, chords per bar (root; root and third), section starts within one bar, kick and snare onsets within 50 ms (F-measure).",
      "",
      "| Song | Tempo | Meter | Key | Chord root | Chord exact | Sections F | Kick F | Snare F | Sketch form |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
      ...rows.map((row) => `| ${row} |`),
      `| **All** | ${count(results.map((result) => result.tempo.ok))} | ${count(results.map((result) => result.meter.ok))} | ${count(results.map((result) => result.key.ok))} | ${
        mean(results.map((result) => result.chords.root))
      } | ${mean(results.map((result) => result.chords.exact))} | ${mean(results.map((result) => result.boundaries.f))} | ${mean(results.map((result) => result.kick))} | ${
        mean(results.map((result) => result.snare))
      } | |`,
      "",
    ].join("\n");
  }

  private static keyMark(key: TakeBenchResult["key"]): string
  {
    if (key.ok) {
      return "✓";
    }

    return key.relative ? "rel" : "✗";
  }
}
