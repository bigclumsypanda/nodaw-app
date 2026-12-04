import { AtSign, Download, FolderOpen, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { type DragEvent, type KeyboardEvent, type MouseEvent, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { WorkspaceFileAddResult } from "@/Application/Projects/Workspace/Interfaces/WorkspaceFileAddResult";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";
import { Button } from "@/Views/Components/Ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/Views/Components/Ui/context-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/Views/Components/Ui/empty";
import { useWorkspaceFileThumbnails } from "@/Views/Hooks/Files/useWorkspaceFileThumbnails";
import { cn } from "@/Views/Lib/Cn/cn";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import { WORKSPACE_FILE_DELETED_NOTICE_MS } from "@/Views/Models/Files/Config/WorkspaceFilesPanelConfig";
import type { WorkspaceFilesPanelProps } from "@/Views/Models/Files/Interfaces/WorkspaceFilesPanelProps";
import { DroppedFiles } from "@/Views/Models/Files/Models/DroppedFiles";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";

import { WorkspaceFilePreviewDialog } from "./WorkspaceFilePreviewDialog";
import { WorkspaceFileRenameDialog } from "./WorkspaceFileRenameDialog";
import { WorkspaceFileTile } from "./WorkspaceFileTile";

export function WorkspaceFilesPanel({ files, service, read, takes, dropping = false, onMention, onUndo }: WorkspaceFilesPanelProps)
{
  const { t } = useTranslation("home");
  const { notify } = useNotifications();
  const [selected, setSelected] = useState<string | null>(null);
  const [menuFile, setMenuFile] = useState<WorkspaceFile | null>(null);
  const [opened, setOpened] = useState<WorkspaceFile | null>(null);
  const [renaming, setRenaming] = useState<WorkspaceFile | null>(null);
  const [dragging, setDragging] = useState(false);
  const [adding, setAdding] = useState(false);
  const readBytes = useCallback((file: WorkspaceFile) => service.read(file), [service]);
  const thumbnails = useWorkspaceFileThumbnails(files, readBytes);
  const total = files.reduce((sum, file) => sum + file.sizeBytes, 0);

  const openedTakes = useMemo(() =>
    takes === undefined ? undefined : {
      ...takes,
      onNewSong: (name: string, score: string): boolean => {
        const made = takes.onNewSong(name, score);

        if (made) {
          setOpened(null);
        }

        return made;
      },
    }, [takes]);

  const report = (result: WorkspaceFileAddResult | null): void => {
    if (result !== null && result.rejected.length > 0) {
      notify(t("files.rejected", { reasons: result.rejected.join("; ") }), { tone: "error" });
    }

    const last = result?.added.at(-1);

    if (last !== undefined) {
      setSelected(last.id);
    }
  };

  const run = (work: () => Promise<WorkspaceFileAddResult | null>): void => {
    setAdding(true);
    work().then(report, (error: unknown) => notify(error instanceof Error ? error.message : String(error), { tone: "error" })).finally(() => setAdding(false));
  };

  const drop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragging(false);

    const dropped = DroppedFiles.of(event.dataTransfer);

    if (dropped.length > 0) {
      run(async () => service.add(await Promise.all(dropped.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })))));
    }
  };

  const dragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!DroppedFiles.carriesFiles(event.dataTransfer)) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  };

  const remove = (file: WorkspaceFile): void => {
    service.remove(file.id);
    setSelected(null);
    notify(t("files.deleted", { name: file.name }), { tone: "info", durationMs: WORKSPACE_FILE_DELETED_NOTICE_MS, action: { label: t("files.undo"), onClick: onUndo } });
  };

  const saveCopy = (file: WorkspaceFile): void => {
    service.saveCopy(file).then(
      (saved) => saved && notify(t("files.saved", { name: file.name }), { tone: "success" }),
      (error: unknown) => notify(error instanceof Error ? error.message : String(error), { tone: "error" }),
    );
  };

  const rename = (id: string, name: string): string | null => {
    try {
      service.rename(id, name);

      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  const selectedFile = files.find((file) => file.id === selected) ?? null;

  const keyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (selectedFile === null) {
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      setOpened(selectedFile);
    } else if (event.key === "F2") {
      event.preventDefault();
      setRenaming(selectedFile);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove(selectedFile);
    }
  };

  const openMenu = (event: MouseEvent<HTMLDivElement>): void => {
    const id = event.target instanceof Element ? event.target.closest("[data-file-id]")?.getAttribute("data-file-id") : null;
    const file = files.find((candidate) => candidate.id === id);

    if (file === undefined) {
      event.preventDefault();

      return;
    }

    setSelected(file.id);
    setMenuFile(file);
  };

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      data-file-drop="files"
      data-testid="workspace-files"
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDragOver={dragOver}
      onDrop={drop}
    >
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums">
          {files.length > 0 && t("files.summary", { count: files.length, size: ByteSizeLabel.format(total) })}
        </p>
        <Button data-testid="workspace-files-add" disabled={adding} size="sm" variant="outline" onClick={() => run(() => service.pick())}>
          <Plus aria-hidden="true" />
          {adding ? t("files.adding") : t("files.add")}
        </Button>
      </div>
      {files.length === 0 && (
        <Empty className="flex-1 border-0" data-testid="workspace-files-empty">
          <EmptyHeader>
            <FolderOpen aria-hidden="true" className="size-8 text-muted-foreground" strokeWidth={1.5} />
            <EmptyTitle className="text-sm">{t("files.emptyTitle")}</EmptyTitle>
            <EmptyDescription className="text-xs">{t("files.emptyDescription")}</EmptyDescription>
            <EmptyDescription className="text-[11px]">{t("files.formats")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {files.length > 0 && (
        <ContextMenu>
          <ContextMenuTrigger asChild onContextMenu={openMenu}>
            <div
              aria-label={t("files.grid")}
              className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,7.5rem)] content-start gap-2 overflow-y-auto p-4 outline-none"
              data-testid="workspace-files-grid"
              role="listbox"
              tabIndex={-1}
              onClick={(event) => event.target === event.currentTarget && setSelected(null)}
              onKeyDown={keyDown}
            >
              {files.map((file) => (
                <WorkspaceFileTile
                  key={file.id}
                  file={file}
                  selected={file.id === selected}
                  takes={takes}
                  thumbnail={WorkspaceFiles.isImage(file) ? thumbnails.get(file.sha256) : undefined}
                  onOpen={setOpened}
                  onSelect={(next) => setSelected(next.id)}
                />
              ))}
            </div>
          </ContextMenuTrigger>
          {menuFile !== null && (
            <ContextMenuContent className="w-52" data-testid="workspace-file-menu">
              <ContextMenuItem onSelect={() => setOpened(menuFile)}>
                <FolderOpen aria-hidden="true" />
                {t("files.open")}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onMention(menuFile)}>
                <AtSign aria-hidden="true" />
                {t("files.mention")}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={() => setRenaming(menuFile)}>
                <Pencil aria-hidden="true" />
                {t("files.rename")}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => saveCopy(menuFile)}>
                <Download aria-hidden="true" />
                {t("files.saveCopy")}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem variant="destructive" onSelect={() => remove(menuFile)}>
                <Trash2 aria-hidden="true" />
                {t("files.delete")}
              </ContextMenuItem>
            </ContextMenuContent>
          )}
        </ContextMenu>
      )}
      <div
        aria-hidden={!dragging && !dropping}
        className={cn(
          "pointer-events-none absolute inset-2 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary/60 bg-background/85 text-sm font-medium text-primary opacity-0 transition-opacity duration-150",
          (dragging || dropping) && "opacity-100",
        )}
        data-testid="workspace-files-drop"
      >
        <Upload aria-hidden="true" className="size-6" />
        {t("files.dropHint")}
      </div>
      <WorkspaceFilePreviewDialog
        file={opened}
        read={read}
        takes={openedTakes}
        thumbnail={opened === null ? undefined : thumbnails.get(opened.sha256)}
        onClose={() => setOpened(null)}
        onMention={(file) => {
          setOpened(null);
          onMention(file);
        }}
        onSaveCopy={saveCopy}
      />
      <WorkspaceFileRenameDialog file={renaming} onClose={() => setRenaming(null)} onRename={rename} />
    </div>
  );
}
