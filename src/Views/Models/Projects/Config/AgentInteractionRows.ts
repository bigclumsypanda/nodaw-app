import { AudioLines, MessageCircleQuestion } from "lucide-react";

export const AGENT_INTERACTION_ROWS = [
  { key: "questions", icon: MessageCircleQuestion },
  { key: "soundChoices", icon: AudioLines },
] as const;
