import { MAX_DESCRIBE, MAX_DESCRIBE_CHARS } from "../Config/ListenPerceptionConfig";
import { ListenPerception } from "./ListenPerception";
import { ListenPerceptionHistory } from "./ListenPerceptionHistory";
import type { MusicToolContext } from "./MusicToolContext";

export class ListenPerceptionStep
{
  static validate(describe: unknown): string | null
  {
    const valid = describe === undefined || (Array.isArray(describe) && describe.length <= MAX_DESCRIBE && describe.every((entry) => typeof entry === "string" && entry.length <= MAX_DESCRIBE_CHARS));

    return valid ? null : `describe must be up to ${MAX_DESCRIBE} texts of at most ${MAX_DESCRIBE_CHARS} characters`;
  }

  static texts(context: MusicToolContext, describe: readonly string[] | null): string[] | null
  {
    if (describe === null || context.contentLibrary().model("perception") === null) {
      return null;
    }

    return ListenPerception.texts(describe);
  }

  static outcome(
    context: MusicToolContext,
    input: { readonly describe: readonly string[] | null; readonly value: unknown; readonly planHash: string; readonly range: string },
  ): { readonly block: Record<string, unknown>; readonly summary: string } | null
  {
    if (input.describe === null) {
      return null;
    }

    const content = context.contentLibrary();

    if (content.model("perception") === null) {
      const reason = content.obtainable("perception") ? "the perception model pack is not installed (Content → Perception models)" : "perception scores are not available";

      return { block: { unavailable: reason }, summary: ` Perception: ${reason}.` };
    }

    const read = ListenPerception.read(input.value, input.planHash);

    if (!read.ok) {
      return { block: { unavailable: read.reason }, summary: ` Perception unavailable: ${read.reason}.` };
    }

    const key = `${context.projectId() ?? ""}|${context.songs.active()?.id ?? ""}|${input.range}`;
    const report = ListenPerception.report(read.reading, ListenPerceptionHistory.previous(key));

    ListenPerceptionHistory.remember(key, read.reading);

    return report;
  }
}
