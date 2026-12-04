import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentPackSummary, ContentVerifyResult, UserLibraryImport } from "@/Application/Ports/Interfaces/ContentPort";

export interface AssistantContent
{
  packs(): readonly ContentPackSummary[];
  reload(): Promise<void>;
  importLibrary(source: string): Promise<UserLibraryImport>;
  verify(id: string): Promise<ContentVerifyResult>;
  remove(id: string): Promise<void>;
  index(): Promise<ContentIndex | null>;
  install(id: string): Promise<ContentPackSummary>;
}
