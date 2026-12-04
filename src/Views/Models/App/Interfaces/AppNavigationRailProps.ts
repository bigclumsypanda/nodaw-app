import type { AppView } from "../Types/AppView";
import type { AppNavigationItem } from "./AppNavigationItem";

export interface AppNavigationRailProps
{
  readonly view: AppView;
  readonly primary: readonly AppNavigationItem[];
  readonly onNavigate: (view: AppView) => void;
}
