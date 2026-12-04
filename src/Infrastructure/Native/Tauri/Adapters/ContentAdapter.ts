import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { ContentIndex } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentModelKind, ContentPackSummary, ContentPort, ContentVerifyResult, UserLibraryImport } from "@/Application/Ports/Interfaces/ContentPort";
import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";

import { CONTENT_PROGRESS_EVENT } from "../Config/ContentConfig";

export class ContentAdapter
{
  static create(): ContentPort
  {
    const call = <T>(command: string, arguments_?: Record<string, unknown>): Promise<T> => ContentAdapter.call<T>(command, arguments_);

    return {
      contentRoot: (): Promise<string> => call<string>("content.root"),
      list: (): Promise<readonly ContentPackSummary[]> => call<readonly ContentPackSummary[]>("content.list"),
      pickContentSource: (): Promise<string | null> => call<string | null>("content.pick_source"),
      install: (source: string): Promise<ContentPackSummary> => call<ContentPackSummary>("content.install", { request: { source } }),
      remove: (id: string): Promise<void> => call<void>("content.remove", { request: { id } }),
      verify: (id: string): Promise<ContentVerifyResult> => call<ContentVerifyResult>("content.verify", { request: { id } }),
      index: (): Promise<ContentIndex> => call<ContentIndex>("content.index"),
      freeSpace: (): Promise<number | null> => call<number | null>("content.free_space"),
      modelKinds: (): Promise<readonly ContentModelKind[]> => call<readonly ContentModelKind[]>("content.model_kinds"),
      download: (id: string, acceptedTerms = false): Promise<ContentPackSummary> => call<ContentPackSummary>("content.download", { request: { id, acceptedTerms } }),
      pickLibrary: (kind: "folder" | "file"): Promise<string | null> => call<string | null>("content.pick_library", { request: { kind } }),
      addLibrary: (source: string, by: "user" | "assistant"): Promise<UserLibraryImport> => call<UserLibraryImport>("content.add_library", { request: { source, assistant: by === "assistant" } }),
      cancelLibraryImport: (): Promise<void> => call<void>("content.cancel_library_import"),
      locateLibrary: (id: string): Promise<ContentPackSummary | null> => call<ContentPackSummary | null>("content.locate_library", { request: { id } }),
      cancelDownload: (id: string): Promise<boolean> => call<boolean>("content.cancel_download", { request: { id } }),
      demo: (id: string): Promise<string> => call<string>("content.demo", { request: { id } }),
      listenForContentProgress: (listener): Promise<() => void> =>
        listen<unknown>(CONTENT_PROGRESS_EVENT, (event) => {
          const progress = ContentAdapter.progress(event.payload);

          if (progress !== null) {
            listener(progress);
          }
        }),
    };
  }

  private static async call<T>(command: string, arguments_?: Record<string, unknown>): Promise<T>
  {
    try {
      return await invoke<T>(command, arguments_);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }

  private static progress(payload: unknown): ContentProgress | null
  {
    if (typeof payload !== "object" || payload === null) {
      return null;
    }

    const record = payload as Readonly<Record<string, unknown>>;
    const { id, phase, done, total } = record;
    const knownPhase = phase === "install" || phase === "verify" || phase === "download" || phase === "extract" || phase === "import";

    if (typeof id !== "string" || !knownPhase || typeof done !== "number" || typeof total !== "number") {
      return null;
    }

    return { id, phase, done, total };
  }
}
