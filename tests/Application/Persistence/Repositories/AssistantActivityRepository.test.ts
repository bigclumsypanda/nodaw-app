import { describe, expect, it } from "vitest";

import { ASSISTANT_ACTIVITY_KEPT } from "@/Application/AssistantFiles/Config/AssistantFilesConfig";
import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";

describe("AssistantActivityRepository", () => {
  it("keeps each project's newest actions apart", async () => {
    const persistence = DatabaseServiceFactory.create(new MockNativeBridge());

    await persistence.init();

    for (let index = 0; index < ASSISTANT_ACTIVITY_KEPT + 5; index += 1) {
      await persistence.assistantActivity.append("p1", { at: `2026-10-15T00:00:${String(index % 60).padStart(2, "0")}Z`, tool: "libraries", summary: `action ${index}` });
    }

    await persistence.assistantActivity.append("p2", { at: "2026-10-15T01:00:00Z", tool: "export_songs", summary: "Exported 2 songs" });

    const first = await persistence.assistantActivity.list("p1", 1000);

    expect(first).toHaveLength(ASSISTANT_ACTIVITY_KEPT);
    expect(first[0]?.summary).toBe(`action ${ASSISTANT_ACTIVITY_KEPT + 4}`);
    expect(await persistence.assistantActivity.list("p2", 10)).toEqual([{ at: "2026-10-15T01:00:00Z", tool: "export_songs", summary: "Exported 2 songs" }]);

    await persistence.close();
  });
});
