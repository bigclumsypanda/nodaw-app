import { ScoreAutomationParser } from "@/Domain/Music/Score/Models/ScoreAutomationParser";
import { ScoreFxParser } from "@/Domain/Music/Score/Models/ScoreFxParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreClipAddressParser } from "@/Domain/Transactions/Models/ScoreClipAddressParser";

export class ScoreOutline
{
  static build(score: Score, revision: string, sounds: ReadonlyMap<string, string> = new Map<string, string>()): Record<string, unknown>
  {
    return {
      revision,
      header: ScorePrinter.headerFields(score.header),
      form: score.form.map((entry) => `${entry.variant === null ? entry.section : `${entry.section}/${entry.variant}`}${entry.occurrence > 1 ? `#${entry.occurrence}` : ""}:${entry.bars}`),
      chords: score.chords.map((line) => `${line.variant === null ? line.section : `${line.section}/${line.variant}`}: ${line.symbols.join(" | ")}`),
      tracks: score.tracks.map((track) =>
        `${track.name} role=${track.role} sound=${track.sound}${track.degrees === "major" ? " degrees=major" : ""}${track.articulation === null ? "" : ` articulation=${track.articulation}`}${
          track.chain === null ? "" : ` chain=${track.chain}`
        }`
      ),
      layers: score.layers.map((layer) =>
        `${layer.name} of ${layer.parent} level=${layer.level}${layer.sound === null ? "" : ` sound=${layer.sound}`}${layer.articulation === null ? "" : ` articulation=${layer.articulation}`}`
      ),
      patches: score.patches.map((patch) => ({
        id: patch.name,
        recipe: patch.text,
        usedBy: [...score.tracks, ...score.layers]
          .filter((entry) => entry.sound === `patch/${patch.name}`)
          .map((entry) => entry.name),
      })),
      sounds: [...sounds].map(([name, recipe]) => ({
        name,
        recipe,
        usedBy: [...score.tracks, ...score.layers]
          .filter((entry) => entry.sound === `sfx/${name}`)
          .map((entry) => entry.name),
      })),
      clips: ScoreOutline.clipsByTrack(score),
      macros: score.macros.map((macro) => {
        const range = macro.range === null ? "" : ` range=${macro.range}`;
        const curve = macro.curve === null ? "" : ` curve=${macro.curve}`;
        const def = macro.defaultValue === null ? "" : ` default=${macro.defaultValue}`;

        return `${macro.track}.${macro.name} = ${macro.target}${range}${curve}${def}`;
      }),
      mix: score.mix.map((entry) => `${entry.track} ${Object.entries(entry.params).map(([key, value]) => `${key}=${value}`).join(" ")}`),
      automation: score.automation.map((lane) => ScoreAutomationParser.print(lane).slice("auto ".length)),
      effects: score.effects.map((chain) => ScoreFxParser.print(chain).slice("fx ".length)),
      master: Object.entries(score.master).map(([key, value]) => `${key}=${value}`).join(" "),
      references: score.references.map((reference) => ({
        id: reference.name,
        audio: reference.asset ?? "not in the project",
        lufs: reference.lufs,
        lra: reference.lra,
        crest: reference.crestDb,
        width: reference.width,
      })),
    };
  }

  private static clipsByTrack(score: Score): Record<string, string[]>
  {
    const grouped: Record<string, string[]> = {};

    for (const clip of score.clips) {
      const at = ScoreClipAddressParser.format({
        track: clip.track,
        section: clip.section,
        occurrence: clip.occurrence,
        variant: clip.variant,
      });

      let body = "";

      if (clip.refTarget !== null) {
        body = `@${clip.refTarget}`;
      } else if (clip.pattern !== null) {
        body = `"${ScoreOutline.pattern(clip.pattern)}"`;
      }

      const params = Object.entries(clip.params).map(([key, value]) => `${key}=${value}`).join(" ");
      const line = [at, clip.kind, body, params].filter((part) => part !== "").join(" ");

      (grouped[clip.track] ??= []).push(line);
    }

    return grouped;
  }

  private static pattern(pattern: string): string
  {
    const collapsed = pattern.replace(/\s+/gu, " ").trim();

    return collapsed.length > 48 ? `${collapsed.slice(0, 45)}…` : collapsed;
  }
}
