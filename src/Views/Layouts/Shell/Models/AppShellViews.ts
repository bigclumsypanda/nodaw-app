import type { AppView } from "@/Views/Models/App/Types/AppView";

import { APP_GLOBAL_VIEWS } from "../Config/AppGlobalViewsConfig";
import type { AppGlobalView } from "../Types/AppGlobalView";

export class AppShellViews
{
  static isGlobal(view: AppView): view is AppGlobalView
  {
    return APP_GLOBAL_VIEWS.includes(view);
  }

  static onHome(view: AppView): boolean
  {
    return view === "home" || view === "library" || AppShellViews.isGlobal(view);
  }
}
