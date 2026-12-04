import { describe, expect, it } from "vitest";

import { ChatContextPeak } from "@/Views/Models/Chat/ChatContextPeak";

function turn(totalTokens: number | null)
{
  return { role: "assistant" as const, metadata: { custom: totalTokens === null ? {} : { usage: { inputTokens: totalTokens - 100, outputTokens: 100, totalTokens } } } };
}

describe("ChatContextPeak", () => {
  it("keeps the chat's largest reading when a new turn starts smaller, and grows with a larger one", () => {
    const user = { role: "user" as const, metadata: { custom: {} } };

    expect(ChatContextPeak.of([user, turn(64_000), user, turn(30_500)])?.totalTokens).toBe(64_000);
    expect(ChatContextPeak.of([user, turn(64_000), user, turn(80_000)])?.totalTokens).toBe(80_000);
    expect(ChatContextPeak.of([user, turn(null)])).toBeUndefined();
  });
});
