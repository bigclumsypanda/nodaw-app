export const LIBRARY_TOOL_ACTIONS = ["list", "import", "reimport", "verify", "remove"] as const;

export const GEAR_TOOL_ACTIONS = ["list_folders", "add_folder", "rescan"] as const;

export const PLUGINS_TOOL_ACTIONS = ["list", "add_folder", "rescan", "install", "add_sfz"] as const;

export const PROJECT_INSTRUCTIONS_TOOL_ACTIONS = ["read", "write", "append"] as const;

export const CONTENT_TOOL_ACTIONS = ["list", "install", "update"] as const;

export const EXPORT_SONG_FORMATS = ["mp3", "wav", "flac"] as const;
export const EXPORT_SONG_LOUDNESS = ["match", "own"] as const;
export const EXPORT_SONGS_WAIT_MS = 40_000;

export const CONTENT_LIST_LIMIT = 60;

export const STUDIO_TOOL_ACTIONS = ["guide", "refresh"] as const;
