import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { MentionItem } from "@/Application/Chat/Mentions/Interfaces/MentionItem";
import type { MusicAnalysisPort } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import { TakeClipStore } from "@/Application/Projects/Takes/Models/TakeClipStore";
import type { WorkspaceFileSink } from "@/Application/Projects/Workspace/Interfaces/WorkspaceFileSink";
import { SongMetadataService } from "@/Application/Projects/Workspace/Models/SongMetadataService";
import { WorkspaceFileReader } from "@/Application/Projects/Workspace/Models/WorkspaceFileReader";
import { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFileMentions } from "@/Views/Models/Files/Models/WorkspaceFileMentions";
import { CoverDropChannel } from "@/Views/Models/Song/Models/CoverDropChannel";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";

import type { WorkspaceFilesController } from "./Interfaces/WorkspaceFilesController";

export function useWorkspaceFiles(files: ProjectFileService, port: WorkspaceFilePort & MusicAnalysisPort): WorkspaceFilesController
{
  const { t } = useTranslation("home");
  const { notify } = useNotifications();
  const insert = useRef<((item: MentionItem) => void) | null>(null);
  const pending = useRef<MentionItem | null>(null);
  const service = useMemo(() => new WorkspaceFileService(files, port), [files, port]);
  const metadata = useMemo(() => new SongMetadataService(files, port), [files, port]);
  const coverDrops = useMemo(() => new CoverDropChannel(), []);
  const takes = useMemo(() => new TakeAnalyses(files, port), [files, port]);
  const cards = useMemo(() => new TakeCardReader(takes, files, port), [files, port, takes]);
  const reader = useMemo(() => new WorkspaceFileReader(port, { takes: cards }), [cards, port]);
  const clips = useMemo(() => new TakeClipStore({ files, takes, cards, port }), [cards, files, port, takes]);

  useEffect(() => takes.start(), [takes]);
  useEffect(() => clips.start(), [clips]);

  useEffect(() => {
    files.assets.takeStems.setResolver((project) => clips.stemFiles(project));
    files.scores.setClipCheck((text) => clips.problems(text));
  }, [clips, files]);

  const read = useCallback((file: WorkspaceFile, part: number) => reader.read(file, part), [reader]);

  const attachments = useMemo((): WorkspaceFileSink => ({
    add: async (upload) => {
      try {
        const result = await service.add([upload]);

        if (result.rejected.length > 0) {
          notify(t("files.rejected", { reasons: result.rejected.join("; ") }), { tone: "error" });
        }

        return result.added[0] ?? null;
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error), { tone: "error" });

        return null;
      }
    },
  }), [notify, service, t]);

  const registerMention = useCallback((next: ((item: MentionItem) => void) | null): void => {
    insert.current = next;

    const waiting = pending.current;

    if (next !== null && waiting !== null) {
      pending.current = null;
      next(waiting);
    }
  }, []);

  const mentionItem = useCallback((item: MentionItem): void => {
    if (insert.current === null) {
      pending.current = item;

      return;
    }

    insert.current(item);
  }, []);

  const mention = useCallback((file: WorkspaceFile): void => mentionItem(WorkspaceFileMentions.item(file)), [mentionItem]);

  return useMemo(() => ({ service, metadata, coverDrops, reader, takes, cards, clips, read, attachments, registerMention, mention, mentionItem }), [
    attachments,
    cards,
    clips,
    coverDrops,
    mention,
    mentionItem,
    metadata,
    read,
    reader,
    registerMention,
    service,
    takes,
  ]);
}
