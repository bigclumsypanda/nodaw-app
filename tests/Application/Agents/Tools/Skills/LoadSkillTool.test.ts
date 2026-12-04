import { describe, expect, it } from "vitest";

import { LoadSkillTool } from "@/Application/Agents/Tools/Skills/LoadSkillTool";
import { ReadSkillResourceTool } from "@/Application/Agents/Tools/Skills/ReadSkillResourceTool";

const resources = {
  instructions: "",
  skills: [{ name: "compose", description: "Compose" }],
  loadSkill: (name: string) => Promise.resolve(name === "compose" ? { name, description: "Compose", body: "Use motifs", resources: [{ path: "forms.md", contentType: "text/markdown" }] } : null),
  readSkillResource: (skill: string, path: string) => Promise.resolve(skill === "compose" && path === "forms.md" ? { path, contentType: "text/markdown", content: "AABA" } : null),
};

const context = { contextKey: "p1", isCurrent: () => true };

describe("skill tools", () => {
  it("read a skill and its resources on demand, and name what is unknown", async () => {
    expect(await LoadSkillTool.bind(resources).handle({ name: "compose" }, context)).toMatchObject({ ok: true, data: { body: "Use motifs" } });
    expect(await LoadSkillTool.bind(resources).handle({ name: "mix" }, context)).toMatchObject({ ok: false, error: "skill 'mix' is unknown or switched off" });
    expect(await ReadSkillResourceTool.bind(resources).handle({ skill: "compose", path: "forms.md" }, context)).toMatchObject({ ok: true, data: { content: "AABA" } });
  });
});
