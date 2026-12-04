import { useTranslation } from "react-i18next";

import { Badge } from "@/Views/Components/Ui/badge";
import type { ScratchRecord } from "@/Views/Models/Song/Types/ScratchRecord";

export function ScratchRecordsRow({ records, sound }: { readonly records: readonly ScratchRecord[]; readonly sound: string })
{
  const { t } = useTranslation("home");

  return (
    <div className="flex flex-col gap-1.5 border-b pb-3" data-testid="sound-scratch-records">
      <span className="text-xs text-muted-foreground">{t("bootstrap.soundScratchRecords")}</span>
      <div className="flex flex-wrap items-center gap-1">
        {records.map((record) => (
          <Badge key={`${record.sample ?? ""}:${record.stem ?? ""}:${record.from}`} className="font-mono text-[11px]" variant="secondary">
            {[record.sample ?? (sound === "" ? t("bootstrap.soundScratchTrackSound") : sound), record.stem, t("bootstrap.soundScratchFrom", { from: record.from })].filter((part) => part !== null)
              .join(" · ")}
          </Badge>
        ))}
      </div>
    </div>
  );
}
