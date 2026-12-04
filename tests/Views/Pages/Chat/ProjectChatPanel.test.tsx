// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { $createParagraphNode, $createTextNode, $getRoot, type LexicalEditor } from "lexical";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NoDawAgentRunResult } from "@/Application/Agents/Interfaces/NoDawAgentRunResult";
import type { TurnContextFocus } from "@/Application/Agents/Interfaces/TurnContextFocus";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import type { ChatFocusChip } from "@/Application/Chat/Interfaces/ChatFocusChip";
import type { ChatScope } from "@/Application/Chat/Interfaces/ChatScope";
import type { ChatSelectionUpdate } from "@/Application/Chat/Interfaces/ChatSelectionUpdate";
import type { ScopedChatSession } from "@/Application/Chat/Interfaces/ScopedChatSession";
import { ScopedChatStore } from "@/Application/Chat/Persistence/ScopedChatStore";
import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import type { PiProviderRegistry } from "@/Application/Providers/Pi/Interfaces/PiProviderRegistry";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import type { ChatTurnRunner } from "@/Views/Models/Chat/Interfaces/ChatTurnRunner";
import type { ProjectChatTurnRequest } from "@/Views/Models/Chat/Types/ProjectChatTurnRequest";
import { ProjectChatPanel } from "@/Views/Pages/Chat/ProjectChatPanel";
import { fakeMcpServerController } from "@test/Fakes/FakeMcpServerController";
import { piProviderSummary } from "@test/Fakes/FakePiAppRuntime";
import { FakePiProviderRegistry } from "@test/Fakes/FakePiProviderRegistry";

const PROJECT_ID = "project-1";
const PACK_SCOPE: ChatScope = { projectId: PROJECT_ID };

type RunBehavior = (request: ProjectChatTurnRequest) => Promise<{ runId: string; result: NoDawAgentRunResult }>;

class FakeRunner implements ChatTurnRunner
{
  readonly requests: ProjectChatTurnRequest[] = [];
  readonly kind = "pi" as const;
  behavior: RunBehavior;

  constructor(behavior?: RunBehavior)
  {
    this.behavior = behavior ?? ((request) => FakeRunner.textTurn(request));
  }

  switchContext(): void
  {
    return;
  }

  runTurn(request: ProjectChatTurnRequest): Promise<{ runId: string; result: NoDawAgentRunResult }>
  {
    this.requests.push(request);

    return this.behavior(request);
  }

  static base(this: void, request: ProjectChatTurnRequest, turnId: string): Omit<NoDawAgentEvent, "type">
  {
    return {
      agentId: "nodaw-assistant",
      mode: "music-assistant",
      contextKey: `project:${PROJECT_ID}/chat:${request.chatId}`,
      turnId,
    };
  }

  static textTurn(this: void, request: ProjectChatTurnRequest): Promise<{ runId: string; result: NoDawAgentRunResult }>
  {
    const base = FakeRunner.base(request, "turn-1");
    request.onEvent({ ...base, type: "generation-started", profileId: "p1", modelId: "model-1", stepLimit: 8 });
    request.onEvent({ ...base, type: "text-delta", stepNumber: 1, delta: "done" });
    request.onEvent({ ...base, type: "generation-completed", outcome: "completed", finalText: "done", steps: 1, toolCalls: 0 });

    return Promise.resolve({
      runId: "turn-1",
      result: { outcome: "completed", finalText: "done", steps: [], committedOperationIds: [], eventsDelivered: 3 },
    });
  }

  static providerErrorTurn(this: void, request: ProjectChatTurnRequest): Promise<{ runId: string; result: NoDawAgentRunResult }>
  {
    const base = FakeRunner.base(request, "turn-error");
    request.onEvent({ ...base, type: "generation-started", profileId: "p1", modelId: "model-1", stepLimit: 8 });

    request.onEvent({
      ...base,
      type: "provider-error",
      diagnostic: {
        message: "provider rejected image input",
        code: "unsupported_capability",
        category: "unsupported_capability",
        suggestedAction: "check-capability",
        capability: "image-input",
        requestHeaders: {},
        retryable: false,
      },
    });

    request.onEvent({ ...base, type: "generation-completed", outcome: "error", finalText: "", steps: 0, toolCalls: 0, message: "provider rejected image input" });

    return Promise.resolve({
      runId: "turn-error",
      result: { outcome: "error", finalText: "", steps: [], committedOperationIds: [], eventsDelivered: 3 },
    });
  }

