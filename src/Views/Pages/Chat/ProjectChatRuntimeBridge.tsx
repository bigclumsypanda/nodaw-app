import { useAui, useAuiState } from "@assistant-ui/react";
import { useEffect, useRef } from "react";

import type { MentionItem } from "@/Application/Chat/Mentions/Interfaces/MentionItem";
import { MentionDirectiveCodec } from "@/Application/Chat/Mentions/Models/MentionDirectiveCodec";

export function ProjectChatRuntimeBridge({
  onRegisterStop,
  onRegisterAttachmentDrop,
  onRegisterQuickAsk,
  onRegisterMention,
  restoredChatToken,
  onActiveChatChange,
}: {
  readonly onRegisterStop?: (stop: (() => Promise<void>) | null) => void;
  readonly onRegisterAttachmentDrop?: (add: ((files: readonly File[]) => Promise<void>) | null) => void;
  readonly onRegisterQuickAsk?: (send: ((message: string) => void) | null) => void;
  readonly onRegisterMention?: (insert: ((item: MentionItem) => void) | null) => void;
  readonly restoredChatToken?: number;
  readonly onActiveChatChange?: (chatId: string | null) => void;
})
{
  const aui = useAui();
  const restoredRef = useRef(restoredChatToken);
  const activeChatId = useAuiState((state) => state.threadListItem.remoteId) ?? null;
  const chatsListed = useAuiState((state) => !state.threads.isLoading);
  const latestChatId = useAuiState((state) => state.threads.threadIds[0]) ?? null;
  const resumed = useRef(false);

  useEffect(() => {
    onActiveChatChange?.(activeChatId);
  }, [activeChatId, onActiveChatChange]);

  useEffect(() => {
    if (resumed.current || !chatsListed) {
      return;
    }

    resumed.current = true;

    if (latestChatId !== null && activeChatId === null) {
      void aui.threads.switchToThread(latestChatId);
    }
  }, [activeChatId, aui, chatsListed, latestChatId]);

  useEffect(() => {
    if (onRegisterQuickAsk === undefined) {
      return;
    }

    onRegisterQuickAsk((message) => {
      aui.thread.append({ role: "user", content: [{ type: "text", text: message }] });
    });

    return () => onRegisterQuickAsk(null);
  }, [aui, onRegisterQuickAsk]);

  useEffect(() => {
    if (onRegisterMention === undefined) {
      return;
    }

    onRegisterMention((item) => {
      const text = aui.composer.getState().text;
      const separator = text.length === 0 || /\s$/u.test(text) ? "" : " ";

      aui.composer.setText(`${text}${separator}${MentionDirectiveCodec.serialize(item)} `);
    });

    return () => onRegisterMention(null);
  }, [aui, onRegisterMention]);

  useEffect(() => {
    if (restoredChatToken !== undefined && restoredChatToken !== restoredRef.current) {
      restoredRef.current = restoredChatToken;
      void aui.threads.reload();
    }
  }, [aui, restoredChatToken]);

  useEffect(() => {
    if (onRegisterStop === undefined) {
      return;
    }

    onRegisterStop(() => {
      aui.thread.cancelRun();

      return Promise.resolve();
    });

    return () => onRegisterStop(null);
  }, [aui, onRegisterStop]);

  useEffect(() => {
    if (onRegisterAttachmentDrop === undefined) {
      return;
    }

    onRegisterAttachmentDrop(async (files) => {
      for (const file of files) {
        await aui.composer.addAttachment(file);
      }
    });

    return () => onRegisterAttachmentDrop(null);
  }, [aui, onRegisterAttachmentDrop]);

  return null;
}
