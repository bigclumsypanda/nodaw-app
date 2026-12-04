import type { LucideIcon } from "lucide-react";

import type { AppView } from "../../App/Types/AppView";

export interface HomeStudioTile
{
  readonly id: string;
  readonly icon: LucideIcon;
  readonly value: string | null;
  readonly label: string;
  readonly attention: boolean;
  readonly view: AppView;
}
