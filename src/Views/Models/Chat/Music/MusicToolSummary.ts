import { AGENT_TOOL_NAMES, MCP_FILE_TOOL_NAMES, MCP_MUSIC_TOOL_NAMES, MCP_PROJECT_TOOL_NAMES, PROJECT_SKILL_TOOL_NAMES } from "@/Application/Agents/Config/AgentToolNames";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";

import { MusicToolPayload } from "./MusicToolPayload";
import { SongToolSummary } from "./SongToolSummary";

export class MusicToolSummary
{
  private static readonly musicTools: ReadonlySet<string> = new Set([...AGENT_TOOL_NAMES, ...PROJECT_SKILL_TOOL_NAMES, ...MCP_MUSIC_TOOL_NAMES, ...MCP_PROJECT_TOOL_NAMES, ...MCP_FILE_TOOL_NAMES]);

  static isMusicTool(toolName: string): boolean
  {
    return MusicToolSummary.musicTools.has(toolName);
  }

  static line(activity: ChatToolActivity): string | null
  {
    const args = MusicToolPayload.parse(activity.input);
    const data = MusicToolPayload.parse(activity.output);

    switch (activity.toolName) {
      case "write_tracks":
        return MusicToolSummary.writeTracks(args);

      case "set_mix":
        return MusicToolSummary.setMix(data, args);

      case "set_sound":
        return MusicToolSummary.setSound(args);

      case "make_sfx":
        return MusicToolSummary.makeSfx(data, args);

      case "render_sfx":
        return MusicToolSummary.renderSfx(data);

      case "make_template":
        return MusicToolSummary.makeTemplate(data);

      case "write_sfx":
        return MusicToolSummary.writeSfx(data);

      case "make_variants":
        return MusicToolSummary.makeVariants(args);

      case "songs":
        return SongToolSummary.line(data, args);

      case "export":
        return MusicToolSummary.exportAsset(data);

      default:
        return null;
    }
  }

  private static exportAsset(data: Record<string, unknown> | null): string | null
  {
    const section = MusicToolPayload.text(data?.["section"]);
    const format = MusicToolPayload.text(data?.["format"]);
    const bytes = MusicToolPayload.integer(data?.["bytes"]);

    if (section === null || format === null || bytes === null) {
      return null;
    }

    return `Exported \`${section}\` (${format}, ${Math.round(bytes / 1024)} KiB)`;
  }

  private static writeTracks(args: Record<string, unknown> | null): string | null
  {
    const tracks = MusicToolPayload.records(args?.["tracks"]);

    if (tracks.length === 0) {
      return null;
    }

    let clips = 0;

    for (const track of tracks) {
      clips += MusicToolPayload.records(track["clips"]).length;
    }

    return `Wrote ${MusicToolPayload.count(tracks.length, "track")} · ${MusicToolPayload.count(clips, "clip")}`;
  }

  private static setMix(data: Record<string, unknown> | null, args: Record<string, unknown> | null): string | null
  {
    const parts: string[] = [];
    const dataMix = MusicToolPayload.records(data?.["mix"]);
    const entries = dataMix.length > 0 ? dataMix : MusicToolPayload.records(args?.["mix"]);

    for (const entry of entries.slice(0, 4)) {
      const track = MusicToolPayload.text(entry["track"]);
      const params = MusicToolPayload.record(entry["params"]);

      if (track === null || params === null) {
        continue;
      }

      for (const [key, value] of Object.entries(params).slice(0, 2)) {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          parts.push(`${track} ${key} ${String(value)}`);

          continue;
        }

        parts.push(key === "level" ? `${track} ${MusicToolPayload.number(value)} dB` : `${track} ${key} ${MusicToolPayload.signed(value)}`);
      }
    }

    const master = MusicToolPayload.record(data?.["master"]) ?? MusicToolPayload.record(args?.["master"]);

    if (master !== null) {
      for (const [key, value] of Object.entries(master).slice(0, 2)) {
        parts.push(`master ${key} ${typeof value === "number" && Number.isFinite(value) ? MusicToolPayload.number(value) : String(value)}`);
      }
    }

