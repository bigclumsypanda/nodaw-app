import { Info, TriangleAlert } from "lucide-react";

import type { SongStatusNotesProps } from "@/Views/Models/Song/Interfaces/SongStatusNotesProps";

import { ExportProgressBar } from "./ExportProgressBar";

export function SongStatusNotes({ warning, info, activity, onDismissActivity }: SongStatusNotesProps)
{
  return (
    <>
      {warning !== null && (
        <div className="flex shrink-0 items-center gap-2 border-b border-warning/30 bg-warning/10 px-4 py-1.5 text-xs text-warning" data-testid="song-note" role="status">
          <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          {warning}
        </div>
      )}
      {info !== null && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-accent/50 px-4 py-1.5 text-xs text-accent-foreground" data-testid="export-note" role="status">
          <Info aria-hidden="true" className="size-3.5 shrink-0" />
          {info}
        </div>
      )}
      {activity !== null && <ExportProgressBar activity={activity} onDismiss={onDismissActivity} />}
    </>
  );
}
