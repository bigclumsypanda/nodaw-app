import type { LucideIcon } from "lucide-react";

export interface DrawerEmptyStateProps
{
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly testId?: string;
}
