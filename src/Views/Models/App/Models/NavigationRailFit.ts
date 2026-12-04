import { NAVIGATION_RAIL } from "../Config/NavigationRailConfig";
import type { NavigationRailLayout } from "../Types/NavigationRailLayout";

export class NavigationRailFit
{
  static of(height: number, primary: number, secondary: number): NavigationRailLayout
  {
    const count = primary + secondary;

    if (height <= 0 || NavigationRailFit.needed(count, false) <= height) {
      return { dense: false, overflow: 0 };
    }

    if (NavigationRailFit.needed(count, true) <= height) {
      return { dense: true, overflow: 0 };
    }

    const movable = Math.max(0, secondary - 1);

    for (let moved = 1; moved <= movable; moved++) {
      if (NavigationRailFit.needed(count - moved + 1, true) <= height) {
        return { dense: true, overflow: moved };
      }
    }

    return { dense: true, overflow: movable };
  }

  private static needed(items: number, dense: boolean): number
  {
    const item = dense ? NAVIGATION_RAIL.denseItem : NAVIGATION_RAIL.item;
    const gap = dense ? NAVIGATION_RAIL.denseGap : NAVIGATION_RAIL.gap;

    return NAVIGATION_RAIL.padding + NAVIGATION_RAIL.divider + items * item + items * gap;
  }
}
