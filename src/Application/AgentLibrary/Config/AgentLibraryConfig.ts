import type { AgentLibraryEntries } from "@/Domain/Project/Interfaces/AgentLibraryEntries";

export const AGENT_LIBRARY_DOCUMENT_VERSION = 1;

export const AGENT_LIBRARY_SCOPE_ID = "library";

export const EMPTY_AGENT_LIBRARY: AgentLibraryEntries = { skills: [], mcpServers: [] };
