import { describe, expect, it } from "vitest";

import { NavigationRailFit } from "@/Views/Models/App/Models/NavigationRailFit";

describe("NavigationRailFit", () => {
  it("keeps full-size items while they fit, then smaller ones, then moves platform pages into More", () => {
    expect(NavigationRailFit.of(1_000, 5, 6)).toEqual({ dense: false, overflow: 0 });
    expect(NavigationRailFit.of(776, 5, 6)).toEqual({ dense: true, overflow: 0 });
    expect(NavigationRailFit.of(516, 5, 6)).toEqual({ dense: true, overflow: 4 });
    expect(NavigationRailFit.of(100, 5, 6)).toEqual({ dense: true, overflow: 5 });
  });

  it("shows full-size items before the rail is laid out", () => {
    expect(NavigationRailFit.of(0, 5, 6)).toEqual({ dense: false, overflow: 0 });
  });
});
