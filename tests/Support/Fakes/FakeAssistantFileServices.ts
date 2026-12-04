import type { AssistantContent } from "@/Application/AssistantFiles/Interfaces/AssistantContent";
import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import { AssistantActivityLog } from "@/Application/AssistantFiles/Models/AssistantActivityLog";
import type { AssistantLibraryCandidate, AssistantLocations } from "@/Application/Ports/Interfaces/AssistantStudioPort";
import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentPackSummary, ContentVerifyResult, UserLibraryImport } from "@/Application/Ports/Interfaces/ContentPort";
import type { ExportSongsResult } from "@/Application/Ports/Interfaces/ExportSongsResult";
import type { SongsExportOptions } from "@/Application/Songs/Interfaces/SongsExportOptions";
import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";

import { contentPackFixture } from "./ContentPackFixture";

export class FakeAssistantFileServices implements AssistantFileServices
{
  locations: AssistantLocations = {
    platform: "linux",
    libraries: "/home/user/Documents/NoDAW/Libraries",
    exports: "/home/user/Music/NoDAW",
    content: null,
    clap: "/home/user/.clap",
    vst3: "/home/user/.vst3",
  };

  candidates: readonly AssistantLibraryCandidate[] = [];
  on = true;
  installedPacks: ContentPackSummary[] = [];
  contentIndex: ContentIndex = { format: { id: "nodaw/content-index", version: 1 }, packs: [] };
  readonly imports: string[] = [];
  readonly removed: string[] = [];
  readonly installs: string[] = [];
  readonly exports: Array<SongsExportOptions & { readonly folder: string }> = [];
  readonly activity = new AssistantActivityLog(null, () => "2026-10-15T00:00:00.000Z");
  readonly recorded: string[] = [];
  exportGate: Promise<void> | null = null;

  readonly studio = {
    assistantLocations: (): Promise<AssistantLocations> => Promise.resolve(this.locations),
    assistantLibraryCandidates: (): Promise<readonly AssistantLibraryCandidate[]> => Promise.resolve(this.candidates),
  };

  readonly content: AssistantContent = {
    packs: () => this.installedPacks,
    reload: () => Promise.resolve(),
    importLibrary: (source) => this.importLibrary(source),
    verify: (id): Promise<ContentVerifyResult> => Promise.resolve({ id, valid: true, checked: 3, issues: [] }),
    remove: (id) => {
      this.removed.push(id);
      this.installedPacks = this.installedPacks.filter((pack) => pack.id !== id);

      return Promise.resolve();
    },
    index: () => Promise.resolve(this.contentIndex),
    install: (id) => {
      this.installs.push(id);

      const pack = contentPackFixture({ id, name: id });

      this.installedPacks.push(pack);

      return Promise.resolve(pack);
    },
  };

  constructor()
  {
    this.activity.subscribe((_project, entry) => this.recorded.push(entry.summary));
  }

  enabled = (): Promise<boolean> => Promise.resolve(this.on);

  exportSongs = async (
    options: SongsExportOptions & { readonly folder: string },
    run?: { readonly signal?: AbortSignal; readonly onStep?: (step: SongsExportStep) => void },
  ): Promise<ExportSongsResult | null> => {
    this.exports.push(options);
    run?.onStep?.({ phase: "mix", index: 0, total: options.songIds.length, song: "First" });
    await this.exportGate;
    run?.signal?.throwIfAborted();

    const files = options.songIds.map((_id, index) => ({
      number: index + 1,
      path: `${options.folder}/${String(index + 1).padStart(2, "0")}.${options.format}`,
      loudSectionsLufs: -9,
      integratedLufs: -10,
      truePeakDb: -1,
      matchDb: 0,
    }));

    return { folder: options.folder, files, referenceLufs: -9, warnings: [] };
  };

  private importLibrary(source: string): Promise<UserLibraryImport>
  {
    this.imports.push(source);

    const name = source.split("/").at(-1) ?? source;
    const pack = contentPackFixture({ id: `user-${name.toLowerCase()}`, name, origin: "user", library: { path: source, format: "sfz", missing: false } });

    this.installedPacks.push(pack);

    return Promise.resolve({ pack, notes: [] });
  }
}
