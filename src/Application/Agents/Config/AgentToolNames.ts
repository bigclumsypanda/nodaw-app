export const AGENT_TOOL_NAMES: readonly string[] = [
  "get_song",
  "songs",
  "read_track",
  "read_project_file",
  "find_sounds",
  "browse_sounds",
  "style_card",
  "listen",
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
  "libraries",
  "gear",
  "plugins",
  "export_songs",
  "render_sfx",
  "content",
  "studio",
  "project_instructions",
];
export const PROJECT_SKILL_TOOL_NAMES = ["load_skill", "read_skill_resource"] as const;
export const MCP_MUSIC_TOOL_NAMES = ["export", "export_to_project"] as const;
export const MCP_PROJECT_TOOL_NAMES = ["new_project", "open_project", "save_project"] as const;
export const MCP_FILE_TOOL_NAMES = ["add_project_file"] as const;
export const MCP_SERVER_ONLY_TOOL_NAMES = ["get_project_context", ...MCP_MUSIC_TOOL_NAMES, ...MCP_PROJECT_TOOL_NAMES, ...MCP_FILE_TOOL_NAMES] as const;
export const CHAT_ONLY_TOOL_NAMES = ["ask_question", "offer_sounds"] as const;
