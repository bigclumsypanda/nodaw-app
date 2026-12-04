import { WORKSPACE_FILE_TYPES } from "@/Domain/Project/Config/WorkspaceFileConfig";

export const CHAT_DOCUMENT_TYPES: Readonly<Record<string, string>> = Object.fromEntries(
  WORKSPACE_FILE_TYPES.filter((type) => type.kind === "document").flatMap((type) => [type.extension, ...type.aliases].map((extension) => [`.${extension}`, type.mediaType])),
);

export const CHAT_DOCUMENT_ACCEPT = Object.keys(CHAT_DOCUMENT_TYPES).join(",");

export const CHAT_AUDIO_MEDIA_TYPES: readonly string[] = WORKSPACE_FILE_TYPES.filter((type) => type.kind === "audio").map((type) => type.mediaType);

export const CHAT_AUDIO_ACCEPT = WORKSPACE_FILE_TYPES.filter((type) => type.kind === "audio").flatMap((type) => [type.extension, ...type.aliases].map((extension) => `.${extension}`)).join(",");
export const CHAT_DOCUMENT_MAX_CHARS = 24_000;
export const CHAT_DOCUMENT_MAX_PAGES = 30;
