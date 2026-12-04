import { describe, expect, it } from "vitest";

import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { PiCredentialStoreFactory } from "@/Infrastructure/Ai/Pi/Models/PiCredentialStoreFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";

const FIXTURE_SECRET = "sk-nodaw-leak-fixture-4f7a9c2e";
const PROFILE_ID = "profile-leak-test";

describe("credential leak regression", () => {
  it("the fixture secret stays out of SQLite, .nodaw documents and settings", async () => {
    const bridge = new MockNativeBridge();
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const credentials = PiCredentialStoreFactory.create({ port: bridge, listProviderIds: () => Promise.resolve([PROFILE_ID]) });

    await persistence.providers.upsertProfile({
      id: PROFILE_ID,
      name: "Leak test provider",
      providerType: "openai-compatible",
      baseUrl: "https://api.openai.com/v1",
      updatedAt: new Date(0).toISOString(),
    });

    await credentials.modify(PROFILE_ID, () => Promise.resolve({ type: "api_key", key: FIXTURE_SECRET }));
    await expect(credentials.read(PROFILE_ID)).resolves.toEqual({ type: "api_key", key: FIXTURE_SECRET });

    await persistence.preferences.set("appearance.theme", JSON.stringify({ theme: "dark" }), new Date(0).toISOString());

    await bridge.saveProjectFile({ path: "/mock/song.nodaw", revision: 1, project: ProjectFileFactory.create(), expectedFingerprint: null });

    let databaseDump = "";
    const tables = await bridge.select("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");

    for (const table of tables) {
      const name = String(table["name"]);
      const rows = await bridge.select(`SELECT * FROM "${name}"`);
      databaseDump += JSON.stringify(rows);
    }

    expect(databaseDump).not.toContain("api_key");
    expect(databaseDump).not.toContain("authorization");

    const document = await bridge.openProjectFile("/mock/song.nodaw");
    const documentDump = JSON.stringify(document.project);

    for (
      const [label, surface] of [
        ["SQLite index", databaseDump],
        [".nodaw document", documentDump],
        ["preferences repository", JSON.stringify(await persistence.preferences.list())],
      ] as const
    ) {
      expect(surface.toLowerCase(), `${label} must not contain the credential fixture`).not.toContain(FIXTURE_SECRET.toLowerCase());
    }
  });
});
