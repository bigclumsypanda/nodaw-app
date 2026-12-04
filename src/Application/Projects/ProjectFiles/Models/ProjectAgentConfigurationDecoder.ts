import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";
import { DEFAULT_AGENT_INTERACTIONS } from "@/Domain/Project/Config/AgentInteractionsConfig";
import type { AgentLibraryEntries } from "@/Domain/Project/Interfaces/AgentLibraryEntries";
import type { ProjectAgentChoice } from "@/Domain/Project/Interfaces/ProjectAgentChoice";
import type { ProjectAgentConfiguration } from "@/Domain/Project/Interfaces/ProjectAgentConfiguration";
import type { ProjectAgentInteractions } from "@/Domain/Project/Interfaces/ProjectAgentInteractions";
import type { ProjectMcpServerSnapshot } from "@/Domain/Project/Interfaces/ProjectMcpServerSnapshot";
import type { ProjectSkillSnapshot } from "@/Domain/Project/Interfaces/ProjectSkillSnapshot";

import { ProjectFieldReader } from "./ProjectFieldReader";

export class ProjectAgentConfigurationDecoder
{
  static decode(value: unknown): ProjectAgentConfiguration
  {
    const config = ProjectFieldReader.object(value, ["instructions", "skillsEnabled", "skillChoices", "mcpChoices", "interactions", "skills", "mcpServers"]);
    const instructions = ProjectFieldReader.object(config["instructions"], ["markdown", "enabled", "updatedAt"]);
    const carried = ProjectAgentConfigurationDecoder.carried(config);

    return {
      instructions: {
        markdown: ProjectFieldReader.text(instructions["markdown"]),
        enabled: ProjectFieldReader.flag(instructions["enabled"]),
        updatedAt: ProjectFieldReader.nullableText(instructions["updatedAt"]),
      },
      skillsEnabled: ProjectFieldReader.flag(config["skillsEnabled"]),
      skillChoices: ProjectAgentConfigurationDecoder.choices(config["skillChoices"], 512, (carried?.skills ?? []).map((skill) => ({ id: skill.id, name: skill.name, enabled: skill.enabled }))),
      mcpChoices: ProjectAgentConfigurationDecoder.choices(
        config["mcpChoices"],
        128,
        (carried?.mcpServers ?? []).map((server) => ({ id: server.id, name: server.stableKey, enabled: server.enabled })),
      ),
      interactions: ProjectAgentConfigurationDecoder.interactions(config["interactions"]),
      ...(carried === null ? {} : { carried }),
    };
  }

  static encode(config: ProjectAgentConfiguration): Record<string, unknown>
  {
    return {
      instructions: config.instructions,
      skillsEnabled: config.skillsEnabled,
      skillChoices: config.skillChoices,
      mcpChoices: config.mcpChoices,
      interactions: config.interactions,
      ...(config.carried === undefined ? {} : { skills: config.carried.skills, mcpServers: config.carried.mcpServers }),
    };
  }

  static entries(skillsValue: unknown, serversValue: unknown, serverLimit: number): AgentLibraryEntries
  {
    const skills = ProjectFieldReader.array(skillsValue).map((skill) => ProjectAgentConfigurationDecoder.readSkill(skill));
    const servers = ProjectFieldReader.array(serversValue, serverLimit).map((server) => ProjectAgentConfigurationDecoder.readServer(server));

    if (new Set(skills.map((skill) => skill.name)).size !== skills.length || new Set(skills.map((skill) => skill.id)).size !== skills.length) {
      throw new DocumentStoreError("schema_error", "duplicate skill identity");
    }

    if (new Set(servers.map((server) => server.id)).size !== servers.length || new Set(servers.map((server) => server.stableKey)).size !== servers.length) {
      throw new DocumentStoreError("schema_error", "duplicate MCP server identity");
    }

    return { skills, mcpServers: servers };
  }

  private static carried(config: Record<string, unknown>): AgentLibraryEntries | null
  {
    if (config["skills"] === undefined && config["mcpServers"] === undefined) {
      return null;
    }

    return ProjectAgentConfigurationDecoder.entries(config["skills"] ?? [], config["mcpServers"] ?? [], 16);
  }

  private static interactions(value: unknown): ProjectAgentInteractions
  {
    if (value === undefined) {
      return DEFAULT_AGENT_INTERACTIONS;
    }

    const interactions = ProjectFieldReader.object(value, ["questions", "soundChoices"]);

    return { questions: ProjectFieldReader.flag(interactions["questions"]), soundChoices: ProjectFieldReader.flag(interactions["soundChoices"]) };
  }

