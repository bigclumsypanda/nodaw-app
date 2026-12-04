import { ExpandHelpers } from "../../Expansion/Models/ExpandHelpers";
import type { PlannedClip } from "../../Expansion/Types/ClipExpansion";
import { SCORE_LIMITS } from "../../Score/Config/ScoreLimits";
import type { ClipLine, FormEntry, ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class OccurrencePlanner
{
  static plan(clips: ReadonlyArray<ClipLine>, entry: FormEntry): { planned: PlannedClip[]; diagnostics: ScoreDiagnostic[] }
  {
    const diagnostics: ScoreDiagnostic[] = [];
    const buckets = new Map<string, { override?: ClipLine; variant?: ClipLine; template?: ClipLine }>();

    for (const clip of clips) {
      if (clip.section !== entry.section) {
        continue;
      }

      let bucket = buckets.get(clip.track);

      if (bucket === undefined) {
        bucket = {};
        buckets.set(clip.track, bucket);
      }

      if (clip.occurrence !== null) {
        if (clip.occurrence === entry.occurrence) {
          bucket.override = clip;
        }

        continue;
      }

      if (clip.variant !== null) {
        if (entry.variant !== null && clip.variant === entry.variant) {
          bucket.variant = clip;
        }

        continue;
      }

      bucket.template = clip;
    }

    const planned: PlannedClip[] = [];
    const byTrack = OccurrencePlanner.indexByTrack(clips);

    for (const [track, bucket] of buckets) {
      const picked = bucket.override ?? (entry.variant !== null ? (bucket.variant ?? bucket.template) : bucket.template);

      if (picked === undefined) {
        continue;
      }

      const resolved = OccurrencePlanner.resolveRef(picked, byTrack, [], diagnostics);

      for (const concrete of resolved) {
        const site: ClipLine = { ...concrete, track, section: entry.section, occurrence: picked.occurrence, variant: entry.variant };
        planned.push({ clip: site, namespace: OccurrencePlanner.namespaceFor(site) });
      }
    }

    return { planned, diagnostics };
  }

  private static namespaceFor(site: ClipLine): string
  {
    const base = `${site.track}@${site.section}${site.variant === null ? "" : `/${site.variant}`}`;
    const seed = ExpandHelpers.strParam(site.params, "seed", ExpandHelpers.strParam(site.params, "variation", ""));

    if (seed !== "") {
      return `${base}:${seed}`;
    }

    return base;
  }

  private static indexByTrack(clips: ReadonlyArray<ClipLine>): Map<string, ClipLine[]>
  {
    const byTrack = new Map<string, ClipLine[]>();

    for (const clip of clips) {
      const list = byTrack.get(clip.track);

      if (list === undefined) {
        byTrack.set(clip.track, [clip]);
      } else {
        list.push(clip);
      }
    }

    return byTrack;
  }

  private static resolveRef(clip: ClipLine, byTrack: ReadonlyMap<string, ReadonlyArray<ClipLine>>, stack: string[], diagnostics: ScoreDiagnostic[]): ClipLine[]
  {
    if (clip.kind !== "ref") {
      return [clip];
    }

    const key = `${clip.track}@${clip.section}#${clip.occurrence ?? 0}/${clip.variant ?? ""}`;

    if (stack.includes(key)) {
      diagnostics.push({
        line: clip.line,
        column: 1,
        code: "ref-cycle",
        message: `Reference cycle through \`${clip.refTarget ?? ""}\`.`,
        hint: "References must form a DAG; point the clip at a concrete generator instead.",
      });

      return [];
    }

    if (stack.length >= SCORE_LIMITS.maxRefDepth) {
      diagnostics.push({
        line: clip.line,
        column: 1,
        code: "ref-depth",
        message: `Reference chain exceeds depth ${SCORE_LIMITS.maxRefDepth}.`,
        hint: "Flatten the `@ref` chain so every clip points closer to a concrete generator.",
      });

      return [];
    }

    const target = OccurrencePlanner.parseTarget(clip);

    if (target === null) {
      diagnostics.push({
        line: clip.line,
        column: 1,
        code: "syntax",
        message: `Cannot parse reference \`@${clip.refTarget ?? ""}\`.`,
        hint: "Write `@Section` for the same track or `@track@Section` for another track.",
      });

      return [];
    }

    const candidates = byTrack.get(target.track) ?? [];

    const matches = candidates.filter((c) => c.section === target.section && (c.occurrence ?? null) === target.occurrence && (c.variant ?? null) === target.variant && c.kind !== "ref");

    if (matches.length === 0) {
      const deep = candidates.filter((c) => c.section === target.section && c.kind === "ref");

      if (deep.length === 0) {
        diagnostics.push({
          line: clip.line,
          column: 1,
          code: "impossible-reference",
          message: `Reference \`@${clip.refTarget ?? ""}\` resolves to nothing.`,
          hint: "Point at a section that has a concrete clip for the referenced track.",
        });

        return [];
      }

      const out: ClipLine[] = [];

      for (const chained of deep) {
        out.push(...OccurrencePlanner.resolveRef(chained, byTrack, [...stack, key], diagnostics));
      }

      return OccurrencePlanner.merged(out, clip);
    }

    return OccurrencePlanner.merged(matches, clip);
  }

  private static merged(targets: ClipLine[], site: ClipLine): ClipLine[]
  {
    return targets.map((t) => ({ ...t, params: { ...t.params, ...site.params }, pattern: site.pattern ?? t.pattern }));
  }

  private static parseTarget(clip: ClipLine): { track: string; section: string; occurrence: number | null; variant: string | null } | null
  {
    const raw = clip.refTarget ?? "";
    const at = raw.indexOf("@");
    let track = clip.track;
    let addr = raw;

    if (at !== -1) {
      track = raw.slice(0, at);
      addr = raw.slice(at + 1);
    }

    const hash = addr.indexOf("#");
    const slash = addr.indexOf("/");
    let section = addr;
    let occurrence: number | null = null;
    let variant: string | null = null;

    if (hash !== -1) {
      section = addr.slice(0, hash);
      const rest = addr.slice(hash + 1);
      const vSlash = rest.indexOf("/");

      if (vSlash === -1) {
        occurrence = Number(rest) || null;
      } else {
        occurrence = Number(rest.slice(0, vSlash)) || null;
        variant = rest.slice(vSlash + 1) || null;
      }
    } else if (slash !== -1) {
      section = addr.slice(0, slash);
      variant = addr.slice(slash + 1) || null;
    }

    if (track === "" || section === "") {
      return null;
    }

    return { track, section, occurrence, variant };
  }
}
