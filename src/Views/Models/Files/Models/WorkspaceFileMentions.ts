import { FILE_MENTION_TYPE } from "@/Application/Chat/Mentions/Config/AttachmentMentionConfig";
import type { MentionItem } from "@/Application/Chat/Mentions/Interfaces/MentionItem";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

export class WorkspaceFileMentions
{
  static of(files: readonly WorkspaceFile[]): readonly MentionItem[]
  {
    return files.map((file) => WorkspaceFileMentions.item(file));
  }

  static item(file: WorkspaceFile): MentionItem
  {
    return { type: FILE_MENTION_TYPE, id: file.id, label: file.name, description: WorkspaceFiles.isImage(file) ? "picture" : "document" };
  }
}
