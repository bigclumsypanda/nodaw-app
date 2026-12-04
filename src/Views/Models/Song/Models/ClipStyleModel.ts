import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreClipLocator } from "@/Domain/Transactions/Models/ScoreClipLocator";

import { CLIP_STYLE_PARAMS, CLIP_STYLES } from "../Config/ClipStyleConfig";
import type { ClipParamControl } from "../Types/ClipParamControl";
import type { ClipParamSpec } from "../Types/ClipParamSpec";
import type { ClipSelection } from "../Types/ClipSelection";
import type { ClipStyleView } from "../Types/ClipStyleView";
import { ClipPhrasingModel } from "./ClipPhrasingModel";
import { ClipStylePattern } from "./ClipStylePattern";

export class ClipStyleModel
{
  static of(score: Score, selection: ClipSelection): ClipStyleView | null
  {
    const clip = ClipStyleModel.clipOf(score, selection);
    const owner = score.tracks.find((track) => track.name === selection.track) ?? score.tracks.find((track) => track.name === score.layers.find((layer) => layer.name === selection.track)?.parent);
    const phrasing = clip === null ? [] : ClipPhrasingModel.specs(clip, owner?.role ?? "").map((spec) => ClipStyleModel.control(clip, spec));

    if (clip === null || (clip.kind !== "chord" && clip.kind !== "line" && phrasing.length === 0)) {
      return null;
    }

    const styles: readonly string[] = clip.kind === "chord" || clip.kind === "line" ? CLIP_STYLES[clip.kind] : [];
    const written = clip.params["style"];
    const style = typeof written === "string" && styles.includes(written) ? written : null;
    const controls = (style === null ? [] : (CLIP_STYLE_PARAMS[style] ?? [])).map((spec) => ClipStyleModel.control(clip, spec));

    return { kind: clip.kind, styles, style, pattern: clip.pattern, controls, phrasing };
  }

  private static control(clip: ClipLine, spec: ClipParamSpec): ClipParamControl
  {
    const value = clip.params[spec.name];

    if (spec.kind === "unit") {
      return typeof value === "number" ? { ...spec, value: Math.max(0, Math.min(1, value)), written: true } : { ...spec, value: spec.fallback, written: false };
    }

    if (spec.name === "pick") {
      const writtenPreset = typeof value === "string" && spec.options.includes(value) ? value : null;
      let preset = ClipStylePattern.pickPreset(clip.pattern);

      if (preset === null) {
        preset = clip.pattern === null ? writtenPreset ?? spec.fallback : "custom";
      }

      return { ...spec, options: preset === "custom" ? [...spec.options, "custom"] : spec.options, value: preset, written: clip.pattern !== null || writtenPreset !== null };
    }

    const shown = ClipPhrasingModel.written(value);

    return shown !== null && spec.options.includes(shown) ? { ...spec, value: shown, written: true } : { ...spec, value: spec.fallback, written: false };
  }

  static styleParamNames(): readonly string[]
  {
    return [...new Set(Object.values(CLIP_STYLE_PARAMS).flatMap((specs) => specs.map((spec) => spec.name)))];
  }

  private static clipOf(score: Score, selection: ClipSelection): ClipLine | null
  {
    const location = ScoreClipLocator.locate(score, selection);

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
      default:
        return null;
    }
  }
}
