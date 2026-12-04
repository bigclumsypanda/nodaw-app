import type { WorkspaceFileType } from "../Interfaces/WorkspaceFileType";
import type { WorkspaceFileKind } from "../Types/WorkspaceFileKind";

// Native validation mirrors this pattern.
export const WORKSPACE_FILE_ID_PATTERN = /^f[1-9][0-9]{0,5}$/u;
export const WORKSPACE_FILE_ID_PREFIX = "f";

// The native format mirrors these bounds.
export const WORKSPACE_FILE_LIMITS = {
  maxFiles: 128,
  maxFileBytes: { image: 32 * 1024 * 1024, document: 32 * 1024 * 1024, audio: 64 * 1024 * 1024 },
  maxTotalBytes: 512 * 1024 * 1024,
  maxNameLength: 128,
} as const satisfies { readonly maxFiles: number; readonly maxFileBytes: Record<WorkspaceFileKind, number>; readonly maxTotalBytes: number; readonly maxNameLength: number };

export const WORKSPACE_FILE_TYPES: readonly WorkspaceFileType[] = [
  { extension: "png", aliases: [], mediaType: "image/png", kind: "image" },
  { extension: "jpg", aliases: ["jpeg"], mediaType: "image/jpeg", kind: "image" },
  { extension: "gif", aliases: [], mediaType: "image/gif", kind: "image" },
  { extension: "webp", aliases: [], mediaType: "image/webp", kind: "image" },
  { extension: "pdf", aliases: [], mediaType: "application/pdf", kind: "document" },
  { extension: "txt", aliases: ["text", "log"], mediaType: "text/plain", kind: "document" },
  { extension: "md", aliases: ["markdown"], mediaType: "text/markdown", kind: "document" },
  { extension: "csv", aliases: [], mediaType: "text/csv", kind: "document" },
  { extension: "tsv", aliases: [], mediaType: "text/tab-separated-values", kind: "document" },
  { extension: "json", aliases: [], mediaType: "application/json", kind: "document" },
  { extension: "yaml", aliases: ["yml"], mediaType: "application/yaml", kind: "document" },
  { extension: "xml", aliases: [], mediaType: "application/xml", kind: "document" },
  { extension: "mp3", aliases: [], mediaType: "audio/mpeg", kind: "audio" },
  { extension: "wav", aliases: ["wave"], mediaType: "audio/wav", kind: "audio" },
  { extension: "flac", aliases: [], mediaType: "audio/flac", kind: "audio" },
  // Ogg Vorbis only: Opus has no permissive decoder on the native side.
  { extension: "ogg", aliases: ["oga"], mediaType: "audio/ogg", kind: "audio" },
];
