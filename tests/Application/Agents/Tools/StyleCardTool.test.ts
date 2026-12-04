import { describe, expect, it } from "vitest";

import { StyleCardTool } from "@/Application/Agents/Tools/Music/StyleCardTool";

const context = { contextKey: "test", isCurrent: () => true };

describe("StyleCardTool", () => {
  it("names every card in its description, loads a near id, and answers a genre without a card without failing", async () => {
    const tool = StyleCardTool.bind();

    expect(tool.description).toContain("synthwave");

    const near = await tool.handle({ id: "indie" }, context);

    expect(near.ok ? near.summary : "").toContain("Loaded style card `indie-pop`");

    const missing = await tool.handle({ id: "techno" }, context);

    expect(missing.ok).toBe(true);
    expect(missing.ok ? missing.summary : "").toMatch(/^No style card for `techno`\. Nearest: [a-z-]+, [a-z-]+, [a-z-]+\./u);
  });
});
