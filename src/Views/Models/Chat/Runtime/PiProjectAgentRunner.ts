import type { ProjectAgentRunner } from "@/Application/Agents/Interfaces/ProjectAgentRunner";
import type { ProjectAgentTurnOutcome } from "@/Application/Agents/Interfaces/ProjectAgentTurnOutcome";
import { AgentConfigFactory } from "@/Application/Agents/Models/AgentConfigFactory";
import { SoundShelves } from "@/Application/Agents/Models/SoundShelves";
import { StudioReadinessGate } from "@/Application/Agents/Models/StudioReadinessGate";
import { PiAgentEngineFactory } from "@/Application/Agents/Pi/Models/PiAgentEngineFactory";
import { PiConversationSystemPlanner } from "@/Application/Agents/Pi/Models/PiConversationSystemPlanner";
import { PiThinkingLevelMapper } from "@/Application/Agents/Pi/Models/PiThinkingLevelMapper";
import { PiToolAdapter } from "@/Application/Agents/Pi/Models/PiToolAdapter";
import { PiToolPolicy } from "@/Application/Agents/Pi/Models/PiToolPolicy";
import { PiTurnReplayBudget } from "@/Application/Agents/Pi/Models/PiTurnReplayBudget";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { NoDawToolExecutorFactory } from "@/Application/Agents/Tools/NoDawToolExecutorFactory";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import { ChatScopeKey } from "@/Application/Chat/Messages/ChatScopeKey";

import { AgentStepRecords } from "../AgentStepRecords";
import type { PiProjectAgentRunnerDependencies } from "../Interfaces/PiProjectAgentRunnerDependencies";
import type { ProjectChatTurnRequest } from "../Types/ProjectChatTurnRequest";
import { ChatAttachmentPromptNotes } from "./ChatAttachmentPromptNotes";
import { PiPromptBuilder } from "./PiPromptBuilder";
import { PiTurnEventHandler } from "./PiTurnEventHandler";
import { PiTurnReplaySelection } from "./PiTurnReplaySelection";
import { TurnContextBuilder } from "./TurnContextBuilder";

export class PiProjectAgentRunner implements ProjectAgentRunner
{
  readonly kind = "pi" as const;
  private readonly dependencies: PiProjectAgentRunnerDependencies;
  private generation = 0;
  private active: AbortController | null = null;

  constructor(dependencies: PiProjectAgentRunnerDependencies)
  {
    this.dependencies = dependencies;
  }

  contextKeyFor(chatId: string): string | null
  {
    const project = this.dependencies.getProject();

    return project === null ? null : ChatScopeKey.forScope({ projectId: project.id }, chatId);
  }

  switchContext(_chatId: string | null): void
  {
    this.abort();
    this.generation += 1;
  }

  abort(): void
  {
    this.active?.abort();
  }