  static mutationTurn(this: void, request: ProjectChatTurnRequest): Promise<{ runId: string; result: NoDawAgentRunResult }>
  {
    const base = FakeRunner.base(request, "turn-mutation");
    request.onEvent({ ...base, type: "generation-started", profileId: "p1", modelId: "model-1", stepLimit: 8 });
    request.onEvent({ ...base, type: "tool-requested", stepNumber: 1, toolName: "test_mutation", toolCallId: "call-1" });
    request.onEvent({ ...base, type: "tool-result", stepNumber: 1, toolName: "test_mutation", toolCallId: "call-1", category: "mutation", durationMs: 4 });
    request.onEvent({ ...base, type: "project-revision-changed", toolName: "test_mutation", operationId: "op-1", previousRevision: 1, revision: 2, affectedIds: ["door"] });
    request.onEvent({ ...base, type: "generation-completed", outcome: "completed", finalText: "", steps: 1, toolCalls: 1 });

    return Promise.resolve({
      runId: "turn-mutation",
      result: { outcome: "completed", finalText: "", steps: [], committedOperationIds: ["op-1"], eventsDelivered: 5 },
    });
  }
}

function configuredProvider(): PiProviderRegistry
{
  return new FakePiProviderRegistry([piProviderSummary()]);
}

async function fixture()
{
  const persistence = DatabaseServiceFactory.create(new MockNativeBridge());
  await persistence.init();

  return { store: new ScopedChatStore(persistence.chat), persistence };
}

function renderPanel(store: ScopedChatStore, runner: FakeRunner, overrides: {
  readonly onUndo?: () => void;
  readonly focusChips?: readonly ChatFocusChip[];
  readonly focus?: TurnContextFocus | null;
  readonly onRegisterQuickAsk?: (send: ((message: string) => void) | null) => void;
} = {})
{
  const onUndo = overrides.onUndo ?? vi.fn();

  const view = render(
    <ProjectChatPanel
      projectId={PROJECT_ID}
      projectName="Pack 1"
      mentionItems={[{ id: "frame-1", type: "frame", label: "Hero", description: "800x600" }]}
      focusChips={overrides.focusChips ?? []}
      focus={overrides.focus ?? null}
      store={store}
      runner={runner}
      providerRegistry={configuredProvider()}
      onOpenAiSettings={() => undefined}
      onOpenArchivedChats={() => undefined}
      mcpServer={fakeMcpServerController()}
      onOpenMcpSettings={() => undefined}
      onUndo={onUndo}
      readClipboardImage={vi.fn().mockResolvedValue(null)}
      {...(overrides.onRegisterQuickAsk === undefined ? {} : { onRegisterQuickAsk: overrides.onRegisterQuickAsk })}
    />,
  );

  return { ...view, onUndo };
}

async function send(text: string): Promise<void>
{
  const composer = await screen.findByTestId("chat-composer");
  const input = composer.querySelector<HTMLElement>('[contenteditable="true"]');

  if (input === null) {
    throw new Error("expected the rich composer input");
  }

  const editor = (input as HTMLElement & { readonly __lexicalEditor?: LexicalEditor }).__lexicalEditor;

  if (editor === undefined) {
    throw new Error("expected the Lexical editor instance");
  }

  editor.update(() => {
    const paragraph = $createParagraphNode();
    paragraph.append($createTextNode(text));
    $getRoot().clear().append(paragraph);
    paragraph.selectEnd();
  });

  await waitFor(() => expect(input).toHaveTextContent(text));
  fireEvent.click(screen.getByTestId("chat-send"));
}

class DeferredSaveStore extends ScopedChatStore
{
  holdSaves = false;
  releaseSave: (() => void) | null = null;

  setChatSelection(scope: ChatScope, chatId: string, update: ChatSelectionUpdate): Promise<ScopedChatSession | null>
  {
    if (!this.holdSaves) {
      return super.setChatSelection(scope, chatId, update);
    }

    const gate = new Promise<void>((resolve) => {
      this.releaseSave = resolve;
    });

    return gate.then(() => super.setChatSelection(scope, chatId, update));
  }
}

type PanelResizeEntry = { readonly contentRect: { readonly width: number; readonly height: number } };

