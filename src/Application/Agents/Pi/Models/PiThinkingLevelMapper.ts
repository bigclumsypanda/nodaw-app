import type { NoDawReasoningEffort } from "../../Types/NoDawReasoningEffort";
import type { PiThinkingLevel } from "../Types/PiThinkingLevel";

export class PiThinkingLevelMapper
{
  static fromReasoningEffort(effort: NoDawReasoningEffort | null | undefined): PiThinkingLevel
  {
    if (effort === null || effort === undefined || effort === "none") {
      return "off";
    }

    return effort;
  }

  static toReasoningEffort(level: PiThinkingLevel): NoDawReasoningEffort
  {
    return level === "off" ? "none" : level;
  }
}
