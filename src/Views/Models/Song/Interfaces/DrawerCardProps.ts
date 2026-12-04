import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface DrawerCardProps
{
  readonly title: string;
  readonly hint?: string;
  readonly icon?: LucideIcon;
  readonly className?: string;
  readonly testId?: string;
  readonly tipTarget?: string;
  readonly children: ReactNode;
}
