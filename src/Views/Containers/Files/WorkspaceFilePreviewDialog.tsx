import { AtSign, ChevronLeft, ChevronRight, Download, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { WorkspaceFileReading } from "@/Application/Projects/Workspace/Types/WorkspaceFileReading";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";
import { Button } from "@/Views/Components/Ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/Views/Components/Ui/dialog";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { WorkspaceFilePreviewDialogProps } from "@/Views/Models/Files/Interfaces/WorkspaceFilePreviewDialogProps";
import { WorkspaceFileKinds } from "@/Views/Models/Files/Models/WorkspaceFileKinds";

import { WorkspaceTakePreview } from "./WorkspaceTakePreview";

export function WorkspaceFilePreviewDialog({ file, thumbnail, read, takes, onClose, onMention, onSaveCopy }: WorkspaceFilePreviewDialogProps)
{
  const { t } = useTranslation("home");
  const [last, setLast] = useState(file);
  const shown = file ?? last;
  const take = shown !== null && WorkspaceFiles.isAudio(shown) && takes !== undefined;
  const [part, setPart] = useState(1);
  const [reading, setReading] = useState<Extract<WorkspaceFileReading, { readonly kind: "document" }> | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const image = file !== null && WorkspaceFiles.isImage(file);

  useEffect(() => {
    setPart(1);

    if (file !== null) {
      setLast(file);
    }
  }, [file]);

  useEffect(() => {
    setReading(null);
    setFailure(null);

    if (file === null || image || take) {
      return;
    }

    let live = true;

    read(file, part).then((result) => {
      if (live && result.kind === "document") {
        setReading(result);
      }
    }, (error: unknown) => {
      if (live) {
        setFailure(error instanceof Error ? error.message : String(error));
      }
    });

    return () => {
      live = false;
    };
  }, [file, image, part, read, take]);

  let body = <p className="py-10 text-center text-sm text-muted-foreground">{t("files.previewLoading")}</p>;

  if (take && shown !== null && takes !== undefined && thumbnail !== null) {
    body = (
      <WorkspaceTakePreview
        file={shown}
        takes={{
          ...takes,
          onOpenContent: () => {
            onClose();
            takes.onOpenContent();
          },
        }}
      />
    );
  } else if (failure !== null || thumbnail === null) {
    body = (
      <p className="flex items-center justify-center gap-2 py-10 text-sm text-warning" role="status">
        <TriangleAlert aria-hidden="true" className="size-4" />
        {failure ?? t("files.missing")}
      </p>
    );
  } else if (image && thumbnail !== undefined) {
    body = <img alt={file?.name ?? ""} className="mx-auto max-h-[65vh] max-w-full rounded-md object-contain" draggable={false} src={thumbnail} />;
  } else if (reading !== null) {
    body = (
      <pre className="max-h-[65vh] overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap" data-testid="workspace-file-text">
        {reading.text}
      </pre>
    );
  }

  return (
    <Dialog open={file !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl" data-testid="workspace-file-preview">
        <DialogHeader>
          <DialogTitle className="truncate">{shown?.name ?? ""}</DialogTitle>
          <DialogDescription>
            {shown === null ? "" : `${t(WorkspaceFileKinds.key(shown))} · ${ByteSizeLabel.format(shown.sizeBytes)}`}
          </DialogDescription>
        </DialogHeader>
        {body}
        <DialogFooter className="items-center sm:justify-between">
          <div className="flex items-center gap-1">
            {reading !== null && reading.parts > 1 && (
              <>
                <Button aria-label={t("files.previewPrevious")} disabled={reading.part <= 1} size="icon" variant="ghost" onClick={() => setPart(reading.part - 1)}>
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <span className="text-xs text-muted-foreground tabular-nums">{t("files.previewPart", { part: reading.part, parts: reading.parts })}</span>
                <Button aria-label={t("files.previewNext")} disabled={reading.part >= reading.parts} size="icon" variant="ghost" onClick={() => setPart(reading.part + 1)}>
                  <ChevronRight aria-hidden="true" />
                </Button>
              </>
            )}
          </div>
          {file !== null && (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => onSaveCopy(file)}>
                <Download aria-hidden="true" />
                {t("files.saveCopy")}
              </Button>
              <Button onClick={() => onMention(file)}>
                <AtSign aria-hidden="true" />
                {t("files.mention")}
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