  async runTurn(request: ProjectChatTurnRequest): Promise<ProjectAgentTurnOutcome>
  {
    this.abort();
    const project = this.dependencies.getProject();

    if (project === null) {
      throw new Error("no project is open");
    }

    const controller = new AbortController();
    this.active = controller;
    const generation = this.generation;
    const turnId = crypto.randomUUID();
    const contextKey = ChatScopeKey.forScope({ projectId: project.id }, request.chatId);
    const externalAbort = (): void => controller.abort();
    request.signal.addEventListener("abort", externalAbort, { once: true });

    if (request.signal.aborted) {
      controller.abort();
    }

    try {
      const model = await this.dependencies.piModelRuntime.resolveModel(request.profileId, request.modelId);

      if (model === null) {
        throw new Error("the selected provider/model is no longer configured");
      }

      const config = AgentConfigFactory.create();
      const resources = await this.dependencies.getProjectAgentResources?.(project.id) ?? null;

      const definitions = AgentToolSetFactory.create({
        projectFiles: this.dependencies.projectFiles,
        analysis: this.dependencies.analysis,
        content: this.dependencies.content,
        contentOffers: this.dependencies.contentOffers,
        stems: this.dependencies.stems,
        preparedTracks: this.dependencies.preparedTracks,
        studio: this.dependencies.studio,
        soundGeneration: this.dependencies.soundGeneration,
        soundEffects: this.dependencies.soundEffects,
        plugins: this.dependencies.plugins,
        gear: this.dependencies.gear,
        assistantFiles: this.dependencies.assistantFiles,
        workspaceFiles: this.dependencies.workspaceFiles,
        takeClips: this.dependencies.takeClips,
        trackLoad: this.dependencies.trackLoad,
        songTags: this.dependencies.songTags,
        resources,
        instructions: this.dependencies.instructions,
        inquiries: this.dependencies.inquiries,
      });

      const base = { agentId: config.agentId, mode: config.mode, contextKey, turnId };
      const isCurrent = (): boolean => this.active === controller && this.generation === generation && this.dependencies.getProject()?.id === project.id;
      let delivered = 0;

      const emit = (event: NoDawAgentEvent): void => {
        if (isCurrent() && !controller.signal.aborted) {
          delivered += 1;
          request.onEvent(event);
        }
      };

      const events = new PiTurnEventHandler({ base, stepLimit: config.stepLimit, profileId: request.profileId, modelId: request.modelId, emit });

      const executor = NoDawToolExecutorFactory.create(definitions, {
        contextKey,
        signal: controller.signal,
        isCurrent,
        getStepNumber: () => events.currentStep(),
        scoreRevision: () => this.dependencies.projectFiles.current() === null ? null : this.dependencies.projectFiles.scores.revision,
        emit,
        createBase: () => base,
        onToolRecorded: (record) => events.recordToolCall(record),
      });

      const tools = [...PiToolAdapter.toAgentTools(definitions, executor), ...this.dependencies.getProjectMcpTools?.(project.id) ?? []];
      PiToolPolicy.assertAllowed(tools.map((tool) => tool.name));
      const engine = PiAgentEngineFactory.create({ streamFn: this.dependencies.piModelRuntime.streamFn, allowedToolNames: new Set(tools.map((tool) => tool.name)) });
      const thinkingLevel = this.dependencies.piModelRuntime.clampThinkingLevel(model, PiThinkingLevelMapper.fromReasoningEffort(request.reasoningEffort));
      const thinkingBudgets = await this.dependencies.piModelRuntime.thinkingBudgets(request.profileId, request.modelId);

      if (!isCurrent() || controller.signal.aborted) {
        return { runId: turnId, result: { outcome: "cancelled", finalText: "", steps: [], committedOperationIds: [], eventsDelivered: 0 } };
      }

      const replayed = PiTurnReplaySelection.select(request.history, PiTurnReplayBudget.tokens(model.contextWindow));
      const sections = await PiPromptBuilder.systemSections(config, resources);
      const system = PiConversationSystemPlanner.plan({ stored: PiPromptBuilder.conversationSystem(request.history), sections, tools, now: Date.now() });

      try {
        for await (
          const event of engine.run({
            systemPrompt: Object.values(sections).join("\n\n"),
            system,
            droppedTurns: PiTurnReplaySelection.dropped(request.history, replayed),
            history: PiPromptBuilder.history(request.history, replayed),
            prompt: TurnContextBuilder.attach(
              TurnContextBuilder.project({
                project,
                activeSongId: this.dependencies.projectFiles.currentSong()?.id ?? null,
                revision: this.dependencies.projectFiles.currentSong() === null ? null : this.dependencies.projectFiles.scores.revision,
                focus: request.focus ?? null,
                takes: await this.dependencies.workspaceFiles?.takeSummaries(project.files),
                studio: SoundShelves.studio(this.dependencies, project),
                readiness: StudioReadinessGate.note(this.dependencies.studio, this.dependencies.projectFiles),
              }),
              PiPromptBuilder.prompt(request.history, ChatAttachmentPromptNotes.compose(request.prompt, request.attachments ?? []), replayed),
            ),
            images: request.images,
            model,
            thinkingLevel,
            ...(thinkingBudgets === undefined ? {} : { thinkingBudgets }),
            tools,
            sessionId: ChatScopeKey.forScope({ projectId: project.id }, "agent"),
            maxSteps: config.stepLimit,
            abortSignal: controller.signal,
          })
        ) {
          if (!isCurrent()) {
            controller.abort();
          } else {
            events.handle(event);
          }
        }
      } catch (error) {
        if (isCurrent()) {
          events.handleFatalError(error);
        }
      }

      return {
        runId: turnId,
        result: {
          outcome: controller.signal.aborted ? "cancelled" : events.outcome,
          finalText: events.finalText,
          steps: AgentStepRecords.build(events.stepTextByStep, events.stepToolCallsByStep),
          committedOperationIds: [],
          eventsDelivered: delivered,
          ...(events.truncated ? { truncated: true } : {}),
          ...(events.failureMessage === null ? {} : { message: events.failureMessage }),
        },
      };
    } finally {
      request.signal.removeEventListener("abort", externalAbort);

      if (this.active === controller) {
        this.active = null;
      }
    }
  }
}
