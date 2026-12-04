import type { TurnContextFocus } from "@/Application/Agents/Interfaces/TurnContextFocus";
import type { ChatFocusChip } from "@/Application/Chat/Interfaces/ChatFocusChip";
import type { MentionItem } from "@/Application/Chat/Mentions/Interfaces/MentionItem";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { FormEntry, Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { SongPartRef, SongSelection } from "../Types/SongSelection";
import { SongLoopValue } from "./SongLoopValue";

export class SongChatContext
{
  static chips(selection: SongSelection): readonly ChatFocusChip[]
  {
    const chips: ChatFocusChip[] = [];

    if (selection.track !== null) {
      chips.push({ id: `track:${selection.track}`, kind: "track", label: selection.track });
    }

    for (const part of selection.parts) {
      chips.push({ id: `part:${SongLoopValue.of(part)}`, kind: "part", label: SongChatContext.partLabel(part) });
    }

    return chips;
  }

  static mentions(scoreText: string, songs: readonly { readonly id: string; readonly name: string }[]): readonly MentionItem[]
  {
    const score = ScoreParser.parse({ text: scoreText });
    const items: MentionItem[] = [];
    const seen = new Set<string>();

    const push = (item: MentionItem): void => {
      const key = `${item.type}:${item.id}`;

      if (!seen.has(key)) {
        seen.add(key);
        items.push(item);
      }
    };

    for (const track of score.tracks) {
      push({ type: "track", id: track.name, label: track.name, description: track.sound });
    }

    for (const section of SongChatContext.sectionNames(score)) {
      push({ type: "section", id: section, label: section });
    }

    for (const entry of score.form) {
      const address = SongChatContext.address(entry);

      push({ type: "occurrence", id: address, label: address, description: `${entry.bars} bars` });
    }

    for (const song of songs) {
      push({ type: "song", id: song.id, label: song.name, description: song.id });
    }

    return items;
  }

  static focus(selection: SongSelection): TurnContextFocus | null
  {
    if (selection.track === null && selection.part === null) {
      return null;
    }

    return {
      track: selection.track,
      section: selection.part?.section ?? null,
      occurrence: selection.part?.occurrence ?? null,
      variant: selection.part?.variant ?? null,
      sections: selection.parts.map((part) => SongLoopValue.of(part)),
    };
  }

  private static sectionNames(score: Score): readonly string[]
  {
    const names: string[] = [];

    for (const section of score.sections) {
      names.push(section.name);
    }

    for (const entry of score.form) {
      if (!names.includes(entry.section)) {
        names.push(entry.section);
      }
    }

    return names;
  }

  private static partLabel(part: SongPartRef): string
  {
    return part.variant === null ? `${part.section}#${part.occurrence}` : part.variant;
  }

  private static address(entry: Pick<FormEntry, "section" | "occurrence" | "variant"> | SongPartRef): string
  {
    return `${entry.section}#${entry.occurrence}${entry.variant === null ? "" : `/${entry.variant}`}`;
  }
}
