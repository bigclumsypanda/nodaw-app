import type { Repositories } from "../Interfaces/Repositories";
import type { RepositoriesConfig } from "../Interfaces/RepositoriesConfig";
import type { RepositoryContext } from "../Interfaces/RepositoryContext";
import { AgentLibraryRepository } from "./AgentLibraryRepository";
import { AssistantActivityRepository } from "./AssistantActivityRepository";
import { ChatRepository } from "./ChatRepository";
import { DocumentRepository } from "./DocumentRepository";
import { PluginIndexRepository } from "./PluginIndexRepository";
import { PluginLibraryRepository } from "./PluginLibraryRepository";
import { PreferenceRepository } from "./PreferenceRepository";
import { ProviderRepository } from "./ProviderRepository";
import { RecentRepository } from "./RecentRepository";
import { SchemaRepository } from "./SchemaRepository";
import { SoundEffectRepository } from "./SoundEffectRepository";

export class RepositoriesFactory
{
  static create(config: RepositoriesConfig): Repositories
  {
    const context: RepositoryContext = {
      port: config.port,
      assertUsable: config.guards.assertUsable,
      assertWritable: config.guards.assertWritable,
      onChanged: config.onChanged ?? (() => undefined),
    };

    return {
      documents: new DocumentRepository(context),
      recents: new RecentRepository(context),
      preferences: new PreferenceRepository(context),
      chat: new ChatRepository(context),
      providers: new ProviderRepository(context),
      schema: new SchemaRepository(context),
      pluginIndex: new PluginIndexRepository(context),
      pluginLibrary: new PluginLibraryRepository(context),
      assistantActivity: new AssistantActivityRepository(context),
      agentLibrary: new AgentLibraryRepository(context),
      soundEffects: new SoundEffectRepository(context),
    };
  }
}