  private static choices(value: unknown, limit: number, earlier: readonly ProjectAgentChoice[]): readonly ProjectAgentChoice[]
  {
    if (value === undefined) {
      return earlier;
    }

    const choices = ProjectFieldReader.array(value, limit).map((entry) => {
      const choice = ProjectFieldReader.object(entry, ["id", "name", "enabled"]);

      return { id: ProjectFieldReader.text(choice["id"], 128), name: ProjectFieldReader.text(choice["name"], 128), enabled: ProjectFieldReader.flag(choice["enabled"]) };
    });

    if (new Set(choices.map((choice) => choice.id)).size !== choices.length) {
      throw new DocumentStoreError("schema_error", "duplicate agent library choice");
    }

    return choices;
  }

  private static readSkill(value: unknown): ProjectSkillSnapshot
  {
    const skill = ProjectFieldReader.object(value, ["id", "name", "description", "bodyMarkdown", "enabled", "position", "createdAt", "updatedAt", "resources"]);

    const resources = ProjectFieldReader.array(skill["resources"], 32).map((value) => {
      const resource = ProjectFieldReader.object(value, ["relativePath", "content", "contentType", "createdAt"]);
      const path = ProjectFieldReader.text(resource["relativePath"], 255);

      if (path.length === 0 || path.includes("\\") || path.includes(":") || path.startsWith("/") || path.split("/").some((segment) => segment === ".." || segment === "." || segment === "")) {
        throw new DocumentStoreError("schema_error", "invalid skill resource path");
      }

      return {
        relativePath: path,
        content: ProjectFieldReader.text(resource["content"]),
        contentType: ProjectFieldReader.text(resource["contentType"], 128),
        createdAt: ProjectFieldReader.text(resource["createdAt"], 128),
      };
    });

    if (new Set(resources.map((resource) => resource.relativePath)).size !== resources.length) {
      throw new DocumentStoreError("schema_error", "duplicate skill resource path");
    }

    return {
      id: ProjectFieldReader.text(skill["id"], 128),
      name: ProjectFieldReader.text(skill["name"], 128),
      description: ProjectFieldReader.text(skill["description"], 1024),
      bodyMarkdown: ProjectFieldReader.text(skill["bodyMarkdown"]),
      enabled: ProjectFieldReader.flag(skill["enabled"]),
      position: ProjectFieldReader.integer(skill["position"]),
      createdAt: ProjectFieldReader.text(skill["createdAt"], 128),
      updatedAt: ProjectFieldReader.text(skill["updatedAt"], 128),
      resources,
    };
  }

  private static readServer(value: unknown): ProjectMcpServerSnapshot
  {
    const server = ProjectFieldReader.object(value, [
      "id",
      "stableKey",
      "displayName",
      "url",
      "enabled",
      "transportPolicy",
      "authMode",
      "secretRef",
      "timeoutMs",
      "allowedTools",
      "deniedTools",
      "createdAt",
      "updatedAt",
    ]);

    const policy = server["transportPolicy"];
    const auth = server["authMode"];

    if (policy !== "streamable-http" && policy !== "legacy-sse-fallback") {
      throw new DocumentStoreError("schema_error", "unknown MCP transport policy");
    }

    if (auth !== "none" && auth !== "bearer" && auth !== "oauth") {
      throw new DocumentStoreError("schema_error", "unknown MCP authentication mode");
    }

    const url = ProjectFieldReader.text(server["url"], 2048);
    const parsed = new URL(url);

    if (parsed.username.length > 0 || parsed.password.length > 0 || !["http:", "https:"].includes(parsed.protocol)) {
      throw new DocumentStoreError("schema_error", "MCP URL must be HTTP(S) without embedded credentials");
    }

    return {
      id: ProjectFieldReader.text(server["id"], 128),
      stableKey: ProjectFieldReader.text(server["stableKey"], 128),
      displayName: ProjectFieldReader.text(server["displayName"], 128),
      url,
      enabled: ProjectFieldReader.flag(server["enabled"]),
      transportPolicy: policy,
      authMode: auth,
      secretRef: ProjectFieldReader.nullableText(server["secretRef"]),
      timeoutMs: ProjectFieldReader.integer(server["timeoutMs"]),
      allowedTools: server["allowedTools"] === null ? null : ProjectFieldReader.array(server["allowedTools"]).map((name) => ProjectFieldReader.text(name, 128)),
      deniedTools: ProjectFieldReader.array(server["deniedTools"]).map((name) => ProjectFieldReader.text(name, 128)),
      createdAt: ProjectFieldReader.text(server["createdAt"], 128),
      updatedAt: ProjectFieldReader.text(server["updatedAt"], 128),
    };
  }
}
