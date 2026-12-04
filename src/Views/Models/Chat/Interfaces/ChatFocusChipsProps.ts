import type { ChatFocusChip } from "@/Application/Chat/Interfaces/ChatFocusChip";

export interface ChatFocusChipsProps
{
  readonly chips: readonly ChatFocusChip[];
  readonly onRemove?: (chip: ChatFocusChip) => void;
}
