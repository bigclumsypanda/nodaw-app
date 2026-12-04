import { TURN_CONTEXT_CLOSE, TURN_CONTEXT_OPEN } from "@/Application/Agents/Config/AgentInstructions";
import type { TurnContextFocus } from "@/Application/Agents/Interfaces/TurnContextFocus";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import { TURN_CONTEXT_LISTED_FILES, TURN_CONTEXT_LISTED_SONGS } from "../Config/TurnContextConfig";
import type { TurnContextInput } from "./Interfaces/TurnContextInput";

export class TurnContextBuilder
{
  static project(input: TurnContextInput): string
  {
    const { project, activeSongId, revision = null, focus = null, readiness = null, studio = null, takes = new Map<string, string>() } = input;

    if (project === null) {
      return "No project is open.";
    }

    const parts = [
      `Project: ${project.name}`,
      `Project id: ${project.id}`,
      ...TurnContextBuilder.songs(project, activeSongId),
      TurnContextBuilder.reading(revision),
      ...TurnContextBuilder.files(project, takes),
    ];

    if (focus !== null) {
      const where = TurnContextBuilder.focus(focus);

      if (where.length > 0) {
        parts.push(`Selected on the board: ${where.join(", ")}. It says what "this" or "here" means; it never narrows a request about other parts or the whole song.`);
      }
    }

    if (readiness !== null) {
      parts.push(readiness);
    }

    if (studio !== null) {
      parts.push(studio);
    }

    return parts.join("\n");
  }

  private static reading(revision: string | null): string
  {
    if (revision === null) {
      return "Call get_song for the score outline before editing.";
    }

    return `Active song revision: ${revision}. Read it with get_song before editing unless this conversation already read revision ${revision}; that read is still the song.`;
  }

  static attach(context: string, prompt: string): string
  {
    return `${TURN_CONTEXT_OPEN}\n${context}\n${TURN_CONTEXT_CLOSE}\n\n${prompt}`;
  }

  private static songs(project: ProjectFile, activeSongId: string | null): string[]
  {
    const active = project.songs.find((song) => song.id === activeSongId);
    const label = (song: { readonly id: string; readonly name: string }): string => `${song.id} "${song.name}"`;

    if (project.songs.length === 1 && active !== undefined) {
      return [`Active song: ${label(active)} (the project's only song${active.score.trim() === "" ? ", empty" : ""}; songs creates more).`];
    }

    const listed = project.songs.slice(0, TURN_CONTEXT_LISTED_SONGS).map((song) => {
      const marks = [song.id === activeSongId ? "active" : null, song.score.trim() === "" ? "empty" : null].filter((mark) => mark !== null);

      return `${label(song)}${marks.length === 0 ? "" : ` (${marks.join(", ")})`}`;
    });

    const more = project.songs.length - listed.length;

    return [
      `Songs (${project.songs.length}): ${listed.join(", ")}${more > 0 ? `, and ${more} more (songs action=list)` : ""}.`,
      `Active song: ${active === undefined ? "none" : label(active)}. The music tools read and edit only the active song; songs switches, creates, renames and deletes songs.`,
    ];
  }

  private static files(project: ProjectFile, takes: ReadonlyMap<string, string>): string[]
  {
    if (project.files.length === 0) {
      return [];
    }

    const listed = project.files.slice(0, TURN_CONTEXT_LISTED_FILES).map((file) => `${file.name} (${TurnContextBuilder.kind(file, takes)})`);
    const more = project.files.length - listed.length;

    return [`Files (${project.files.length}, read with read_project_file): ${listed.join(", ")}${more > 0 ? `, and ${more} more` : ""}.`];
  }

  private static kind(file: WorkspaceFile, takes: ReadonlyMap<string, string>): string
  {
    if (WorkspaceFiles.isAudio(file)) {
      const summary = takes.get(file.id);

      return summary === undefined ? "audio take" : `audio take: ${summary}`;
    }

    return WorkspaceFiles.isImage(file) ? "picture" : "document";
  }

  private static focus(focus: TurnContextFocus): string[]
  {
    const where: string[] = [];

    if (focus.track !== null && focus.track !== undefined) {
      where.push(`track ${focus.track}`);
    }

    if (focus.sections !== undefined && focus.sections.length > 1) {
      where.push(`sections ${focus.sections.join(", ")}`);
    } else if (focus.section !== null && focus.section !== undefined) {
      let section = `section ${focus.section}`;

      if (focus.occurrence !== null && focus.occurrence !== undefined) {
        section += `#${focus.occurrence}`;
      }

      if (focus.variant !== null && focus.variant !== undefined) {
        section += `/${focus.variant}`;
      }

      where.push(section);
    }

    return where;
  }
}