type PanelResizeCallback = (entries: readonly PanelResizeEntry[]) => void;

const panelResizeObservers = new Map<PanelResizeCallback, Element | null>();

class TestPanelResizeObserver
{
  private readonly callback: PanelResizeCallback;

  constructor(callback: PanelResizeCallback)
  {
    this.callback = callback;
    panelResizeObservers.set(callback, null);
  }

  observe(target: Element): void
  {
    panelResizeObservers.set(this.callback, target);
  }

  unobserve(): void
  {
    return;
  }

  disconnect(): void
  {
    panelResizeObservers.delete(this.callback);
  }
}

function firePanelWidth(width: number): void
{
  act(() => {
    for (const [callback, target] of [...panelResizeObservers]) {
      if (!(target instanceof HTMLElement) || target.dataset["testid"] !== "pack-chat-panel") {
        continue;
      }

      callback([{ contentRect: { width, height: 300 } }]);
    }
  });
}

describe("ProjectChatPanel", () => {
  it("sends a pack turn and persists it in the pack scope", async () => {
    const { store, persistence } = await fixture();
    renderPanel(store, new FakeRunner());

    await send("hi");

    expect(await screen.findByTestId("chat-message-assistant")).toHaveTextContent("done");
    expect(screen.getByTestId("chat-message-user")).toHaveTextContent("hi");

    await waitFor(async () => expect(await store.listSessions(PACK_SCOPE)).not.toHaveLength(0));

    const sessions = await store.listSessions(PACK_SCOPE);

    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((session) => session.scope.projectId === PROJECT_ID)).toBe(true);

    const transcripts = await Promise.all(sessions.map((session) => store.listMessages(session.id)));
    const delivered = transcripts.find((messages) => messages.length === 2);

    expect(delivered?.map((message) => message.role)).toEqual(["user", "assistant"]);
    await persistence.close();
  });

  it("continues the project's latest chat when it opens again, so the next message joins it", async () => {
    const { store, persistence } = await fixture();
    const runner = new FakeRunner();
    const first = renderPanel(store, runner);

    await send("first");
    expect(await screen.findByTestId("chat-message-assistant")).toHaveTextContent("done");
    first.unmount();

    renderPanel(store, runner);
    await waitFor(() => expect(screen.getByTestId("chat-message-user")).toHaveTextContent("first"));
    await send("second");
    await waitFor(() => expect(runner.requests).toHaveLength(2));

    expect(runner.requests[1]?.chatId).toBe(runner.requests[0]?.chatId);
    await waitFor(async () => expect((await store.listSessions(PACK_SCOPE)).filter((session) => session.id === runner.requests[0]?.chatId)).toHaveLength(1));
    expect(await store.listSessions(PACK_SCOPE)).toHaveLength(1);
    await persistence.close();
  });

  it("keeps an explicitly picked model while its save is still in flight", async () => {
    const persistence = DatabaseServiceFactory.create(new MockNativeBridge());
    await persistence.init();
    const store = new DeferredSaveStore(persistence.chat);

    const providerRegistry = new FakePiProviderRegistry([
      piProviderSummary({ id: "profile-1", name: "First", modelId: "model-1" }),
      piProviderSummary({ id: "profile-2", name: "Second", modelId: "model-2" }),
    ]);

    render(
      <ProjectChatPanel
        projectId={PROJECT_ID}
        projectName="Pack 1"
        mentionItems={[]}
        store={store}
        runner={new FakeRunner()}
        providerRegistry={providerRegistry}
        onOpenAiSettings={() => undefined}
        onOpenArchivedChats={() => undefined}
        mcpServer={fakeMcpServerController()}
        onOpenMcpSettings={() => undefined}
        onUndo={() => undefined}
      />,
    );

    expect(await screen.findByTestId("chat-model-picker")).toHaveTextContent("model-1");
    store.holdSaves = true;

    fireEvent.click(within(screen.getByTestId("chat-model-picker")).getByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: /model-2/ }));
    expect(screen.getByTestId("chat-model-picker")).toHaveTextContent("model-2");

    await act(async () => {
      providerRegistry.notify();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(screen.getByTestId("chat-model-picker")).toHaveTextContent("model-2");

    await send("hi");
    expect(await screen.findByTestId("chat-message-assistant")).toHaveTextContent("done");

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(screen.getByTestId("chat-model-picker")).toHaveTextContent("model-2");

    store.holdSaves = false;
    store.releaseSave?.();
    store.releaseSave = null;

    await waitFor(async () => {
      const sessions = await store.listSessions(PACK_SCOPE);

      expect(sessions.find((session) => session.modelId === "model-2")).toBeDefined();
    });

    expect(screen.getByTestId("chat-model-picker")).toHaveTextContent("model-2");
    await persistence.close();
  });

  it("starts new chats with the default model while existing chats keep their own", async () => {
    const { store, persistence } = await fixture();
    const first = piProviderSummary({ id: "profile-1", name: "First", modelId: "model-1" });
    const providerRegistry = new FakePiProviderRegistry([{ ...first, isDefault: false }, piProviderSummary({ id: "profile-2", name: "Second", modelId: "model-2" })]);

    render(
      <ProjectChatPanel
        projectId={PROJECT_ID}
        projectName="Pack 1"
        mentionItems={[]}
        store={store}
        runner={new FakeRunner()}
        providerRegistry={providerRegistry}
        onOpenAiSettings={() => undefined}
        onOpenArchivedChats={() => undefined}
        mcpServer={fakeMcpServerController()}
        onOpenMcpSettings={() => undefined}
        onUndo={() => undefined}
      />,
    );

    expect(await screen.findByTestId("chat-model-picker")).toHaveTextContent("model-2");
    await send("hi");
    expect(await screen.findByTestId("chat-message-assistant")).toHaveTextContent("done");

    await act(async () => {
      await providerRegistry.setDefaultModel("profile-1", "model-1");
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(screen.getByTestId("chat-model-picker")).toHaveTextContent("model-2");

    fireEvent.click(screen.getByTestId("chat-header-new-chat"));

    await waitFor(() => expect(screen.getByTestId("chat-model-picker")).toHaveTextContent("model-1"));
    await persistence.close();
  });

  it("keeps a reasoning level picked before the first message", async () => {
    const { store, persistence } = await fixture();
    renderPanel(store, new FakeRunner());

    const reasoning = await screen.findByTestId("chat-reasoning-select");
    fireEvent.click(reasoning);
    fireEvent.click(await screen.findByRole("option", { name: "High" }));
    expect(screen.getByTestId("chat-reasoning-select")).toHaveTextContent("High");

    await send("hi");
    expect(await screen.findByTestId("chat-message-assistant")).toHaveTextContent("done");

    await waitFor(async () => {
      const sessions = await store.listSessions(PACK_SCOPE);

      expect(sessions.map((session) => session.reasoningEffort)).toContain("high");
    });

    expect(screen.getByTestId("chat-reasoning-select")).toHaveTextContent("High");

    const sessions = await store.listSessions(PACK_SCOPE);

    expect(sessions).toHaveLength(1);
    await persistence.close();
  });

  it("explains a provider failure by its category and keeps the raw detail visible", async () => {
    const { store, persistence } = await fixture();
    renderPanel(store, new FakeRunner(FakeRunner.providerErrorTurn));

    await send("change it");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The model cannot do what this request needs. Verify its capabilities or choose another model.");
    expect(alert).toHaveTextContent("provider rejected image input");

    await persistence.close();
  });

  it("renders a mutation tool card with revision and invokes Undo", async () => {
    const { store, persistence } = await fixture();
    const { onUndo } = renderPanel(store, new FakeRunner(FakeRunner.mutationTurn));

    await send("recolor");

    const mutation = await screen.findByTestId("tool-card-mutation");

    expect(mutation).toHaveTextContent("door");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    await persistence.close();
  });

  it("renders the board selection as focus chips beside the composer", async () => {
    const { store, persistence } = await fixture();

    renderPanel(store, new FakeRunner(), {
      focusChips: [
        { id: "track:pad", kind: "track", label: "pad" },
        { id: "part:B#1/calm", kind: "part", label: "calm" },
      ],
    });

    const chips = await screen.findByTestId("chat-focus-chips");

    expect(chips).toHaveTextContent("pad");
    expect(chips).toHaveTextContent("calm");
    expect(chips.querySelectorAll("[data-chip-kind]")).toHaveLength(2);
    await persistence.close();
  });

  it("sends the board focus with the next turn", async () => {
    const { store, persistence } = await fixture();
    const runner = new FakeRunner();

    renderPanel(store, runner, { focus: { track: "pad", section: "B", occurrence: 1, variant: "calm" } });
    await send("hi");
    await screen.findByTestId("chat-message-assistant");

    await waitFor(() => expect(runner.requests).toHaveLength(1));
    expect(runner.requests[0]?.focus).toEqual({ track: "pad", section: "B", occurrence: 1, variant: "calm" });
    await persistence.close();
  });

  it("sends a registered quick ask through the runner with the live focus", async () => {
    const { store, persistence } = await fixture();
    const runner = new FakeRunner();
    let quickAsk: ((message: string) => void) | null = null;

    renderPanel(store, runner, {
      focus: { track: "pad", section: "B", occurrence: 1, variant: "calm" },
      onRegisterQuickAsk: (send) => {
        quickAsk = send;
      },
    });

    await screen.findByTestId("chat-composer");

    act(() => {
      quickAsk?.("Make it warmer.");
    });

    await waitFor(() => expect(runner.requests).toHaveLength(1));
    expect(runner.requests[0]?.prompt).toBe("Make it warmer.");
    expect(runner.requests[0]?.focus).toEqual({ track: "pad", section: "B", occurrence: 1, variant: "calm" });
    expect(await screen.findByTestId("chat-message-user")).toHaveTextContent("Make it warmer.");
    await persistence.close();
  });

  it("renders mention chips for frame directives in user messages", async () => {
    const { store, persistence } = await fixture();
    const chat = await store.createChat(PACK_SCOPE);
    await store.appendUserTurn(chat, "look at :frame[Hero]{frameId=frame-1} please");
    renderPanel(store, new FakeRunner());

    fireEvent.click(await screen.findByRole("button", { name: /look at @Hero please/ }));

    const chip = await screen.findByTestId("chat-mention-chip");

    expect(chip).toHaveTextContent("Hero");
    expect(chip).toHaveAttribute("data-mention-id", "frame-1");
    await persistence.close();
  });

  it("renames the chat from the header title", async () => {
    const { store, persistence } = await fixture();
    renderPanel(store, new FakeRunner());

    await send("hi");
    const input = await screen.findByRole("textbox", { name: "Rename chat" });

    await waitFor(() => expect(input).toHaveValue("hi"));

    fireEvent.click(input);
    input.focus();
    fireEvent.change(input, { target: { value: "Door design" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(async () => {
      const [chat] = await store.listSessions(PACK_SCOPE);

      expect(chat?.title).toBe("Door design");
    });

    await persistence.close();
  });

  it("swaps the chat for the MCP server view and back from the header toggle", async () => {
    const { store, persistence } = await fixture();
    const mcpServer = fakeMcpServerController();

    const { unmount } = render(
      <ProjectChatPanel
        projectId={PROJECT_ID}
        projectName="Pack 1"
        mentionItems={[]}
        store={store}
        runner={new FakeRunner()}
        providerRegistry={configuredProvider()}
        onOpenAiSettings={() => undefined}
        onOpenArchivedChats={() => undefined}
        mcpServer={mcpServer}
        onOpenMcpSettings={() => undefined}
        onUndo={() => undefined}
      />,
    );

    fireEvent.click(await screen.findByTestId("chat-mcp-mode-button"));

    expect(await screen.findByTestId("mcp-server-panel")).toBeInTheDocument();
    expect(screen.getByTestId("pack-chat-panel")).toHaveClass("hidden");
    expect(mcpServer.snapshot().modeActive).toBe(true);

    fireEvent.click(within(screen.getByTestId("mcp-server-panel")).getByTestId("chat-mcp-mode-button"));

    await waitFor(() => expect(screen.queryByTestId("mcp-server-panel")).not.toBeInTheDocument());
    unmount();
    await persistence.close();
  });

  describe("narrow panel drawer", () => {
    beforeEach(() => {
      panelResizeObservers.clear();
      vi.stubGlobal("ResizeObserver", TestPanelResizeObserver);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("starts with the chat history collapsed so the thread keeps the width", async () => {
      const { store, persistence } = await fixture();
      renderPanel(store, new FakeRunner());

      await screen.findByTestId("chat-composer");
      firePanelWidth(500);

      expect(screen.queryByTestId("chat-sidebar-drawer")).toBeNull();
      expect(screen.queryByTestId("chat-sidebar-backdrop")).toBeNull();
      expect(screen.getByRole("button", { name: "Show chat history" })).toBeInTheDocument();
      await persistence.close();
    });

    it("renders the history as an overlay drawer below 640px once opened", async () => {
      const { store, persistence } = await fixture();
      renderPanel(store, new FakeRunner());

      await screen.findByTestId("chat-composer");
      firePanelWidth(500);
      fireEvent.click(screen.getByRole("button", { name: "Show chat history" }));

      const drawer = await screen.findByTestId("chat-sidebar-drawer");

      expect(screen.getByTestId("chat-sidebar-backdrop")).toBeInTheDocument();
      expect(within(drawer).getByTestId("chat-thread-sidebar")).toBeInTheDocument();
      expect(screen.getAllByTestId("chat-thread-sidebar")).toHaveLength(2);
      expect(screen.getByTestId("chat-sidebar-inline")).toHaveAttribute("inert");
      expect(screen.getByTestId("chat-sidebar-inline")).toHaveAttribute("aria-hidden", "true");
      expect(screen.getByTestId("chat-composer")).toBeInTheDocument();
      await persistence.close();
    });

    it("keeps the inline sidebar at comfortable widths once opened", async () => {
      const { store, persistence } = await fixture();
      renderPanel(store, new FakeRunner());

      await screen.findByTestId("chat-composer");
      firePanelWidth(900);
      fireEvent.click(screen.getByRole("button", { name: "Show chat history" }));

      await waitFor(() => expect(screen.getByTestId("chat-thread-sidebar")).toBeInTheDocument());
      expect(screen.queryByTestId("chat-sidebar-drawer")).toBeNull();
      expect(screen.queryByTestId("chat-sidebar-backdrop")).toBeNull();
      await persistence.close();
    });

    it("keeps one history state across the overlay threshold", async () => {
      const { store, persistence } = await fixture();
      renderPanel(store, new FakeRunner());

      await screen.findByTestId("chat-composer");
      firePanelWidth(500);
      fireEvent.click(screen.getByRole("button", { name: "Show chat history" }));
      await screen.findByTestId("chat-sidebar-drawer");

      firePanelWidth(1500);
      await waitFor(() => expect(screen.queryByTestId("chat-sidebar-drawer")).toBeNull());
      expect(screen.getByRole("button", { name: "Hide chat history" })).toBeInTheDocument();

      firePanelWidth(500);
      await screen.findByTestId("chat-sidebar-drawer");

      fireEvent.click(screen.getByTestId("chat-sidebar-backdrop"));
      await waitFor(() => expect(screen.queryByTestId("chat-sidebar-drawer")).toBeNull());
      firePanelWidth(1500);
      expect(screen.getByRole("button", { name: "Show chat history" })).toBeInTheDocument();
      firePanelWidth(500);
      expect(screen.queryByTestId("chat-sidebar-drawer")).toBeNull();
      await persistence.close();
    });

    it("dismisses the drawer from the backdrop", async () => {
      const { store, persistence } = await fixture();
      renderPanel(store, new FakeRunner());

      await screen.findByTestId("chat-composer");
      firePanelWidth(500);
      fireEvent.click(screen.getByRole("button", { name: "Show chat history" }));
      await screen.findByTestId("chat-sidebar-drawer");

      fireEvent.click(screen.getByTestId("chat-sidebar-backdrop"));

      await waitFor(() => expect(screen.queryByTestId("chat-sidebar-drawer")).toBeNull());
      expect(screen.queryByTestId("chat-sidebar-backdrop")).toBeNull();
      expect(screen.getByTestId("chat-composer")).toBeInTheDocument();
      await persistence.close();
    });

    it("dismisses the drawer on Escape", async () => {
      const { store, persistence } = await fixture();
      renderPanel(store, new FakeRunner());

      await screen.findByTestId("chat-composer");
      firePanelWidth(500);
      fireEvent.click(screen.getByRole("button", { name: "Show chat history" }));
      await screen.findByTestId("chat-sidebar-drawer");

      fireEvent.keyDown(window, { key: "Escape" });

      await waitFor(() => expect(screen.queryByTestId("chat-sidebar-drawer")).toBeNull());
      await persistence.close();
    });
  });
});
