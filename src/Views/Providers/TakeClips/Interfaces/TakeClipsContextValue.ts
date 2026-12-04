import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import type { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import type { TakeClipStore } from "@/Application/Projects/Takes/Models/TakeClipStore";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

export interface TakeClipsContextValue
{
  readonly clips: TakeClipStore;
  readonly takes: TakeAnalyses;
  readonly cards: TakeCardReader;
  readonly files: ProjectFileService;
  readonly openContent: () => void;
  readonly pickFiles: () => Promise<readonly WorkspaceFile[]>;
}
