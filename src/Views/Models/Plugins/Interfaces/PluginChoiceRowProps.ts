import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface PluginChoiceRowProps
{
  readonly icon: LucideIcon;
  readonly label: string;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}
