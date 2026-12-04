import { DYNAMICS, PEDAL_MODES, PHRASE_LENGTHS, PHRASE_SHAPES, ROLE_PHRASING } from "@/Domain/Music/Expansion/Config/PhrasingData";
import type { ClipLine } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ClipParamSpec } from "../Types/ClipParamSpec";

export class ClipPhrasingModel
{
  private static readonly KINDS = ["chord", "line", "melody", "arp", "notes", "abc"];

  static specs(clip: ClipLine, role: string): readonly ClipParamSpec[]
  {
    if (role === "drums" || !ClipPhrasingModel.KINDS.includes(clip.kind)) {
      return [];
    }

    const defaults = ROLE_PHRASING[role];
    const style = clip.params["style"];
    const guitar = clip.kind === "chord" && (style === "strum" || style === "pick");
    const pedalled = !guitar && (clip.kind === "chord" || defaults?.pedal === true);

    return [
      { kind: "choice", name: "dyn", labelKey: "dynamics", options: Object.keys(DYNAMICS), fallback: "", removable: true },
      { kind: "choice", name: "shape", labelKey: "shape", options: PHRASE_SHAPES, fallback: defaults?.shape ?? "flat", removable: true },
      { kind: "choice", name: "phrase", labelKey: "phrase", options: PHRASE_LENGTHS.filter((length) => length !== "auto"), fallback: "auto", removable: true },
      { kind: "choice", name: "expression", labelKey: "expression", options: ["on", "off"], fallback: defaults?.expression === true ? "on" : "off", removable: true },
      { kind: "unit", name: "vibrato", labelKey: "vibrato", fallback: defaults?.vibrato ?? 0 },
      { kind: "choice", name: "pedal", labelKey: "pedal", options: PEDAL_MODES, fallback: pedalled ? "auto" : "off", removable: true },
    ];
  }

  static written(value: string | number | boolean | undefined): string | null
  {
    if (value === undefined) {
      return null;
    }

    if (typeof value === "boolean") {
      return value ? "on" : "off";
    }

    return String(value);
  }
}
