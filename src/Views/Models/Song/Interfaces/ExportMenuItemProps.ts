import type { LucideIcon } from "lucide-react";

export interface ExportMenuItemProps
{
  readonly icon: LucideIcon;
  readonly label: string;
  readonly blocked: string | null;
  readonly onSelect: () => void;
}
