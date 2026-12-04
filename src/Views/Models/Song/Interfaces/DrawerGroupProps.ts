import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface DrawerGroupProps
{
  readonly title: string;
  readonly hint?: string;
  readonly icon?: LucideIcon;
  readonly className?: string;
  readonly testId?: string;
  readonly children: ReactNode;
}
