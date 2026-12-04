import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/Views/Components/Ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { EXPORT_LOOP_FORMATS } from "@/Views/Models/Song/Config/ExportFormatConfig";

export interface ExportLoopDialogProps
{
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onExport: (format: string) => void;
}

export function ExportLoopDialog({ open, onOpenChange, onExport }: ExportLoopDialogProps)
{
  const { t } = useTranslation("home");
  const [format, setFormat] = useState(EXPORT_LOOP_FORMATS[0]?.id ?? "wav16");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="export-loop-dialog">
        <DialogHeader>
          <DialogTitle>{t("bootstrap.exportLoopTitle")}</DialogTitle>
          <DialogDescription>{t("bootstrap.exportLoopFormatHint")}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="export-loop-format">
            {t("bootstrap.exportLoopFormat")}
          </label>
          <Select value={format} onValueChange={setFormat}>
            <SelectTrigger aria-label={t("bootstrap.exportLoopFormat")} className="w-60" id="export-loop-format" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EXPORT_LOOP_FORMATS.map((candidate) => (
                <SelectItem key={candidate.id} value={candidate.id}>
                  {t(candidate.labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground" data-testid="export-loop-crossfade-hint">
          {t("bootstrap.exportLoopCrossfadeHint")}
        </p>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("bootstrap.exportLoopCancel")}
          </Button>
          <Button
            data-testid="export-loop-confirm"
            type="button"
            onClick={() => {
              onOpenChange(false);
              onExport(format);
            }}
          >
            {t("bootstrap.exportLoopConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
