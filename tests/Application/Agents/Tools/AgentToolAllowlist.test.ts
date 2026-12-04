import { describe, expect, it } from "vitest";

import { AGENT_TOOL_NAMES, CHAT_ONLY_TOOL_NAMES, MCP_SERVER_ONLY_TOOL_NAMES } from "@/Application/Agents/Config/AgentToolNames";
import { AgentToolAllowlist } from "@/Application/Agents/Tools/AgentToolAllowlist";

describe("agent tool boundary", () => {
  it("allows the shared music catalog plus attachment and context reads, and rejects host capabilities", () => {
    expect(AGENT_TOOL_NAMES).toEqual([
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
    ]);

    expect(() => AgentToolAllowlist.assertNoForbidden([...AGENT_TOOL_NAMES, ...MCP_SERVER_ONLY_TOOL_NAMES, ...CHAT_ONLY_TOOL_NAMES])).not.toThrow();

    for (const name of ["shell", "read_file", "fetch", "create_layer", "place_chat_attachment", "export_frame"]) {
      expect(() => AgentToolAllowlist.assertNoForbidden([name])).toThrow();
    }
  });
});
