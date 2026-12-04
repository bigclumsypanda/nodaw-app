import { MAX_SKILL_TOOL_NAME_LENGTH } from "../../Config/SkillToolConfig";
import { STRING } from "../../Config/ToolSchemaFragments";
import type { AgentProjectResources } from "../../Interfaces/AgentProjectResources";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AgentToolValidation } from "../AgentToolValidation";

export class LoadSkillTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "load_skill",
    description: "Read one of the project's skills (the context lists them by name) before following it: its instructions and the paths of its resources.",
    inputSchema: AgentToolValidation.objectSchema({ name: STRING }, ["name"]),
    validateFields: (input) => {
      const name = input["name"];

      return AgentToolValidation.nonEmptyString(name) && name.length <= MAX_SKILL_TOOL_NAME_LENGTH ? null : `name must be a skill name of at most ${MAX_SKILL_TOOL_NAME_LENGTH} characters`;
    },
  });

  static bind(resources: AgentProjectResources): NoDawBoundTool
  {
    return {
      ...LoadSkillTool.definition,
      handle: async (input, context) => {
        const validation = LoadSkillTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        if (!context.isCurrent()) {
          return { ok: false, error: "agent context changed; result discarded" };
        }

        const name = String(input["name"]);
        const skill = await resources.loadSkill(name);

        if (skill === null) {
          return { ok: false, error: `skill '${name}' is unknown or switched off` };
        }

        return { ok: true, summary: `Loaded skill '${skill.name}'`, data: { name: skill.name, description: skill.description, body: skill.body, resources: skill.resources } };
      },
    };
  }
}
