import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Progress } from "@/Views/Components/Ui/progress";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { PackDownloadStatusProps } from "@/Views/Models/Content/Interfaces/PackDownloadStatusProps";
import { useContent } from "@/Views/Providers/Content/content-context";

export function PackDownloadStatus({ id, progress }: PackDownloadStatusProps)
{
  const { t } = useTranslation("content");
  const { cancelDownload } = useContent();
  const downloading = progress !== null && progress.phase === "download";
  const percent = downloading && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  let label = t("pack.waiting");
  let value = 0;

  if (downloading) {
    label = `${ByteSizeLabel.format(progress.done)} / ${ByteSizeLabel.format(progress.total)}`;
    value = percent;
  } else if (progress !== null) {
    label = t("pack.extracting");
    value = 100;
  }

  return (
    <div className="flex min-w-48 flex-col gap-1.5" data-testid={`content-download-${id}`}>
      <Progress aria-label={label} value={value} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground tabular-nums">{label}</span>
        <Button size="sm" variant="ghost" disabled={progress !== null && !downloading} onClick={() => void cancelDownload(id)}>
          {t("pack.cancel")}
        </Button>
      </div>
    </div>
  );
}
