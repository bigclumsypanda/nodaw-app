import type { NoDawToolResultCategory } from "@/Application/Agents/Types/NoDawToolResultCategory";
import type { ChatToolStatus } from "@/Application/Chat/Types/ChatToolStatus";

export const PROJECT_CHAT_TOOL_STATUS_BY_CATEGORY = {
  read: "succeeded",
  mutation: "succeeded",
  "validation-error": "failed",
  conflict: "conflict",
  cancelled: "cancelled",
  error: "failed",
} satisfies Record<NoDawToolResultCategory, ChatToolStatus>;
