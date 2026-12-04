import { describe, expect, it } from "vitest";

import { ChatToolCatalog } from "@/Application/Chat/Messages/ChatToolCatalog";

describe("ChatToolCatalog", () => {
  it("classifies reads and music mutations", () => {
    for (const name of ["get_song", "read_track", "find_sounds", "style_card", "listen", "get_project_context", "read_project_file", "unknown_future_tool"]) {
      expect(ChatToolCatalog.kindFor(name)).toBe("read");
    }

    for (const name of ["set_song", "write_tracks", "edit_track", "remove_tracks", "set_sound", "set_mix", "add_controls", "make_variants", "write_sfx", "render_sfx", "make_sfx", "make_template"]) {
      expect(ChatToolCatalog.kindFor(name)).toBe("mutation");
    }
  });
});
