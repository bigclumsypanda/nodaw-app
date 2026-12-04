import { describe, expect, it } from "vitest";

import { ContextUsageFormat } from "@/Views/Models/Chat/ContextUsageFormat";

describe("ContextUsageFormat", () => {
  it("formats compact token counts, the window share and its tone", () => {
    expect([0, 950, 12_400, 128_000, 1_000_000, 1_048_576].map((count) => ContextUsageFormat.tokens(count))).toEqual(["0", "950", "12.4k", "128k", "1M", "1M"]);
    expect(ContextUsageFormat.percent(32_000, 128_000)).toBe(25);
    expect(ContextUsageFormat.percent(0, 0)).toBe(0);
    expect([10, 65, 86].map((percent) => ContextUsageFormat.tone(percent))).toEqual(["normal", "warning", "critical"]);
  });
});
