import type { MentionItem } from "@/Application/Chat/Mentions/Interfaces/MentionItem";
import type { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import type { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import type { TakeClipStore } from "@/Application/Projects/Takes/Models/TakeClipStore";
import type { WorkspaceFileSink } from "@/Application/Projects/Workspace/Interfaces/WorkspaceFileSink";
import type { SongMetadataService } from "@/Application/Projects/Workspace/Models/SongMetadataService";
import type { WorkspaceFileReader } from "@/Application/Projects/Workspace/Models/WorkspaceFileReader";
import type { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import type { WorkspaceFileReading } from "@/Application/Projects/Workspace/Types/WorkspaceFileReading";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import type { CoverDropChannel } from "@/Views/Models/Song/Models/CoverDropChannel";

export interface WorkspaceFilesController
{
  readonly service: WorkspaceFileService;
  readonly metadata: SongMetadataService;
  readonly coverDrops: CoverDropChannel;
  readonly reader: WorkspaceFileReader;
  readonly takes: TakeAnalyses;
  readonly cards: TakeCardReader;
  readonly clips: TakeClipStore;
  readonly read: (file: WorkspaceFile, part: number) => Promise<WorkspaceFileReading>;
  readonly attachments: WorkspaceFileSink;
  readonly registerMention: (insert: ((item: MentionItem) => void) | null) => void;
  readonly mentionItem: (item: MentionItem) => void;
  readonly mention: (file: WorkspaceFile) => void;
}
