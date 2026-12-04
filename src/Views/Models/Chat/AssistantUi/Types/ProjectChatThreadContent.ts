import type { ThreadMessageLike } from "@assistant-ui/react";

export type ProjectChatThreadContent = Exclude<ThreadMessageLike["content"], string>;

export type ProjectChatThreadContentPart = ProjectChatThreadContent[number];
