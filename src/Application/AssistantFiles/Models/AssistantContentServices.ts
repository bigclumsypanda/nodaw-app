import type { UserLibraryImporter } from "@/Application/Content/Models/UserLibraryImporter";
import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentPackSummary, ContentPort, ContentVerifyResult, UserLibraryImport } from "@/Application/Ports/Interfaces/ContentPort";

import type { AssistantContent } from "../Interfaces/AssistantContent";

export class AssistantContentServices implements AssistantContent
{
  private readonly port: Pick<ContentPort, "verify" | "remove" | "index" | "download">;
  private readonly importer: UserLibraryImporter;
  private readonly installed: () => readonly ContentPackSummary[];
  private readonly refresh: () => Promise<void>;

  constructor(dependencies: {
    readonly port: Pick<ContentPort, "verify" | "remove" | "index" | "download">;
    readonly importer: UserLibraryImporter;
    readonly installed: () => readonly ContentPackSummary[];
    readonly refresh: () => Promise<void>;
  })
  {
    this.port = dependencies.port;
    this.importer = dependencies.importer;
    this.installed = dependencies.installed;
    this.refresh = dependencies.refresh;
  }

  reload(): Promise<void>
  {
    return this.refresh();
  }

  packs(): readonly ContentPackSummary[]
  {
    return this.installed();
  }

  importLibrary(source: string): Promise<UserLibraryImport>
  {
    return this.importer.import(source, "assistant");
  }

  async verify(id: string): Promise<ContentVerifyResult>
  {
    const result = await this.port.verify(id);

    await this.refresh();

    return result;
  }

  async remove(id: string): Promise<void>
  {
    await this.port.remove(id);
    await this.refresh();
  }

  async index(): Promise<ContentIndex | null>
  {
    return this.port.index().catch(() => null);
  }

  async install(id: string): Promise<ContentPackSummary>
  {
    // Never pass accepted terms: a pack with terms is refused natively; the user accepts them on the Content page.
    const installed = await this.port.download(id, false);

    await this.refresh();

    return installed;
  }
}
