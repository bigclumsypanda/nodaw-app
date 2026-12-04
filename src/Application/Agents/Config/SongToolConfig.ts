export const READ_SONG_FIELD = {
  type: "string",
  description: "Another song to read (id or name, e.g. `s2`); omit for the active song. Only the active song can be edited.",
};

export const SONG_TOOL_ACTIONS = ["list", "create", "duplicate", "switch", "rename", "delete", "metadata", "album"] as const;

export const SONG_ACTIVATING_ACTIONS: ReadonlySet<string> = new Set(["create", "duplicate", "switch"]);

export const SONG_FIELDS = ["genre", "year", "isrc", "comment", "lyrics", "cover", "exclude"] as const;

export const ALBUM_FIELDS = ["album", "genre", "year", "cover", "authorship", "exclude"] as const;
