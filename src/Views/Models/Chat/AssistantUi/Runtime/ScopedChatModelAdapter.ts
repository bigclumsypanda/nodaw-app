import type { ChatModelAdapter, ChatModelRunResult } from "@assistant-ui/react";

import type { NoDawAgentRunResult } from "@/Application/Agents/Interfaces/NoDawAgentRunResult";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import type { ChatMessage } from "@/Application/Chat/Types/ChatMessage";
import { ProviderErrorNormalizer } from "@/Application/Security/ProviderError/ProviderErrorNormalizer";
import type { ProjectChatRunIdentity } from "../Interfaces/ProjectChatRunIdentity";
import type { ScopedChatModelAdapterOptions } from "../Interfaces/ScopedChatModelAdapterOptions";
import { ProjectChatMetadataReader } from "./ProjectChatMetadataReader";
import { ProjectChatModelSelectionReader } from "./ProjectChatModelSelectionReader";
import { ProjectChatRunAccumulator } from "./ProjectChatRunAccumulator";
import { ProjectChatThreadInput } from "./ProjectChatThreadInput";
import { ProjectChatTranscriptMapper } from "./ProjectChatTranscriptMapper";

export function createScopedChatModelAdapter(options: ScopedChatModelAdapterOptions): ChatModelAdapter
{
  return {
    async *run({ messages, abortSignal, context, unstable_threadId }): AsyncGenerator<ChatModelRunResult>
    {
      const lastUser = [...messages].reverse().find((message) => message.role === "user");

      if (lastUser === undefined || lastUser.role !== "user") {
        return;
      }

      const selection = ProjectChatModelSelectionReader.fromContext(context);
      const focus = options.focus?.() ?? null;

      const identity: ProjectChatRunIdentity = {
        documentId: options.scope.projectId,
        chatId: unstable_threadId ?? await options.resolveThreadId(),
        profileId: selection?.profileId ?? null,
        modelId: selection?.modelId ?? null,
      };

      const accumulator = new ProjectChatRunAccumulator(identity);

      if (selection === null) {
        yield accumulator.fail(ProviderErrorNormalizer.normalize(new Error("no model is selected; choose a model before sending a message"), {
          operation: "generate",
        }));

        return;
      }

      const prompt = ProjectChatThreadInput.userText(lastUser);
      const images = ProjectChatThreadInput.userImages(lastUser);
      const history: ChatMessage[] = [];

      for (const message of messages.slice(0, messages.lastIndexOf(lastUser))) {
        if (message.role === "user") {
          history.push(ProjectChatTranscriptMapper.toPersistedUser(message));
          continue;
        }

        if (message.role === "assistant") {
          history.push(ProjectChatTranscriptMapper.toPersistedAssistant(message, identity));
        }
      }

      let pending: NoDawAgentEvent[] = [];
      let notify: (() => void) | null = null;
      let finished = false;
      let failure: unknown = null;
      let result: NoDawAgentRunResult | null = null;

      const wake = (): void => {
        const resolve = notify;
        notify = null;
        resolve?.();
      };

      const runPromise = options.runner.runTurn({
        chatId: identity.chatId,
        prompt,
        profileId: selection.profileId,
        modelId: selection.modelId,
        reasoningEffort: selection.reasoningEffort,
        images,
        attachments: ProjectChatMetadataReader.userAttachments(lastUser),
        history,
        signal: abortSignal,
        ...(focus === null ? {} : { focus }),
        onEvent: (event) => {
          pending.push(event);
          wake();
        },
      }).then((outcome) => {
        result = outcome.result;
      }).catch((error: unknown) => {
        failure = error;
      }).finally(() => {
        finished = true;
        wake();
      });

      while (!finished || pending.length > 0) {
        if (pending.length === 0) {
          await new Promise<void>((resolve) => {
            notify = resolve;
          });

          continue;
        }

        const batch = pending;
        pending = [];

        yield accumulator.applyAll(batch);
      }

      await runPromise;

      if (failure !== null) {
        yield accumulator.fail(ProviderErrorNormalizer.normalize(failure, {
          operation: "generate",
          profileId: selection.profileId,
          modelId: selection.modelId,
        }));

        return;
      }

      if (result !== null) {
        yield accumulator.finish(result);
      }
    },
  };
}
