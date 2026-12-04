import { NO_DAW_REASONING_EFFORTS } from "../Config/ReasoningEfforts";
import type { NoDawReasoningEffort } from "../Types/NoDawReasoningEffort";

export class ReasoningEffortDecoder
{
  static fromUnknown(value: unknown): NoDawReasoningEffort | null
  {
    if (typeof value !== "string") {
      return null;
    }

    if (!(NO_DAW_REASONING_EFFORTS as readonly string[]).includes(value)) {
      return null;
    }

    return value as NoDawReasoningEffort;
  }
}
