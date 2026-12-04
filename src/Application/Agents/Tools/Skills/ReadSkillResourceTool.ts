import { MAX_SKILL_RESOURCE_TOOL_PATH_LENGTH, MAX_SKILL_TOOL_NAME_LENGTH } from "../../Config/SkillToolConfig";
import { STRING } from "../../Config/ToolSchemaFragments";
import type { AgentProjectResources } from "../../Interfaces/AgentProjectResources";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AgentToolValidation } from "../AgentToolValidation";

export class ReadSkillResourceTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "read_skill_resource",
    description: "Read one resource of a skill, by the path load_skill listed.",
    inputSchema: AgentToolValidation.objectSchema({ skill: STRING, path: STRING }, ["skill", "path"]),
    validateFields: (input) => {
      const skill = input["skill"];
      const path = input["path"];

      if (!AgentToolValidation.nonEmptyString(skill) || skill.length > MAX_SKILL_TOOL_NAME_LENGTH) {
        return `skill must be a skill name of at most ${MAX_SKILL_TOOL_NAME_LENGTH} characters`;
      }

      if (!AgentToolValidation.nonEmptyString(path) || path.length > MAX_SKILL_RESOURCE_TOOL_PATH_LENGTH) {
        return `path must be a resource path of at most ${MAX_SKILL_RESOURCE_TOOL_PATH_LENGTH} characters`;
      }

      return null;
    },
  });

  static bind(resources: AgentProjectResources): NoDawBoundTool
  {
    return {
      ...ReadSkillResourceTool.definition,
      handle: async (input, context) => {
        const validation = ReadSkillResourceTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        if (!context.isCurrent()) {
          return { ok: false, error: "agent context changed; result discarded" };
        }

        const skill = String(input["skill"]);
        const path = String(input["path"]);
        const resource = await resources.readSkillResource(skill, path);

        if (resource === null) {
          return { ok: false, error: `resource '${path}' is not part of skill '${skill}'` };
        }

        return { ok: true, summary: `Read '${resource.path}' of skill '${skill}'`, data: { skill, path: resource.path, contentType: resource.contentType, content: resource.content } };
      },
    };
  }
}
