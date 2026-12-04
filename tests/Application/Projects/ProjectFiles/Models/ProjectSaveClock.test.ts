import { describe, expect, it } from "vitest";

import { ProjectSaveClock } from "@/Application/Projects/ProjectFiles/Models/ProjectSaveClock";

describe("ProjectSaveClock", () => {
  it("dates a save of the open project and forgets it for another project", () => {
    const listeners: (() => void)[] = [];
    const state = { id: "p1", persisted: 0 };

    const clock = new ProjectSaveClock({
      subscribe: (listener) => (listeners.push(listener), () => undefined),
      current: () => ({ id: state.id }) as never,
      get persistedRevision()
      {
        return state.persisted;
      },
    }, () => new Date(2026, 9, 22, 14, 2));

    expect(clock.lastSaved()).toBeNull();

    state.persisted = 3;
    listeners.forEach((listener) => listener());

    expect(clock.lastSaved()?.getMinutes()).toBe(2);

    state.id = "p2";
    state.persisted = 0;

    expect(clock.lastSaved()).toBeNull();
  });
});
