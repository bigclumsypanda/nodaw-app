import { type AssistantRuntime, useAui, useLocalRuntime, useRemoteThreadListRuntime } from "@assistant-ui/react";
import { useCallback, useMemo } from "react";

import type { ScopedChatRuntimeOptions } from "@/Views/Models/Chat/AssistantUi/Interfaces/ScopedChatRuntimeOptions";
import { ProjectChatAttachmentAdapter } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatAttachmentAdapter";
import { createScopedChatModelAdapter } from "@/Views/Models/Chat/AssistantUi/Runtime/ScopedChatModelAdapter";
import { useScopedChatThreadListAdapter } from "./useScopedChatThreadListAdapter";

export function useScopedChatRuntime(options: ScopedChatRuntimeOptions): AssistantRuntime
{
  const { store, scope, defaultTitlePrefix, projectName, runner, focus, files } = options;
  const threadListAdapter = useScopedChatThreadListAdapter({ store, scope, defaultTitlePrefix, projectName });
  const attachments = useMemo(() => new ProjectChatAttachmentAdapter(files), [files]);

  const runtimeHook = useCallback(function ScopedThreadRuntime(): AssistantRuntime {
    const aui = useAui();

    const chatModel = useMemo(() =>
      createScopedChatModelAdapter({
        scope,
        runner,
        resolveThreadId: async () => (await aui.threadListItem.initialize()).remoteId,
        ...(focus === undefined ? {} : { focus }),
      }), [aui]);

    return useLocalRuntime(chatModel, { adapters: { attachments } });
  }, [attachments, focus, runner, scope]);

  return useRemoteThreadListRuntime({ adapter: threadListAdapter, runtimeHook });
}