    if (parts.length === 0) {
      return null;
    }

    return `Mix: ${MusicToolPayload.join(parts, 4)}`;
  }

  private static setSound(args: Record<string, unknown> | null): string | null
  {
    const assignments: string[] = [];

    for (const entry of MusicToolPayload.records(args?.["sounds"]).slice(0, 3)) {
      const track = MusicToolPayload.text(entry["track"]);
      const preset = MusicToolPayload.text(entry["preset"]);
      const patch = MusicToolPayload.record(entry["patch"]);
      const patchName = patch === null ? null : MusicToolPayload.text(patch["name"]);
      const sound = preset ?? (patchName === null ? null : `patch/${patchName}`);

      if (track !== null && sound !== null) {
        assignments.push(`Assigned \`${sound}\` to \`${track}\``);
      }
    }

    return assignments.length === 0 ? null : MusicToolPayload.join(assignments, 3, "; ");
  }

  private static makeSfx(data: Record<string, unknown> | null, args: Record<string, unknown> | null): string | null
  {
    const resultSets = MusicToolPayload.records(data?.["sets"]);

    if (resultSets.length > 0) {
      let variants = 0;

      for (const set of resultSets) {
        variants += MusicToolPayload.integer(set["count"]) ?? 0;
      }

      return `Made ${MusicToolPayload.count(variants, "variant")} across ${MusicToolPayload.count(resultSets.length, "set")}`;
    }

    const argumentSets = MusicToolPayload.records(args?.["sets"]);

    if (argumentSets.length === 0) {
      return null;
    }

    let variants = 0;

    for (const set of argumentSets) {
      variants += MusicToolPayload.integer(set["count"]) ?? 1;
    }

    return `Made ${MusicToolPayload.count(variants, "variant")} across ${MusicToolPayload.count(argumentSets.length, "set")}`;
  }

  private static renderSfx(data: Record<string, unknown> | null): string | null
  {
    const count = MusicToolPayload.integer(data?.["count"]);

    if (data?.["cancelled"] === true) {
      return `SFX export canceled (${count ?? 0} ready)`;
    }

    const directory = MusicToolPayload.text(data?.["directory"]);
    const sound = MusicToolPayload.text(data?.["sound"]);

    if (count === null || directory === null) {
      return null;
    }

    const subject = sound === null ? MusicToolPayload.count(count, "variant") : `${MusicToolPayload.count(count, "variant")} of \`sfx/${sound}\``;

    return `Rendered ${subject} into \`${directory}\``;
  }

  private static makeTemplate(data: Record<string, unknown> | null): string | null
  {
    const card = MusicToolPayload.text(data?.["card"]);

    if (card === null) {
      return null;
    }

    const form = MusicToolPayload.strings(data?.["form"]);

    return `Applied the \`${card}\` template${form.length === 0 ? "" : ` (${form.join(" ")})`}`;
  }

  private static writeSfx(data: Record<string, unknown> | null): string | null
  {
    const sound = MusicToolPayload.text(data?.["sound"]);

    if (sound === null) {
      return null;
    }

    const usedBy = MusicToolPayload.strings(data?.["usedBy"]);

    return `Wrote \`${sound}\`${usedBy.length === 0 ? "" : ` (used by ${usedBy.join(", ")})`}`;
  }

  private static makeVariants(args: Record<string, unknown> | null): string | null
  {
    const variants = MusicToolPayload.records(args?.["variants"]).length;
    const layers = MusicToolPayload.records(args?.["layers"]).length;

    if (variants === 0 && layers === 0) {
      return null;
    }

    const parts: string[] = [];

    if (variants > 0) {
      parts.push(MusicToolPayload.count(variants, "variant"));
    }

    if (layers > 0) {
      parts.push(MusicToolPayload.count(layers, "layer"));
    }

    return `Added ${parts.join(" · ")}`;
  }
}
