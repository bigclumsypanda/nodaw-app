import { AbortSignalUnion } from "@/Shared/Lib/Models/AbortSignalUnion";

import type { AgentToolExecutionHooks } from "../Interfaces/AgentToolExecutionHooks";
import type { NoDawBoundTool } from "../Interfaces/NoDawBoundTool";
import type { NoDawRecordedToolCall } from "../Interfaces/NoDawRecordedToolCall";
import type { NoDawToolExecutor } from "../Interfaces/NoDawToolExecutor";
import { AgentAbort } from "../Models/AgentAbort";
import { MutationInputEnricher } from "../Models/MutationInputEnricher";
import { MutationOperationId } from "../Models/MutationOperationId";
import { ToolInputIgnoredKeys } from "../Models/ToolInputIgnoredKeys";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import type { NoDawToolResultCategory } from "../Types/NoDawToolResultCategory";
import { AgentToolAllowlist } from "./AgentToolAllowlist";
import { ToolIoSanitizer } from "./ToolIoSanitizer";

export class NoDawToolExecutorFactory
{
  static create(definitions: readonly NoDawBoundTool[], hooks: AgentToolExecutionHooks): NoDawToolExecutor
  {
    AgentToolAllowlist.assertNoForbidden(definitions.map((definition) => definition.name));
    const byName = new Map(definitions.map((definition) => [definition.name, definition]));
    const now = hooks.now ?? Date.now;
    const recorded: NoDawRecordedToolCall[] = [];

    const record = (entry: NoDawRecordedToolCall, stepNumber: number): void => {
      recorded.push(entry);
      hooks.onToolRecorded?.({ ...entry, stepNumber });
    };

    async function execute(name: string, input: unknown, toolCallId: string, signal?: AbortSignal): Promise<NoDawToolOutcome>
    {
      const definition = byName.get(name);

      if (definition === undefined) {
        return { ok: false as const, error: `tool '${name}' is not registered` };
      }

      const base = hooks.createBase();
      const stepNumber = Math.max(1, hooks.getStepNumber());
      const startedAt = now();

      if (!hooks.isCurrent()) {
        return { ok: false as const, error: "agent context changed; result discarded" };
      }

      const effectiveInput = MutationInputEnricher.enrich(definition, input, hooks);

      const requestInput = ToolIoSanitizer.compactToolPayload(effectiveInput);

      hooks.emit({
        ...base,
        type: "tool-requested",
        stepNumber,
        toolName: definition.name,
        toolCallId,
        ...(requestInput === undefined ? {} : { input: requestInput }),
      });

      const aborted = () => signal?.aborted === true || hooks.signal?.aborted === true;

      if (aborted()) {
        throw AgentAbort.abortError([signal, hooks.signal]);
      }

      const validation = definition.validate(effectiveInput);

      if (!validation.ok) {
        record({
          toolName: definition.name,
          toolCallId,
          category: "validation-error",
          durationMs: Math.max(0, now() - startedAt),
        }, stepNumber);

        hooks.emit({
          ...base,
          type: "tool-validation-failed",
          stepNumber,
          toolName: definition.name,
          toolCallId,
          reason: validation.reason,
        });

        return { ok: false as const, error: validation.reason };
      }

      hooks.emit({
        ...base,
        type: "tool-execution-started",
        stepNumber,
        toolName: definition.name,
        toolCallId,
      });

      if (aborted() || !hooks.isCurrent()) {
        if (!hooks.isCurrent()) {
          return { ok: false as const, error: "agent context changed; result discarded" };
        }

        throw AgentAbort.abortError([signal, hooks.signal]);
      }

      const value = validation.value;

      try {
        const callSignal = AbortSignalUnion.either(signal, hooks.signal);

        const handled = await definition.handle(value, {
          contextKey: hooks.contextKey,
          ...(callSignal === undefined ? {} : { signal: callSignal }),
          ...(hooks.remote === true ? { remote: true } : {}),
          isCurrent: hooks.isCurrent,
        });

        const outcome = ToolInputIgnoredKeys.note(handled, ToolInputIgnoredKeys.find(value, definition.inputSchema));
        const durationMs = Math.max(0, now() - startedAt);

        if (!outcome.ok) {
          const category: NoDawToolResultCategory = outcome.conflict === true ? "conflict" : "error";
          record({ toolName: definition.name, toolCallId, category, durationMs }, stepNumber);

          hooks.emit({
            ...base,
            type: "tool-result",
            stepNumber,
            toolName: definition.name,
            toolCallId,
            category,
            durationMs,
            message: ToolIoSanitizer.compactFailureMessage(outcome.error),
          });

          return { ok: false as const, error: outcome.error, ...(outcome.diagnostics === undefined ? {} : { diagnostics: outcome.diagnostics }) };
        }

        const category: NoDawToolResultCategory = definition.kind === "mutation" ? "mutation" : "read";
        const resultSummary = ToolIoSanitizer.compactToolPayload(outcome.summary);
        const resultOutput = ToolIoSanitizer.compactToolPayload(outcome.data);
        const resultPreview = ToolIoSanitizer.imagePreviewFromToolData(definition.name, outcome.data);
        let operationId: string | undefined;

        if (definition.kind === "mutation") {
          const rawOperationId = value["operationId"];
          operationId = typeof rawOperationId === "string" ? rawOperationId : MutationOperationId.derive(definition.name, value);
          hooks.onMutationCommitted?.(operationId);
        }

        if (
          outcome.previousRevision !== undefined
          && outcome.revision !== undefined
          && outcome.revision !== outcome.previousRevision
        ) {
          const revisionSummary = ToolIoSanitizer.compactToolPayload(outcome.summary);
          const revisionAffectedIds = ToolIoSanitizer.affectedIdsFromToolData(outcome.data);

          hooks.onRevisionChanged?.({
            toolName: definition.name,
            operationId: operationId ?? "",
            previousRevision: outcome.previousRevision,
            revision: outcome.revision,
            ...(revisionSummary === undefined ? {} : { summary: revisionSummary }),
            ...(revisionAffectedIds === undefined ? {} : { affectedIds: revisionAffectedIds }),
          });

          hooks.emit({
            ...base,
            type: "project-revision-changed",
            toolName: definition.name,
            operationId: operationId ?? "",
            previousRevision: outcome.previousRevision,
            revision: outcome.revision,
            ...(revisionSummary === undefined ? {} : { summary: revisionSummary }),
            ...(revisionAffectedIds === undefined ? {} : { affectedIds: revisionAffectedIds }),
          });
        }

        record({
          toolName: definition.name,
          toolCallId,
          category,
          ...(operationId === undefined ? {} : { operationId }),
          durationMs,
        }, stepNumber);

        hooks.emit({
          ...base,
          type: "tool-result",
          stepNumber,
          toolName: definition.name,
          toolCallId,
          category,
          durationMs,
          ...(resultSummary === undefined ? {} : { summary: resultSummary }),
          ...(resultOutput === undefined ? {} : { output: resultOutput }),
          ...(resultPreview === undefined ? {} : { preview: resultPreview }),
        });

        return {
          ok: true as const,
          ...(outcome.summary === undefined ? {} : { summary: outcome.summary }),
          ...(outcome.revision === undefined ? {} : { revision: outcome.revision }),
          ...(outcome.data === undefined ? {} : { data: outcome.data }),
        };
      } catch (error) {
        if (AgentAbort.isAbortError(error) || aborted() || !hooks.isCurrent()) {
          throw error;
        }

        const durationMs = Math.max(0, now() - startedAt);
        record({ toolName: definition.name, toolCallId, category: "error", durationMs }, stepNumber);
        const failureMessage = error instanceof Error ? error.message : "tool execution failed";

        hooks.emit({
          ...base,
          type: "tool-result",
          stepNumber,
          toolName: definition.name,
          toolCallId,
          category: "error",
          durationMs,
          message: ToolIoSanitizer.compactFailureMessage(failureMessage),
        });

        return {
          ok: false as const,
          error: failureMessage,
        };
      }
    }

    return {
      definitions,
      execute,
      records: () => [...recorded],
    };
  }
}
