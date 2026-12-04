import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import type { AgentLibraryServices } from "@/Application/AgentLibrary/Interfaces/AgentLibraryServices";
import { AgentLibrary } from "@/Application/AgentLibrary/Models/AgentLibrary";
import type { McpServices } from "@/Application/Mcp/Interfaces/McpServices";
import { McpServiceFactory } from "@/Application/Mcp/Models/McpServiceFactory";
import type { DatabaseService } from "@/Application/Persistence/Interfaces/DatabaseService";
import { ProjectAgentResourcesServiceFactory } from "@/Application/Projects/AgentResources/ProjectAgentResourcesServiceFactory";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export function useAgentLibrary(input: {
  readonly persistence: DatabaseService;
  readonly files: ProjectFileService;
  readonly project: ProjectFile | null;
  readonly mcpServices: McpServices;
}): AgentLibraryServices
{
  const { persistence, files, project, mcpServices } = input;
  const library = useMemo(() => new AgentLibrary(persistence.agentLibrary), [persistence]);
  const revision = useSyncExternalStore(useCallback((listener) => library.subscribe(listener), [library]), () => library.revision);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void library.load().catch((error: unknown) => console.warn("[nodaw] agent library could not be read", error)).finally(() => setLoaded(true));
  }, [library]);

  const services = useMemo(() => {
    const mcp = (repository: Parameters<typeof McpServiceFactory.create>[0]["repository"]) =>
      McpServiceFactory.create({ repository, secretStore: mcpServices.secretStore, clientFactory: mcpServices.clientFactory });

    return {
      library: { skills: ProjectAgentResourcesServiceFactory.library(library), mcp: mcp(ProjectAgentResourcesServiceFactory.libraryMcpRepository(library)) },
      project: { resources: ProjectAgentResourcesServiceFactory.create(files, library), mcp: mcp(ProjectAgentResourcesServiceFactory.mcpRepository(files, library)) },
    };
  }, [files, library, mcpServices]);

  const carried = project?.agentConfiguration.carried;

  useEffect(() => {
    if (!loaded || carried === undefined || project === null) {
      return;
    }

    void library.adopt(carried).then(() => {
      const current = files.current();

      if (current?.id === project.id && current.agentConfiguration.carried !== undefined) {
        const { carried: _moved, ...agentConfiguration } = current.agentConfiguration;

        files.update({ ...current, agentConfiguration }, "Move skills and MCP servers into the agent library", "agent:library");
      }
    }).catch((error: unknown) => console.warn("[nodaw] agent library could not take in the project's entries", error));
  }, [carried, files, library, loaded, project]);

  const projectId = project?.id ?? null;
  const mcpChoices = project?.agentConfiguration.mcpChoices;
  const [servers, setServers] = useState<string | null>(null);

  useEffect(() => {
    if (projectId === null || !loaded) {
      setServers(null);

      return;
    }

    let live = true;

    void services.project.mcp.runtimeServers(projectId).then((configs) => {
      if (live) {
        setServers(JSON.stringify({ projectId, configs }));
      }
    });

    return () => {
      live = false;
    };
  }, [loaded, mcpChoices, projectId, revision, services]);

  useEffect(() => {
    if (servers === null) {
      void mcpServices.runtime.deactivate();

      return;
    }

    const { projectId: id, configs } = JSON.parse(servers) as { readonly projectId: string; readonly configs: Parameters<McpServices["runtime"]["activate"]>[1] };

    void mcpServices.runtime.activate(id, configs).catch((error: unknown) => console.warn("[nodaw] remote MCP activation failed", error));
  }, [mcpServices, servers]);

  const skillCount = loaded ? library.get().skills.length : null;
  const serverCount = loaded ? library.get().mcpServers.length : null;

  return useMemo(() => ({ ...services, counts: skillCount === null || serverCount === null ? null : { skills: skillCount, mcpServers: serverCount } }), [services, skillCount, serverCount]);
}
