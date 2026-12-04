import { Disc3, FileText, Frame, Image, Layers3, LayoutGrid, type LucideIcon, Music2, Paperclip, Repeat2, Zap } from "lucide-react";

import { ATTACHMENT_MENTION_TYPE, FILE_MENTION_TYPE, SOUND_MENTION_TYPE } from "@/Application/Chat/Mentions/Config/AttachmentMentionConfig";

export const MENTION_TYPE_ICONS: Readonly<Record<string, LucideIcon>> = {
  layer: Layers3,
  reference: Image,
  [ATTACHMENT_MENTION_TYPE]: Paperclip,
  [FILE_MENTION_TYPE]: FileText,
  [SOUND_MENTION_TYPE]: Zap,
  track: Music2,
  section: LayoutGrid,
  occurrence: Repeat2,
  song: Disc3,
};

export const MENTION_FALLBACK_ICON: LucideIcon = Frame;
