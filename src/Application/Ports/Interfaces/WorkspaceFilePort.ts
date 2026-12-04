import type { CoverThumbnail } from "./CoverThumbnail";
import type { PickedWorkspaceFiles } from "./PickedWorkspaceFiles";
import type { StoredWorkspaceFile } from "./StoredWorkspaceFile";

export interface WorkspaceFilePort
{
  pickWorkspaceFiles(): Promise<PickedWorkspaceFiles | null>;
  importDroppedWorkspaceFiles(paths: readonly string[]): Promise<PickedWorkspaceFiles>;
  importNamedWorkspaceFiles(paths: readonly string[]): Promise<PickedWorkspaceFiles>;
  importWorkspaceFile(name: string, bytes: Uint8Array): Promise<StoredWorkspaceFile>;
  readWorkspaceFile(sha256: string): Promise<Uint8Array>;
  exportWorkspaceFile(sha256: string, name: string): Promise<boolean>;
  pickCoverPicture(): Promise<StoredWorkspaceFile | null>;
  coverThumbnail(sha256: string, edge: number): Promise<CoverThumbnail>;
}
