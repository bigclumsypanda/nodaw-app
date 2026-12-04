import { MODEL_HIDDEN_RESULT_KEYS } from "../Config/ToolResultContentRules";
import type { NoDawToolContentBlock } from "../Types/NoDawToolContentBlock";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";

export class ToolResultContentBuilder
{
  static build(outcome: Extract<NoDawToolOutcome, { ok: true }>): NoDawToolContentBlock[]
  {
    const content: NoDawToolContentBlock[] = [];
    const textParts: string[] = [];
    const image = ToolResultContentBuilder.extractImage(outcome.data);
    const audio = ToolResultContentBuilder.extractAudio(outcome.data);

    if (outcome.summary !== undefined) {
      textParts.push(outcome.summary);
    }

    if (outcome.data !== undefined) {
      textParts.push(JSON.stringify(ToolResultContentBuilder.modelPayload(outcome.data)));
    }

    if (textParts.length > 0) {
      content.push({ type: "text", text: textParts.join("\n") });
    }

    if (image !== null) {
      content.push(image);
    }

    if (audio !== null) {
      content.push(audio);
    }

    return content;
  }

  private static extractImage(data: unknown): NoDawToolContentBlock | null
  {
    return ToolResultContentBuilder.extractPayload(data, "image", "image");
  }

  private static extractAudio(data: unknown): NoDawToolContentBlock | null
  {
    return ToolResultContentBuilder.extractPayload(data, "audio", "audio");
  }

  private static extractPayload(data: unknown, key: string, type: "image" | "audio"): NoDawToolContentBlock | null
  {
    if (typeof data !== "object" || data === null) {
      return null;
    }

    const payload = (data as Record<string, unknown>)[key];

    if (typeof payload !== "object" || payload === null) {
      return null;
    }

    const { mediaType, dataBase64 } = payload as { readonly mediaType?: unknown; readonly dataBase64?: unknown };

    if (typeof mediaType !== "string" || typeof dataBase64 !== "string") {
      return null;
    }

    return { type, mimeType: mediaType, data: dataBase64 };
  }

  private static modelPayload(data: unknown): unknown
  {
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      return data;
    }

    const clone: Record<string, unknown> = { ...(data as Record<string, unknown>) };

    for (const key of MODEL_HIDDEN_RESULT_KEYS) {
      delete clone[key];
    }

    return clone;
  }
}
