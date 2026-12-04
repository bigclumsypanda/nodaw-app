import type { LucideIcon } from "lucide-react";

import type { AppView } from "../Types/AppView";

export interface AppNavigationItem
{
  readonly view: AppView;
  readonly icon: LucideIcon;
}
