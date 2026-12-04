import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface WelcomeTourArtCardProps
{
  readonly icon: LucideIcon;
  readonly caption: string;
  readonly delay: number;
  readonly children: ReactNode;
}
