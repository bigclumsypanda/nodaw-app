import { expect, it } from "vitest";

import { HomeServiceFactory } from "@/Application/Home/Models/HomeServiceFactory";
import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";

it("creates, saves and reopens a project with stable identity", async () => {
  const bridge = new MockNativeBridge();
  const database = DatabaseServiceFactory.create(bridge);
  await database.init();
  const home = HomeServiceFactory.create(bridge, database);
  await home.createProjectFile("Draft");
  const id = home.projectFiles.get().id;
  bridge.nextProjectPick = { path: "/mock/draft.nodaw" };
  expect(await home.projectFiles.saveProjectAs()).toBe(true);
  await home.openProjectFile("/mock/draft.nodaw");
  expect(home.projectFiles.get().id).toBe(id);
  expect(await database.recents.list(10)).toHaveLength(1);
  home.dispose();
  await database.close();
});
