import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { ProjectAssetsRequest, ProjectTakeStemRequest } from "../Types/ProjectAssetsRequest";

export class ProjectTakeAssets
{
  private reader: (project: ProjectFile) => Promise<readonly ProjectTakeStemRequest[]> = () => Promise.resolve([]);

  setResolver(reader: (project: ProjectFile) => Promise<readonly ProjectTakeStemRequest[]>): void
  {
    this.reader = reader;
  }

  async resolve(project: ProjectFile, assets: ProjectAssetsRequest | undefined): Promise<ProjectAssetsRequest | undefined>
  {
    const takes = await this.reader(project);

    return takes.length === 0 ? assets : { sounds: [], samples: [], pinned: [], ...assets, takes };
  }
}
