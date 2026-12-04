export interface ProjectTextAssetRequest
{
  readonly name: string;
  readonly text: string;
}

export interface ProjectBinaryAssetRequest
{
  readonly name: string;
  readonly base64: string;
}

export interface ProjectFrozenAssetRequest
{
  readonly hash: string;
}

export interface ProjectTakeStemRequest
{
  readonly sha256: string;
  readonly stem: string;
  readonly file: string;
  readonly sourceSha256: string;
}

export interface ProjectAssetsRequest
{
  readonly sounds: readonly ProjectTextAssetRequest[];
  readonly samples: readonly ProjectBinaryAssetRequest[];
  readonly pinned: readonly ProjectBinaryAssetRequest[];
  readonly plugins?: readonly ProjectTextAssetRequest[];
  readonly pluginStates?: readonly ProjectBinaryAssetRequest[];
  readonly frozen?: readonly ProjectFrozenAssetRequest[];
  readonly takes?: readonly ProjectTakeStemRequest[];
}
