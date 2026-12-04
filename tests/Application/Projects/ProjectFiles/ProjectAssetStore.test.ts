import { describe, expect, it } from "vitest";

import { MAX_PROJECT_SOUNDS } from "@/Application/Projects/Config/ProjectAssetConfig";
import { ProjectAssetStore } from "@/Application/Projects/ProjectFiles/Models/ProjectAssetStore";

describe("ProjectAssetStore sounds", () => {
  it("caps stored sounds with an actionable message", () => {
    const store = new ProjectAssetStore();

    for (let index = 0; index < MAX_PROJECT_SOUNDS; index += 1) {
      store.setSound(`sound-${index}`, "osc sine level=0.8");
    }

    expect(() => store.setSound("one-too-many", "osc sine level=0.8")).toThrow(`the limit is ${MAX_PROJECT_SOUNDS}`);
    expect(() => store.setSound("sound-0", "osc saw level=0.7")).not.toThrow();
  });

  it("removes a sound and notifies listeners once", () => {
    const store = new ProjectAssetStore();
    let changes = 0;

    store.onChange(() => {
      changes += 1;
    });

    store.setSound("coin2", "osc sine level=0.8");
    store.removeSound("coin2");

    expect(store.soundTexts().has("coin2")).toBe(false);
    expect(changes).toBe(2);

    store.removeSound("absent");
    expect(changes).toBe(2);
  });
});
