import { useCallback, useMemo, useState } from "react";

import { ScopedChatStore } from "@/Application/Chat/Persistence/ScopedChatStore";
import type { ChatRepository } from "@/Application/Persistence/Interfaces/ChatRepository";

import type { ScopedChatSessions } from "./Interfaces/ScopedChatSessions";

export function useScopedChatSessions(chat: ChatRepository): ScopedChatSessions
{
  const [revision, setRevision] = useState(0);
  const [restoredToken, setRestoredToken] = useState(0);
  const store = useMemo(() => new ScopedChatStore(chat, { onSessionsChanged: () => setRevision((current) => current + 1) }), [chat]);
  const markRestored = useCallback((): void => setRestoredToken((current) => current + 1), []);

  return useMemo(() => ({ store, revision, restoredToken, markRestored }), [markRestored, restoredToken, revision, store]);
}
