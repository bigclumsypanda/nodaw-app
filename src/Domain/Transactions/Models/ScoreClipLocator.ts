import { OccurrencePlanner } from "@/Domain/Music/Expansion/Models/OccurrencePlanner";
import { ClipLines } from "@/Domain/Music/Score/Models/ClipLines";
import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreClipLocation } from "../Interfaces/ScoreClipLocation";
import type { ScoreClipAddress } from "../Types/ScoreCommand";

export class ScoreClipLocator
{
  static locate(score: Score, address: ScoreClipAddress): ScoreClipLocation | { readonly error: string }
  {
    if (!score.tracks.some((track) => track.name === address.track) && !score.layers.some((layer) => layer.name === address.track)) {
      return { error: `Unknown track \`${address.track}\`.` };
    }

    const entries = score.form.filter((entry) => entry.section === address.section && (address.variant === null || entry.variant === address.variant));

    if (entries.length === 0) {
      return { error: `Unknown section \`${address.section}${address.variant === null ? "" : `/${address.variant}`}\` in the form.` };
    }

    const candidates = score.clips.filter((clip) => clip.track === address.track && clip.section === address.section);

    if (address.occurrence !== null) {
      const override = ClipLines.last(candidates, (clip) => clip.occurrence === address.occurrence);

      if (override !== undefined) {
        return { mode: "inPlace", clip: override };
      }

      const entry = entries.find((candidate) => candidate.occurrence === address.occurrence);

      if (entry === undefined) {
        return { error: `No \`${address.section}#${address.occurrence}\` occurrence in the form.` };
      }

      const { planned } = OccurrencePlanner.plan(score.clips, entry);
      const sounding = planned.find((plannedClip) => plannedClip.clip.track === address.track);
      const template = ClipLines.last(candidates, (clip) => clip.occurrence === null && clip.variant === (address.variant ?? null)) ?? null;

      return { mode: "override", template, base: sounding?.clip ?? null, occurrence: address.occurrence };
    }

    if (address.variant !== null) {
      const variantClip = ClipLines.last(candidates, (clip) => clip.occurrence === null && clip.variant === address.variant);

      if (variantClip !== undefined) {
        return { mode: "inPlace", clip: variantClip };
      }

      const template = ClipLines.last(candidates, (clip) => clip.occurrence === null && clip.variant === null);

      if (template === undefined) {
        return { mode: "create", clip: null };
      }

      if (template.kind === "ref") {
        const concrete = ScoreClipLocator.resolveRef(score, entries[0]?.occurrence ?? 1, address.track, address.section);

        if (concrete === null) {
          return { error: `Reference \`@${template.refTarget ?? ""}\` resolves to nothing.` };
        }

        return { mode: "replace", ref: template, clip: { ...concrete, occurrence: null, variant: address.variant } };
      }

      return { mode: "variant", template, variant: address.variant };
    }

    const template = ClipLines.last(candidates, (clip) => clip.occurrence === null && clip.variant === null);

    if (template === undefined) {
      if (candidates.length > 0) {
        return { error: `\`${address.track}\` in \`${address.section}\` exists only as an occurrence override or variant; address it explicitly.` };
      }

      return { mode: "create", clip: null };
    }

    if (template.kind === "ref") {
      const concrete = ScoreClipLocator.resolveRef(score, entries[0]?.occurrence ?? 1, address.track, address.section);

      if (concrete === null) {
        return { error: `Reference \`@${template.refTarget ?? ""}\` resolves to nothing.` };
      }

      return { mode: "replace", ref: template, clip: { ...concrete, occurrence: null, variant: null } };
    }

    return { mode: "inPlace", clip: template };
  }

  private static resolveRef(score: Score, occurrence: number, track: string, section: string): ClipLine | null
  {
    const entry = score.form.find((formEntry) => formEntry.section === section && formEntry.occurrence === occurrence);

    if (entry === undefined) {
      return null;
    }

    const { planned, diagnostics } = OccurrencePlanner.plan(score.clips, entry);

    if (diagnostics.length > 0) {
      return null;
    }

    return planned.find((plannedClip) => plannedClip.clip.track === track && plannedClip.clip.kind !== "ref")?.clip ?? null;
  }
}
