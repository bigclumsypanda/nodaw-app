import { describe, expect, it } from "vitest";

import { MCP_MAX_IMAGE_BYTES, MCP_MAX_TOTAL_IMAGE_BYTES } from "@/Application/Mcp/Config/McpConfig";
import type { McpCallResult } from "@/Application/Mcp/Interfaces/McpCallResult";
import { McpContentConverter } from "@/Application/Mcp/Models/McpContentConverter";

function result(overrides: Partial<McpCallResult>): McpCallResult
{
  return { isError: false, content: [], structuredContent: null, ...overrides };
}

describe("McpContentConverter", () => {
  it("converts text blocks into Pi text content", () => {
    const conversion = McpContentConverter.toPiContent(result({ content: [{ type: "text", text: "hello" }] }));

    expect(conversion.content).toEqual([{ type: "text", text: "hello" }]);
    expect(conversion.summary).toBe("hello");
  });

  it("converts a bounded image into Pi image content", () => {
    const conversion = McpContentConverter.toPiContent(result({
      content: [{ type: "image", mimeType: "image/png", dataBase64: "AAAA" }],
    }));

    expect(conversion.content).toEqual([{ type: "image", mimeType: "image/png", data: "AAAA" }]);
  });

  it("degrades an unsupported image mime type to text", () => {
    const conversion = McpContentConverter.toPiContent(result({
      content: [{ type: "image", mimeType: "image/tiff", dataBase64: "AAAA" }],
    }));

    expect(conversion.content).toHaveLength(1);
    expect(conversion.content[0]?.type).toBe("text");
    expect(JSON.stringify(conversion.content)).toContain("image omitted");
  });

  it("omits an image larger than the byte budget", () => {
    const conversion = McpContentConverter.toPiContent(result({
      content: [{ type: "image", mimeType: "image/png", dataBase64: "A".repeat(MCP_MAX_IMAGE_BYTES + 1) }],
    }));

    expect(conversion.content[0]?.type).toBe("text");
    expect(JSON.stringify(conversion.content)).toContain("image omitted");
  });

  it("omits later images once their combined size crosses the total image budget", () => {
    const perImageBytes = MCP_MAX_IMAGE_BYTES - 1;
    const imagesNeededToExceedTotal = Math.ceil(MCP_MAX_TOTAL_IMAGE_BYTES / perImageBytes) + 1;
    const block = { type: "image" as const, mimeType: "image/png", dataBase64: "A".repeat(perImageBytes) };

    const conversion = McpContentConverter.toPiContent(result({
      content: Array.from({ length: imagesNeededToExceedTotal }, () => block),
    }));

    const acceptedImages = conversion.content.filter((entry) => entry.type === "image");

    expect(acceptedImages.length).toBeLessThan(imagesNeededToExceedTotal);
    expect(conversion.truncated).toBe(true);
    expect(JSON.stringify(conversion.content)).toContain("combined image budget");
  });

  it("serializes structured content as bounded text", () => {
    const conversion = McpContentConverter.toPiContent(result({ structuredContent: { answer: 42 } }));

    expect(JSON.stringify(conversion.content)).toContain("structured");
    expect(JSON.stringify(conversion.content)).toContain("42");
  });

  it("truncates an oversized text result instead of blowing the budget", () => {
    const conversion = McpContentConverter.toPiContent(result({
      content: [{ type: "text", text: "a".repeat(200_000) }],
    }));

    expect(conversion.truncated).toBe(true);
    expect(JSON.stringify(conversion.content)).toContain("result truncated");
  });
});
