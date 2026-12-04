export const PROJECT_FORMAT_VERSION = 3;

export const MANIFEST_FIELDS = ["format", "project", "songs", "engine", "dependencies", "pinned", "plugins", "settings", "agentConfiguration", "files", "metadata"] as const;

export const SONG_MANIFEST_FIELDS = ["id", "name", "createdAt", "updatedAt", "frozen", "metadata"] as const;

export const WORKSPACE_FILE_MANIFEST_FIELDS = ["id", "name", "type", "size", "sha256", "addedAt", "analysis"] as const;

export const PROJECT_METADATA_FIELDS = ["authorship", "credits", "album", "genre", "year", "cover", "excluded"] as const;

export const SONG_METADATA_FIELDS = ["credits", "genre", "year", "isrc", "comment", "lyrics", "cover", "excluded"] as const;
