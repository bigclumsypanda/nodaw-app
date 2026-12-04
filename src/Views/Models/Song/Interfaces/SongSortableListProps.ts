import type { ReactNode } from "react";

export interface SongSortableListProps
{
  readonly ids: readonly string[];
  readonly axis: "x" | "y";
  readonly onMove: (from: number, to: number) => void;
  readonly className?: string;
  readonly children: ReactNode;
}
