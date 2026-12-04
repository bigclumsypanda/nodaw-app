export const STUDIO_EDIT_TOOLS: ReadonlySet<string> = new Set([
  "set_song",
  "write_tracks",
  "edit_track",
  "remove_tracks",
  "duplicate_tracks",
  "set_sound",
  "set_mix",
  "automate",
  "set_effects",
  "add_controls",
  "make_variants",
  "write_sfx",
  "make_sfx",
  "make_template",
]);

export const STUDIO_SONG_EDIT_ACTIONS: ReadonlySet<string> = new Set(["create", "duplicate", "rename", "delete"]);

export const STUDIO_AUDIO_TOOLS: ReadonlySet<string> = new Set(["listen", "export", "export_to_project", "render_sfx", "export_songs"]);

// Kept under common MCP client timeouts.
export const STUDIO_EDIT_WAIT_MS = 20_000;

export const STUDIO_AUDIO_WAIT_MS = 25_000;

export const STUDIO_SWITCH_WAIT_MS = 20_000;
