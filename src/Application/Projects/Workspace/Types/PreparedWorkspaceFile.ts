import type { WorkspaceFileReading } from "./WorkspaceFileReading";

export type PreparedWorkspaceFile = Extract<WorkspaceFileReading, { readonly kind: "image" }> | { readonly kind: "document"; readonly parts: readonly string[] };
