import type { McpServerToolGroup } from "../../Interfaces/McpServerToolGroup";

export const MCP_SERVER_TOOL_GROUPS: readonly McpServerToolGroup[] = [
  { id: "mcp", tools: ["get_project_context", "load_skill", "read_skill_resource"] },
  { id: "read", tools: ["get_song", "read_track", "read_project_file", "find_sounds", "browse_sounds", "style_card"] },
  { id: "listen", tools: ["listen", "export", "export_to_project"] },
  {
    id: "edit",
    tools: [
      "songs",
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
      "render_sfx",
      "make_sfx",
      "make_template",
      "project_instructions",
      "add_project_file",
    ],
  },
  { id: "files", tools: ["studio", "libraries", "gear", "plugins", "export_songs", "content", "new_project", "open_project", "save_project"] },
];
