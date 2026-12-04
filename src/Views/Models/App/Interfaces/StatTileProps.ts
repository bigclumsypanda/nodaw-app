import type { LucideIcon } from "lucide-react";

export interface StatTileProps
{
  readonly icon: LucideIcon;
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  readonly testId?: string;
}
