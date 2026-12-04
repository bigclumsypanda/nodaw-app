import type { ChatToolImagePreview } from "@/Application/Chat/Interfaces/ChatToolImagePreview";
import {
  REVISION_EVENT_MAX_AFFECTED_IDS,
  TOOL_IMAGE_PREVIEW_MAX_BASE64_CHARS,
  TOOL_IMAGE_PREVIEW_MAX_DIMENSION,
  TOOL_IO_BASE64_RUN,
  TOOL_IO_DATA_URL,
  TOOL_IO_MAX_CHARS,
  TOOL_IO_MAX_DEPTH,
  TOOL_IO_MAX_ITEMS,
  TOOL_IO_REDACTED_KEYS,
  TOOL_RESULT_MESSAGE_MAX_CHARS,
} from "../Config/ToolIoSafetyRules";

// Raw SVG dumps, data URLs and base64 payloads never reach events or transcript storage.
export class ToolIoSanitizer
{
  static imagePreviewFromToolData(toolName: string, data: unknown): ChatToolImagePreview | undefined
  {
    if (typeof data !== "object" || data === null) {
      return undefined;
    }

    const record = data as Record<string, unknown>;
    const image = record["image"];

    if (typeof image !== "object" || image === null) {
      return undefined;
    }

    const candidate = image as Record<string, unknown>;
    const dataBase64 = candidate["dataBase64"];
    const subject = typeof record["subject"] === "string" ? record["subject"] : toolName;
    const logical = ToolIoSanitizer.logicalDimensions(record["requestedDimensions"]);
    const width = logical?.width ?? candidate["width"];
    const height = logical?.height ?? candidate["height"];

    if (
      candidate["mediaType"] !== "image/png"
      || typeof dataBase64 !== "string"
      || dataBase64.length === 0
      || dataBase64.length > TOOL_IMAGE_PREVIEW_MAX_BASE64_CHARS
      || !/^[A-Za-z0-9+/=]+$/.test(dataBase64)
      || !ToolIoSanitizer.isPreviewDimension(width)
      || !ToolIoSanitizer.isPreviewDimension(height)
      || typeof subject !== "string"
      || subject.length === 0
    ) {
      return undefined;
    }

    return {
      mediaType: "image/png",
      dataBase64,
      width,
      height,
      subject: subject.slice(0, 128),
    };
  }

  private static logicalDimensions(value: unknown): { readonly width: number; readonly height: number } | null
  {
    if (typeof value !== "object" || value === null) {
      return null;
    }

    const candidate = value as Record<string, unknown>;
    const width = candidate["width"];
    const height = candidate["height"];

    if (!ToolIoSanitizer.isPreviewDimension(width) || !ToolIoSanitizer.isPreviewDimension(height)) {
      return null;
    }

    return { width, height };
  }

  static affectedIdsFromToolData(data: unknown): readonly string[] | undefined
  {
    if (typeof data !== "object" || data === null) {
      return undefined;
    }

    const raw = (data as { readonly affectedIds?: unknown }).affectedIds;

    if (!Array.isArray(raw)) {
      return undefined;
    }

    const ids = raw
      .filter((entry): entry is string => typeof entry === "string")
      .slice(0, REVISION_EVENT_MAX_AFFECTED_IDS);

    return ids.length > 0 ? ids : undefined;
  }

  static compactToolPayload(value: unknown): string | undefined
  {
    if (value === undefined) {
      return undefined;
    }

    const safe = ToolIoSanitizer.safeValue(value, 0);

    if (typeof safe === "string") {
      return safe;
    }

    try {
      const serialized = JSON.stringify(safe);

      if (serialized === undefined) {
        return undefined;
      }

      return serialized.length > TOOL_IO_MAX_CHARS ? `${serialized.slice(0, TOOL_IO_MAX_CHARS - 1)}…` : serialized;
    } catch {
      return "[tool data unavailable]";
    }
  }

  static compactFailureMessage(message: string): string
  {
    const collapsed = message.replace(/\s+/g, " ").trim();

    if (collapsed.length <= TOOL_RESULT_MESSAGE_MAX_CHARS) {
      return collapsed;
    }

    return `${collapsed.slice(0, TOOL_RESULT_MESSAGE_MAX_CHARS)}…`;
  }

  private static safeValue(value: unknown, depth: number): unknown
  {
    if (depth > TOOL_IO_MAX_DEPTH) {
      return "[nested value omitted]";
    }

    if (typeof value === "string") {
      if (TOOL_IO_DATA_URL.test(value)) {
        return "[image data omitted]";
      }

      if (TOOL_IO_BASE64_RUN.test(value)) {
        return `[encoded data omitted: ${value.length} chars]`;
      }

      if (value.includes("<svg") || value.includes("<path") || value.includes("<g ")) {
        return "[svg data omitted]";
      }

      return value.length > TOOL_IO_MAX_CHARS ? `${value.slice(0, TOOL_IO_MAX_CHARS - 1)}…` : value;
    }

    if (Array.isArray(value)) {
      return value.slice(0, TOOL_IO_MAX_ITEMS).map((entry) => ToolIoSanitizer.safeValue(entry, depth + 1));
    }

    if (typeof value === "object" && value !== null) {
      const entries = Object.entries(value)
        .filter(([key]) => !TOOL_IO_REDACTED_KEYS.has(key.toLowerCase()))
        .slice(0, TOOL_IO_MAX_ITEMS);

      return Object.fromEntries(entries.map(([key, entry]) => [
        key,
        ToolIoSanitizer.safeValue(entry, depth + 1),
      ]));
    }

    if (typeof value === "number" && !Number.isFinite(value)) {
      return "[non-finite number]";
    }

    return value;
  }

  private static isPreviewDimension(value: unknown): value is number
  {
    return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= TOOL_IMAGE_PREVIEW_MAX_DIMENSION;
  }
}
