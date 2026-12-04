import type { PreferenceRepository } from "@/Application/Persistence/Interfaces/PreferenceRepository";
import type { McpServerHostPort } from "@/Application/Ports/Interfaces/McpServerHostPort";
import type { ProjectRecoveryPort } from "@/Application/Ports/Interfaces/ProjectRecoveryPort";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { McpServerController } from "@/Views/Models/Chat/McpServer/McpServerController";
import { McpServerToolSetProvider } from "@/Views/Models/Chat/McpServer/McpServerToolSetProvider";

import { InMemoryProjectFilePort } from "./InMemoryProjectFilePort";

export function memoryPreferenceRepository(): PreferenceRepository
{
  const rows = new Map<string, string>();

  return {
    get: (key) => Promise.resolve(rows.get(key) ?? null),
    set: (key, value) => {
      rows.set(key, value);

      return Promise.resolve();
    },
    remove: (key) => {
      rows.delete(key);

      return Promise.resolve();
    },
    list: () => Promise.resolve([...rows].map(([key, value]) => ({ key, value, updatedAt: "" }))),
  };
}

export function fakeMcpServerController(host: McpServerHostPort & MockNativeBridge = new MockNativeBridge()): McpServerController
{
  const recovery: ProjectRecoveryPort = {
    writeProjectRecovery: () => Promise.resolve(),
    openProjectRecovery: () => Promise.reject(new Error("missing snapshot")),
    listProjectRecovery: () => Promise.resolve({ records: [], diagnostics: [] }),
    retireProjectRecovery: () => Promise.resolve(),
    deleteProjectRecovery: () => Promise.resolve(),
    runProjectRecoveryRetention: () => Promise.resolve({ removed: 0, remaining: 0 }),
  };

  return new McpServerController({
    host,
    preferences: PreferencesServiceFactory.create(memoryPreferenceRepository()),
    toolSets: new McpServerToolSetProvider({ getProject: () => null, projectFiles: new ProjectFileService(new InMemoryProjectFilePort(), recovery) }),
  });
}
