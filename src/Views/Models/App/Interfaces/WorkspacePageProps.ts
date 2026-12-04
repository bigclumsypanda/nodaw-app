import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface WorkspacePageProps
{
  readonly testId: string;
  readonly title: string;
  readonly description: string;
  readonly icon: LucideIcon;
  readonly children: ReactNode;
  readonly layout?: "card" | "sections";
  readonly actions?: ReactNode;
  readonly footer?: ReactNode;
}
