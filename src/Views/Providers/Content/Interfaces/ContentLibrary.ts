import type { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { UserLibraryImporter } from "@/Application/Content/Models/UserLibraryImporter";
import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentPackSummary, ContentVerifyResult } from "@/Application/Ports/Interfaces/ContentPort";
import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";
import type { ContentPreference } from "@/Application/Preferences/Interfaces/ContentPreference";
import type { StudioSetupPreference } from "@/Application/Preferences/Interfaces/StudioSetupPreference";

export interface ContentLibrary
{
  readonly root: string;
  readonly packs: readonly ContentPackSummary[];
  readonly catalog: ContentCatalog;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly lastError: string | null;
  readonly index: ContentIndex | null;
  readonly indexError: string | null;
  readonly preference: ContentPreference;
  readonly preferenceLoaded: boolean;
  readonly downloads: ReadonlyMap<string, ContentProgress | null>;
  readonly refresh: () => Promise<void>;
  readonly refreshIndex: () => Promise<void>;
  readonly install: () => Promise<void>;
  readonly download: (ids: readonly string[]) => Promise<void>;
  readonly cancelDownload: (id: string) => Promise<void>;
  readonly remove: (id: string) => Promise<void>;
  readonly verify: (id: string) => Promise<ContentVerifyResult>;
  readonly setOffered: (id: string, offered: boolean) => Promise<void>;
  readonly setEnabled: (id: string, enabled: boolean) => Promise<void>;
  readonly setInstrumentsOffered: (ids: readonly string[], offered: boolean) => Promise<void>;
  readonly acceptTerms: (id: string) => Promise<void>;
  readonly setSoundGeneration: (on: boolean) => Promise<void>;
  readonly answerCoreOffer: () => Promise<void>;
  readonly setStudioSetup: (change: Partial<StudioSetupPreference>) => Promise<void>;
  readonly demo: (id: string) => Promise<string>;
  readonly clearError: () => void;
  readonly libraries: UserLibraryImporter;
  readonly getCatalog: () => ContentCatalog;
}
