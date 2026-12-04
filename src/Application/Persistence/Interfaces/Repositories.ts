import type { AgentLibraryRepository } from "../Repositories/AgentLibraryRepository";
import type { AssistantActivityRepository } from "../Repositories/AssistantActivityRepository";
import type { PluginIndexRepository } from "../Repositories/PluginIndexRepository";
import type { PluginLibraryRepository } from "../Repositories/PluginLibraryRepository";
import type { SoundEffectRepository } from "../Repositories/SoundEffectRepository";
import type { ChatRepository } from "./ChatRepository";
import type { DocumentRepository } from "./DocumentRepository";
import type { PreferenceRepository } from "./PreferenceRepository";
import type { ProviderRepository } from "./ProviderRepository";
import type { RecentRepository } from "./RecentRepository";
import type { SchemaRepository } from "./SchemaRepository";

export interface Repositories
{
  readonly documents: DocumentRepository;
  readonly recents: RecentRepository;
  readonly preferences: PreferenceRepository;
  readonly chat: ChatRepository;
  readonly providers: ProviderRepository;
  readonly schema: SchemaRepository;
  readonly pluginIndex: PluginIndexRepository;
  readonly pluginLibrary: PluginLibraryRepository;
  readonly assistantActivity: AssistantActivityRepository;
  readonly agentLibrary: AgentLibraryRepository;
  readonly soundEffects: SoundEffectRepository;
}
