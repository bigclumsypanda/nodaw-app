import type { ImageContent, TextContent } from "@earendil-works/pi-ai";

import { MCP_IMAGE_MIME_TYPES, MCP_MAX_IMAGE_BYTES, MCP_MAX_RESULT_BYTES, MCP_MAX_TOTAL_IMAGE_BYTES } from "../Config/McpConfig";
import type { McpCallResult } from "../Interfaces/McpCallResult";
import type { McpContentBlock } from "../Interfaces/McpContentBlock";
import type { PiContentConversion } from "../Interfaces/PiContentConversion";

export class McpContentConverter
{
  static toPiContent(result: McpCallResult): PiContentConversion
  {
    const content: (TextContent | ImageContent)[] = [];
    const textParts: string[] = [];
    let remaining = MCP_MAX_RESULT_BYTES;
    let remainingImageBytes = MCP_MAX_TOTAL_IMAGE_BYTES;
    let truncated = false;

    for (const block of result.content) {
      const converted = McpContentConverter.convertBlock(block);

      if (converted.kind === "image") {
        const imageBytes = converted.image.data.length;

        if (remaining <= 0 || imageBytes > remainingImageBytes) {
          truncated = true;
          textParts.push("[image omitted: over the combined image budget for this result]");

          continue;
        }

        remainingImageBytes -= imageBytes;
        content.push(converted.image);

        continue;
      }

      const capped = McpContentConverter.capText(converted.text, remaining);
      remaining -= capped.bytes;

      if (capped.truncated) {
        truncated = true;
      }

      if (capped.text.length > 0) {
        textParts.push(capped.text);
      }
    }

    if (result.structuredContent !== null && remaining > 0) {
      const serialized = McpContentConverter.serializeStructured(result.structuredContent);
      const capped = McpContentConverter.capText(serialized, remaining);

      if (capped.truncated) {
        truncated = true;
      }

      textParts.push(`structured: ${capped.text}`);
    }

    if (textParts.length > 0) {
      content.unshift({ type: "text", text: textParts.join("\n") });
    }

    if (content.length === 0) {
      content.push({ type: "text", text: "(the tool returned no content)" });
    }

    return { content, summary: McpContentConverter.summarize(textParts, content), truncated };
  }

  private static convertBlock(block: McpContentBlock): { kind: "text"; text: string } | { kind: "image"; image: ImageContent }
  {
    if (block.type === "text") {
      return { kind: "text", text: block.text };
    }

    if (block.type === "summary") {
      return { kind: "text", text: block.text };
    }

    const mimeAllowed = MCP_IMAGE_MIME_TYPES.has(block.mimeType);
    const sizeAllowed = block.dataBase64.length <= MCP_MAX_IMAGE_BYTES;

    if (!mimeAllowed || !sizeAllowed) {
      return {
        kind: "text",
        text: `[image omitted: ${block.mimeType || "unknown type"}, ${block.dataBase64.length} base64 bytes]`,
      };
    }

    return { kind: "image", image: { type: "image", mimeType: block.mimeType, data: block.dataBase64 } };
  }

  private static capText(text: string, remaining: number): { text: string; bytes: number; truncated: boolean }
  {
    if (remaining <= 0) {
      return { text: "", bytes: 0, truncated: true };
    }

    const encoder = new TextEncoder();
    const bytes = encoder.encode(text).length;

    if (bytes <= remaining) {
      return { text, bytes, truncated: false };
    }

    const clipped = encoder.encode(text).slice(0, Math.max(0, remaining - 32));
    const decoded = new TextDecoder().decode(clipped);

    return { text: `${decoded}\n[result truncated]`, bytes: remaining, truncated: true };
  }

  private static serializeStructured(value: Readonly<Record<string, unknown>>): string
  {
    try {
      return JSON.stringify(value);
    } catch {
      return "(structured content could not be serialized)";
    }
  }

  private static summarize(textParts: readonly string[], content: readonly (TextContent | ImageContent)[]): string
  {
    const firstText = textParts.find((part) => part.length > 0);

    if (firstText !== undefined) {
      return firstText.length > 200 ? `${firstText.slice(0, 200)}…` : firstText;
    }

    const images = content.filter((entry) => entry.type === "image").length;

    return images > 0 ? `${images} image result(s)` : "empty result";
  }
}
