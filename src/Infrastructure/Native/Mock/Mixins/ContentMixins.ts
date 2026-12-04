import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentModelKind, ContentPackSummary, ContentPort, ContentVerifyResult, UserLibraryImport } from "@/Application/Ports/Interfaces/ContentPort";
import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";

import { DevContentIndex } from "../Models/DevContentIndex";
import type { MockNativeBridge } from "../Models/MockNativeBridge";

const MOCK_MODEL_KINDS: readonly ContentModelKind[] = ["perception", "sfx-generator", "music-analysis", "lyrics", "vocal-separation"];

export const contentMockMethods: ThisType<MockNativeBridge> & ContentPort = {
  contentRoot(this: MockNativeBridge): Promise<string>
  {
    this.calls.push("contentRoot");

    return Promise.resolve(this.mockContentRoot);
  },

  async list(this: MockNativeBridge): Promise<readonly ContentPackSummary[]>
  {
    this.calls.push("list");

    if (this.pendingContentIndex !== null) {
      const url = this.pendingContentIndex;

      this.pendingContentIndex = null;
      this.mockContentPacks.push(...await DevContentIndex.load(url));
    }

    return [...this.mockContentPacks];
  },

  pickContentSource(this: MockNativeBridge): Promise<string | null>
  {
    this.calls.push("pickContentSource");

    return Promise.resolve(this.nextContentSource);
  },

  install(this: MockNativeBridge, source: string): Promise<ContentPackSummary>
  {
    this.calls.push("install");

    if (this.failWith !== undefined) {
      return Promise.reject(this.failWith);
    }

    const id = source.split(/[\\/]/u).filter(Boolean).at(-1) ?? "pack";

    const pack: ContentPackSummary = {
      id,
      name: id,
      version: "1.0.0",
      revision: null,
      hash: id.padEnd(64, "0").slice(0, 64),
      license: { id: "CC0-1.0", author: "Mock", source: "https://example.com/mock" },
      instruments: [],
      models: [],
      gear: [],
      fileCount: 0,
      bytesTotal: 0,
      path: `${this.mockContentRoot}/${id}`,
      error: null,
      warnings: [],
      origin: null,
      library: null,
    };

    this.mockContentPacks.splice(0, this.mockContentPacks.length, ...this.mockContentPacks.filter((entry) => entry.id !== id), pack);

    return Promise.resolve(pack);
  },

  remove(this: MockNativeBridge, id: string): Promise<void>
  {
    this.calls.push("remove");

    if (this.failWith !== undefined) {
      return Promise.reject(this.failWith);
    }

    this.mockContentPacks.splice(0, this.mockContentPacks.length, ...this.mockContentPacks.filter((entry) => entry.id !== id));

    return Promise.resolve();
  },

  verify(this: MockNativeBridge, id: string): Promise<ContentVerifyResult>
  {
    this.calls.push("verify");

    return Promise.resolve({ id, valid: true, checked: 0, issues: [] });
  },

  freeSpace(this: MockNativeBridge): Promise<number | null>
  {
    return Promise.resolve(null);
  },

  modelKinds(this: MockNativeBridge): Promise<readonly ContentModelKind[]>
  {
    return Promise.resolve(MOCK_MODEL_KINDS);
  },

  index(this: MockNativeBridge): Promise<ContentIndex>
  {
    this.calls.push("index");

    return this.failWith === undefined ? Promise.resolve(this.mockContentIndex) : Promise.reject(this.failWith);
  },

  download(this: MockNativeBridge, id: string, acceptedTerms = false): Promise<ContentPackSummary>
  {
    this.calls.push("download");

    const indexed = this.mockContentIndex.packs.find((entry) => entry.id === id);

    if (indexed === undefined || this.failWith !== undefined) {
      return Promise.reject(this.failWith ?? new Error(`pack \`${id}\` is not in the content index`));
    }

    if (indexed.acceptance !== undefined && !acceptedTerms) {
      return Promise.reject(new Error(`pack \`${id}\` downloads only after its license terms are accepted`));
    }

    const pack: ContentPackSummary = {
      id,
      name: indexed.name,
      version: indexed.version,
      revision: indexed.revision,
      hash: indexed.revision,
      license: indexed.license,
      instruments: indexed.instruments.map((instrument) => ({ ...instrument, path: `${instrument.id.split("/")[1] ?? "instrument"}.sfz`, gainDb: 0 })),
      models: (indexed.models ?? []).map((model) => ({ ...model, kind: MOCK_MODEL_KINDS.find((kind) => kind === model.kind) ?? "sfx-generator", version: indexed.version })),
      gear: [],
      fileCount: 0,
      bytesTotal: indexed.installedBytes,
      path: `${this.mockContentRoot}/${id}`,
      error: null,
      warnings: [],
      origin: null,
      library: null,
    };

    this.mockContentPacks.splice(0, this.mockContentPacks.length, ...this.mockContentPacks.filter((entry) => entry.id !== id), pack);

    return Promise.resolve(pack);
  },

  pickLibrary(this: MockNativeBridge, _kind: "folder" | "file"): Promise<string | null>
  {
    this.calls.push("pickLibrary");

    return Promise.resolve(this.nextContentSource);
  },

  addLibrary(this: MockNativeBridge, source: string): Promise<UserLibraryImport>
  {
    this.calls.push("addLibrary");

    const name = source.split(/[\\/]/u).filter(Boolean).at(-1) ?? "Library";
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "") || "library";
    const id = `user-${slug}`;

    const pack: ContentPackSummary = {
      id,
      name,
      version: "1",
      revision: null,
      hash: id.padEnd(64, "0").slice(0, 64),
      license: { id: "user-owned", author: "You", source: "" },
      instruments: [{ id: `${id}/${slug}`, name, path: `sfz/${slug}.sfz`, roles: ["keys"], tags: ["user"], description: `${name}, from your library.`, gainDb: 0 }],
      models: [],
      gear: [],
      fileCount: 1,
      bytesTotal: 0,
      path: `${this.mockContentRoot}/${id}`,
      error: null,
      warnings: [],
      origin: "user",
      library: { path: source, format: "sfz", missing: false },
    };

    this.mockContentPacks.splice(0, this.mockContentPacks.length, ...this.mockContentPacks.filter((entry) => entry.id !== id), pack);

    return Promise.resolve({ pack, notes: [] });
  },

  cancelLibraryImport(this: MockNativeBridge): Promise<void>
  {
    this.calls.push("cancelLibraryImport");

    return Promise.resolve();
  },

  locateLibrary(this: MockNativeBridge, id: string): Promise<ContentPackSummary | null>
  {
    this.calls.push("locateLibrary");

    return Promise.resolve(this.mockContentPacks.find((entry) => entry.id === id) ?? null);
  },

  cancelDownload(this: MockNativeBridge, _id: string): Promise<boolean>
  {
    this.calls.push("cancelDownload");

    return Promise.resolve(false);
  },

  listenForContentProgress(this: MockNativeBridge, listener: (progress: ContentProgress) => void): Promise<() => void>
  {
    this.contentProgressListeners.add(listener);

    return Promise.resolve(() => this.contentProgressListeners.delete(listener));
  },

  demo(this: MockNativeBridge, _id: string): Promise<string>
  {
    this.calls.push("demo");

    return Promise.resolve("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgLsAAAB3AQACABAAZGF0YQAAAAA=");
  },
};
