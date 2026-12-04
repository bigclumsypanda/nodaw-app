import { Ear, FolderOpen, type LucideIcon, PencilRuler, Plug, Search } from "lucide-react";

import type { McpServerToolGroupId } from "../../Types/McpServerToolGroupId";

export const MCP_SERVER_TOOL_GROUP_ICONS = { mcp: Plug, read: Search, listen: Ear, edit: PencilRuler, files: FolderOpen } satisfies Record<McpServerToolGroupId, LucideIcon>;
