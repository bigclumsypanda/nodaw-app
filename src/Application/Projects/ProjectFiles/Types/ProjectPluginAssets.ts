import type { ProjectFrozenAssetRequest } from "./ProjectAssetsRequest";

export interface ProjectPluginAssets
{
  readonly states: ReadonlySet<string>;
  readonly frozen: readonly ProjectFrozenAssetRequest[];
}
