import type { ClipKind, ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreClipAddress, ScoreClipPatch } from "../Types/ScoreCommand";
import { ScoreClipAddressParser } from "./ScoreClipAddressParser";
import { ScoreClipLocator } from "./ScoreClipLocator";

export class ScoreClipCommandEditor
{
  static setClip(score: Score, address: ScoreClipAddress, patch: ScoreClipPatch): { score: Score; changed: string[]; error?: string }
  {
    const location = ScoreClipLocator.locate(score, address);

    if ("error" in location) {
      return { score, changed: [], error: location.error };
    }

    const source = ScoreClipCommandEditor.sourceOf(location);

    if (source === null) {
      const kind = patch.kind ?? null;

      if (kind === null && patch.ref === undefined) {
        return { score, changed: [], error: `New clips need a \`kind\` (or a \`ref\`).` };
      }
    }

    const kind: ClipKind = patch.ref !== undefined && patch.ref !== null ? "ref" : (patch.kind ?? source?.kind ?? "notes");

    if (kind === "ref" && (patch.ref === undefined || patch.ref === null || patch.ref === "")) {
      return { score, changed: [], error: "A `ref` clip needs a non-empty reference target." };
    }

    const base: ClipLine = source ?? {
      track: address.track,
      section: address.section,
      occurrence: null,
      variant: address.variant,
      kind,
      refTarget: null,
      pattern: null,
      params: {},
      line: 0,
    };

    const edited: ClipLine = {
      track: base.track,
      section: base.section,
      occurrence: location.mode === "override" ? location.occurrence : base.occurrence,
      variant: location.mode === "variant" ? location.variant : base.variant,
      kind,
      refTarget: kind === "ref" ? patch.ref ?? base.refTarget : null,
      pattern: patch.pattern !== undefined ? patch.pattern : base.pattern,
      params: ScoreClipCommandEditor.paramsOf(base.params, patch),
      line: base.line,
    };

    const removed: ClipLine[] = [];

    if (location.mode === "inPlace") {
      removed.push(location.clip);
    } else if (location.mode === "replace") {
      removed.push(location.ref);
    }

    const clips = [
      ...score.clips.filter((clip) => !removed.includes(clip)),
      edited,
    ];

    return { score: { ...score, clips }, changed: [ScoreClipAddressParser.format({ track: edited.track, section: edited.section, occurrence: edited.occurrence, variant: edited.variant })] };
  }

  static removeClip(score: Score, address: ScoreClipAddress): { score: Score; changed: string[]; error?: string }
  {
    const location = ScoreClipLocator.locate(score, address);

    if ("error" in location) {
      return { score, changed: [], error: location.error };
    }

    if (location.mode !== "inPlace") {
      return { score, changed: [], error: `Nothing explicit to remove at \`${ScoreClipAddressParser.format(address)}\`; only an existing line can be removed.` };
    }

    return {
      score: { ...score, clips: score.clips.filter((clip) => clip !== location.clip) },
      changed: [ScoreClipAddressParser.format(address)],
    };
  }

  static clearClips(score: Score, track: string, section: string | null): { score: Score; changed: string[]; error?: string }
  {
    const known = score.tracks.some((candidate) => candidate.name === track) || score.layers.some((layer) => layer.name === track);

    if (!known) {
      return { score, changed: [], error: `Unknown track \`${track}\`.` };
    }

    const cleared = (clip: ClipLine): boolean => clip.track === track && (section === null || clip.section === section);
    const removed = score.clips.filter(cleared);

    return {
      score: { ...score, clips: score.clips.filter((clip) => !cleared(clip)) },
      changed: removed.map((clip) => ScoreClipAddressParser.format(clip)),
    };
  }

  private static sourceOf(location: ReturnType<typeof ScoreClipLocator.locate>): ClipLine | null
  {
    if ("error" in location) {
      return null;
    }

    switch (location.mode) {
      case "inPlace":
      case "replace":
        return location.clip;
      case "override":
        return location.base;
      case "variant":
        return location.template;
      case "create":
        return null;
    }
  }

  private static paramsOf(base: ClipLine["params"], patch: ScoreClipPatch): ClipLine["params"]
  {
    const merged = patch.params !== undefined ? { ...base, ...patch.params } : base;

    if (patch.removeParams === undefined || patch.removeParams.length === 0) {
      return merged;
    }

    return Object.fromEntries(Object.entries(merged).filter(([name]) => !patch.removeParams?.includes(name)));
  }
}
