import { AssistantRuntimeProvider, ThreadListPrimitive, useAui, useAuiState } from "@assistant-ui/react";
import { Archive, MessagesSquare, Settings2, SquarePen } from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PanelImperativeHandle } from "react-resizable-panels";

import type { TurnContextFocus } from "@/Application/Agents/Interfaces/TurnContextFocus";
import type { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import { CapabilityPolicy } from "@/Application/Agents/Models/CapabilityPolicy";
import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { ChatAttachmentRef } from "@/Application/Chat/Interfaces/ChatAttachmentRef";
import type { ChatFocusChip } from "@/Application/Chat/Interfaces/ChatFocusChip";
import type { ChatScope } from "@/Application/Chat/Interfaces/ChatScope";
import type { ChatSelectionUpdate } from "@/Application/Chat/Interfaces/ChatSelectionUpdate";
import type { ResolvedChatModel } from "@/Application/Chat/Interfaces/ResolvedChatModel";
import type { MentionItem } from "@/Application/Chat/Mentions/Interfaces/MentionItem";
import { PiChatModelLister } from "@/Application/Chat/Models/PiChatModelLister";
import type { ScopedChatStore } from "@/Application/Chat/Persistence/ScopedChatStore";
import type { ReasoningEffort } from "@/Application/Chat/Types/ReasoningEffort";
import type { ClipboardImage } from "@/Application/Ports/Interfaces/ClipboardImage";
import type { WorkspaceFileSink } from "@/Application/Projects/Workspace/Interfaces/WorkspaceFileSink";
import type { PiProviderRegistry } from "@/Application/Providers/Pi/Interfaces/PiProviderRegistry";
import { ChatFocusChips } from "@/Views/Components/Chat/ChatFocusChips";
import { ImageLightbox } from "@/Views/Components/Chat/ImageLightbox";
import { McpModeToggleButton } from "@/Views/Components/Chat/McpModeToggleButton";
import { Button } from "@/Views/Components/Ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/Views/Components/Ui/resizable";
import type { ModelOption } from "@/Views/Components/Vendor/AssistantUi/model-selector.aui";
import { AgentInquiryPanel } from "@/Views/Containers/Chat/AgentInquiryPanel";
import { AssistantChatComposer } from "@/Views/Containers/Chat/AssistantChatComposer";
import { AssistantChatThreadSidebar } from "@/Views/Containers/Chat/AssistantChatThreadSidebar";
import { AssistantChatTranscript } from "@/Views/Containers/Chat/AssistantChatTranscript";
import { McpServerPanel } from "@/Views/Containers/Chat/McpServerPanel";
import { ProjectChatLiveRegion } from "@/Views/Containers/Chat/ProjectChatLiveRegion";
import { useMcpServerSnapshot } from "@/Views/Hooks/Chat/useMcpServerSnapshot";
import { useScopedChatRuntime } from "@/Views/Hooks/Chat/useScopedChatRuntime";
import { cn } from "@/Views/Lib/Cn/cn";
import { PROJECT_CHAT_MODEL_ID_SEPARATOR } from "@/Views/Models/Chat/AssistantUi/Config/ProjectChatModelConfig";
import { ProjectChatModelOptionsMapper } from "@/Views/Models/Chat/AssistantUi/Runtime/ProjectChatModelOptionsMapper";
import type { ChatTurnRunner } from "@/Views/Models/Chat/Interfaces/ChatTurnRunner";
import type { McpServerController } from "@/Views/Models/Chat/McpServer/McpServerController";
import { PROJECT_CHAT_DRAWER_TRANSITION_MS, PROJECT_CHAT_PANEL_SIZES, PROJECT_CHAT_SIDEBAR_OVERLAY_BELOW_WIDTH } from "@/Views/Pages/Chat/Config/ProjectChatPanelConfig";

import { ProjectChatRuntimeBridge } from "./ProjectChatRuntimeBridge";

export interface ProjectChatPanelProps
{
  readonly projectId: string;
  readonly projectName: string;
  readonly mentionItems: readonly MentionItem[];
  readonly store: ScopedChatStore;
  readonly runner: ChatTurnRunner;
  readonly providerRegistry: PiProviderRegistry;
  readonly onOpenAiSettings: () => void;
  readonly onOpenArchivedChats: () => void;
  readonly restoredChatToken?: number;
  readonly onUndo: () => void;
  readonly onAudition?: () => void;
  readonly onAuditionBefore?: (revision: number | null) => void;
  readonly onAuditionAfter?: (revision: number | null) => void;
  readonly onLoopRange?: (fromFrame: number, toFrame: number) => void;
  readonly focusChips?: readonly ChatFocusChip[];
  readonly onRemoveFocusChip?: (chip: ChatFocusChip) => void;
  readonly focus?: TurnContextFocus | null;
  readonly readClipboardImage?: () => Promise<ClipboardImage | null>;
  readonly onRegisterStop?: (stop: (() => Promise<void>) | null) => void;
  readonly onRegisterAttachmentDrop?: (add: ((files: readonly File[]) => Promise<void>) | null) => void;
  readonly onRegisterQuickAsk?: (send: ((message: string) => void) | null) => void;
  readonly onRegisterMention?: (insert: ((item: MentionItem) => void) | null) => void;
  readonly attachmentFiles?: WorkspaceFileSink;
  readonly pickChatAttachments?: () => Promise<readonly File[] | null>;
  readonly mcpServer: McpServerController;
  readonly onOpenMcpSettings: () => void;
  readonly onActiveChatChange?: (chatId: string | null) => void;
  readonly inquiries?: AgentInquiries;
  readonly auditionSession?: Pick<PlaybackSession, "previewPlan" | "endPreview"> | null;
}

export function ProjectChatPanel(properties: ProjectChatPanelProps)
{
  const { projectId } = properties;

  const scope: ChatScope = useMemo(() => ({
    projectId,
  }), [projectId]);

  const scopeKey = scope.projectId;

  return <ProjectChatPanelBody {...properties} scope={scope} scopeKey={scopeKey} />;
}

function ProjectChatPanelBody(properties: ProjectChatPanelProps & { readonly scope: ChatScope; readonly scopeKey: string })
{
  const {
    store,
    runner,
    providerRegistry,
    onOpenAiSettings,
    onOpenArchivedChats,
    onUndo,
    onAudition,
    onAuditionBefore,
    onAuditionAfter,
    onLoopRange,
    readClipboardImage,
    onRegisterStop,
    onRegisterAttachmentDrop,
    onRegisterQuickAsk,
    onRegisterMention,
    pickChatAttachments,
    restoredChatToken,
    scope,
    scopeKey,
    mcpServer,
    onOpenMcpSettings,
    onActiveChatChange,
  } = properties;

  const mcpModeActive = useMcpServerSnapshot(mcpServer).modeActive;
  const { t } = useTranslation("editor");
  const [models, setModels] = useState<readonly ResolvedChatModel[]>([]);
  const [lightboxAttachment, setLightboxAttachment] = useState<ChatAttachmentRef | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarAnimating, setSidebarAnimating] = useState(false);
  const sidebarPanelRef = useRef<PanelImperativeHandle | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [panelWidth, setPanelWidth] = useState<number | null>(null);
  const overlaySidebar = panelWidth !== null && panelWidth < PROJECT_CHAT_SIDEBAR_OVERLAY_BELOW_WIDTH;
  const inlineShown = sidebarOpen && !overlaySidebar;
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [drawerEntered, setDrawerEntered] = useState(false);
  const drawerMounted = overlaySidebar && drawerVisible;

  useEffect(() => {
    if (!overlaySidebar) {
      setDrawerVisible(false);
      setDrawerEntered(false);

      return;
    }

    if (sidebarOpen) {
      setDrawerVisible(true);
      // Enter after two frames so the off-screen start state paints; a single frame coalesces into no motion.
      let second = 0;

      const first = window.requestAnimationFrame(() => {
        second = window.requestAnimationFrame(() => setDrawerEntered(true));
      });

      return () => {
        window.cancelAnimationFrame(first);
        window.cancelAnimationFrame(second);
      };
    }

    setDrawerEntered(false);
    const timer = window.setTimeout(() => setDrawerVisible(false), PROJECT_CHAT_DRAWER_TRANSITION_MS);

    return () => window.clearTimeout(timer);
  }, [overlaySidebar, sidebarOpen]);

  const changeSidebarOpen = useCallback((open: boolean): void => {
    setSidebarAnimating(true);
    setSidebarOpen(open);
  }, []);

  useEffect(() => {
    const element = containerRef.current;

    if (element === null || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry === undefined) {
        return;
      }

      const next = Math.round(entry.contentRect.width);
      setPanelWidth((current) => current === next ? current : next);
    });

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!overlaySidebar || !sidebarOpen) {
      return;
    }

    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (!event.defaultPrevented && event.key === "Escape") {
        changeSidebarOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [overlaySidebar, sidebarOpen, changeSidebarOpen]);

  useEffect(() => {
    if (!sidebarAnimating) {
      return;
    }

    const timer = window.setTimeout(() => setSidebarAnimating(false), 180);

    return () => window.clearTimeout(timer);
  }, [sidebarAnimating]);

  useEffect(() => {
    const panel = sidebarPanelRef.current;

    if (panel === null) {
      return;
    }

    // Keep the panel mounted: remounting it races the group's panel registration and crashes in expand().
    if (inlineShown) {
      panel.expand();
    } else {
      panel.collapse();
    }
  }, [inlineShown]);

  useEffect(() => {
    let disposed = false;

    const load = (): void => {
      void PiChatModelLister.list(providerRegistry).then((list) => {
        if (!disposed) {
          setModels(list);
        }
      });
    };

    load();
    const unsubscribe = providerRegistry.subscribe(load);

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [providerRegistry]);

  useEffect(() => {
    runner.switchContext(null);
  }, [runner, scopeKey]);

  const labelForEffort = useCallback((effort: ReasoningEffort): string => t(`chat.reasoning${effort.charAt(0).toUpperCase()}${effort.slice(1)}`), [t]);
  const modelOptions = useMemo(() => ProjectChatModelOptionsMapper.toOptions(models, labelForEffort), [labelForEffort, models]);
  const defaultTitlePrefix = t("chat.defaultTitle");
  const focusRef = useRef<TurnContextFocus | null>(properties.focus ?? null);
  focusRef.current = properties.focus ?? null;
  const getFocus = useCallback((): TurnContextFocus | null => focusRef.current, []);

  const runtime = useScopedChatRuntime({
    store,
    scope,
    defaultTitlePrefix,
    projectName: properties.projectName,
    runner,
    focus: getFocus,
    ...(properties.attachmentFiles === undefined ? {} : { files: properties.attachmentFiles }),
  });

  const agentConfigured = models.length > 0;

  return (
    <AssistantRuntimeProvider runtime={runtime} key={scopeKey}>
      <ProjectChatRuntimeBridge
        {...(onRegisterStop === undefined ? {} : { onRegisterStop })}
        {...(onRegisterAttachmentDrop === undefined ? {} : { onRegisterAttachmentDrop })}
        {...(onRegisterQuickAsk === undefined ? {} : { onRegisterQuickAsk })}
        {...(onRegisterMention === undefined ? {} : { onRegisterMention })}
        {...(restoredChatToken === undefined ? {} : { restoredChatToken })}
        {...(onActiveChatChange === undefined ? {} : { onActiveChatChange })}
      />
      {mcpModeActive && <McpServerPanel controller={mcpServer} onAudition={onAudition} onUndo={onUndo} onOpenSettings={onOpenMcpSettings} />}
      <div ref={containerRef} className={mcpModeActive ? "hidden" : "relative flex h-full min-h-0"} data-testid="pack-chat-panel">
        <ResizablePanelGroup
          className={`min-h-0 ${sidebarAnimating ? "[&>[data-panel]]:transition-[flex-grow,flex-basis] [&>[data-panel]]:duration-150 [&>[data-panel]]:ease-out" : ""}`}
          disabled={!inlineShown}
          id="pack-chat"
          orientation="horizontal"
          resizeTargetMinimumSize={{ coarse: 28, fine: 18 }}
        >
          <ResizablePanel
            collapsedSize={0}
            collapsible
            defaultSize={PROJECT_CHAT_PANEL_SIZES.sidebarDefault}
            groupResizeBehavior="preserve-pixel-size"
            id="chat-sidebar"
            maxSize={PROJECT_CHAT_PANEL_SIZES.sidebarMax}
            minSize={PROJECT_CHAT_PANEL_SIZES.sidebarMin}
            panelRef={sidebarPanelRef}
            onResize={(size) => {
              if (size.inPixels > 0 && !inlineShown) {
                sidebarPanelRef.current?.collapse();
              }
            }}
          >
            <div className="contents" data-testid="chat-sidebar-inline" {...(overlaySidebar ? { inert: true, "aria-hidden": true } : {})}>
              <AssistantChatThreadSidebar />
            </div>
          </ResizablePanel>
          {!overlaySidebar && sidebarOpen && <ResizableHandle aria-label={t("layout.chatSidebarSeparator")} />}
          <ResizablePanel id="chat-thread" minSize={PROJECT_CHAT_PANEL_SIZES.threadMin}>
            <div className="flex h-full min-h-0 min-w-0 flex-col">
              <ProjectChatHeader
                sidebarOpen={sidebarOpen}
                onSidebarOpenChange={changeSidebarOpen}
                onOpenAiSettings={onOpenAiSettings}
                onOpenArchivedChats={onOpenArchivedChats}
                onEnterMcpMode={() => mcpServer.setModeActive(true)}
              />
              {!agentConfigured && (
                <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-xs" role="status" data-testid="chat-agent-unconfigured">
                  <p className="text-muted-foreground">{t("chat.agentNotConfigured")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={onOpenAiSettings} className="h-auto py-0.5">
                    {t("chat.openAgentSettings")}
                  </Button>
                </div>
              )}
              <AssistantChatTranscript
                onAudition={onAudition}
                onAuditionAfter={onAuditionAfter}
                onAuditionBefore={onAuditionBefore}
                onLoopRange={onLoopRange}
                onOpenImage={setLightboxAttachment}
                onUndo={onUndo}
                composer={
                  <ProjectChatComposerSlot
                    scope={scope}
                    store={store}
                    models={models}
                    modelOptions={modelOptions}
                    mentionItems={properties.mentionItems}
                    focusChips={properties.focusChips ?? []}
                    {...(properties.onRemoveFocusChip === undefined ? {} : { onRemoveFocusChip: properties.onRemoveFocusChip })}
                    readClipboardImage={readClipboardImage}
                    pickChatAttachments={pickChatAttachments}
                    {...(properties.inquiries === undefined ? {} : { inquiries: properties.inquiries })}
                    auditionSession={properties.auditionSession ?? null}
                  />
                }
              />
              <ProjectChatLiveRegion />
              <ImageLightbox attachment={lightboxAttachment} onClose={() => setLightboxAttachment(null)} />
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
        {drawerMounted && (
          <>
            <button
              type="button"
              aria-label={t("chat.hideChatHistory")}
              onClick={() => changeSidebarOpen(false)}
              tabIndex={drawerEntered ? 0 : -1}
              className={`absolute inset-0 z-20 cursor-default bg-black/30 transition-opacity duration-200 ${drawerEntered ? "opacity-100" : "pointer-events-none opacity-0"}`}
              data-testid="chat-sidebar-backdrop"
            />
            <div
              inert={!drawerEntered}
              className={`absolute inset-y-0 left-0 z-30 flex w-72 max-w-[85%] flex-col border-r bg-background shadow-xl transition-transform duration-200 ease-out ${
                drawerEntered ? "translate-x-0" : "-translate-x-full"
              }`}
              data-testid="chat-sidebar-drawer"
            >
              <AssistantChatThreadSidebar />
            </div>
          </>
        )}
      </div>
    </AssistantRuntimeProvider>
  );
}

function ProjectChatHeader(properties: {
  readonly sidebarOpen: boolean;
  readonly onSidebarOpenChange: (open: boolean) => void;
  readonly onOpenAiSettings: () => void;
  readonly onOpenArchivedChats: () => void;
  readonly onEnterMcpMode: () => void;
})
{
  const { t } = useTranslation("editor");
  const aui = useAui();
  const title = useAuiState((state) => state.threadListItem.title) ?? t("chat.newChat");
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (document.activeElement !== inputRef.current) {
      setDraft(title);
    }
  }, [title]);

  const commitRename = (): void => {
    const next = draft.trim();

    if (next.length > 0 && next !== title) {
      void aui.threadListItem.rename(next);

      return;
    }

    setDraft(title);
  };

  const onRenameKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    event.stopPropagation();

    if (event.key === "Enter") {
      event.preventDefault();
      inputRef.current?.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setDraft(title);
      inputRef.current?.blur();
    }
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn("h-7 w-7 p-0", properties.sidebarOpen && "bg-accent text-accent-foreground")}
        aria-label={properties.sidebarOpen ? t("chat.hideChatHistory") : t("chat.showChatHistory")}
        aria-pressed={properties.sidebarOpen}
        title={properties.sidebarOpen ? t("chat.hideChatHistory") : t("chat.showChatHistory")}
        onClick={() => properties.onSidebarOpenChange(!properties.sidebarOpen)}
      >
        <MessagesSquare aria-hidden="true" className="h-4 w-4" />
      </Button>
      <input
        ref={inputRef}
        value={draft}
        aria-label={t("chat.rename")}
        title={t("chat.rename")}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commitRename}
        onKeyDown={onRenameKeyDown}
        className="min-w-0 flex-1 truncate rounded-sm bg-transparent text-sm font-medium outline-none focus-visible:bg-accent/40"
      />
      <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label={t("chat.newChat")} title={t("chat.newChat")} data-testid="chat-header-new-chat" asChild>
        <ThreadListPrimitive.New>
          <SquarePen aria-hidden="true" className="h-4 w-4" />
        </ThreadListPrimitive.New>
      </Button>
      <McpModeToggleButton active={false} onToggle={properties.onEnterMcpMode} />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t("chat.archivedChats")}
        title={t("chat.archivedChats")}
        onClick={properties.onOpenArchivedChats}
        className="h-7 w-7 p-0"
        data-testid="chat-archived-button"
      >
        <Archive aria-hidden="true" className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t("chat.aiSettings")}
        title={t("chat.aiSettings")}
        onClick={properties.onOpenAiSettings}
        className="h-7 w-7 p-0"
      >
        <Settings2 aria-hidden="true" className="h-4 w-4" />
      </Button>
    </header>
  );
}

function ProjectChatComposerSlot(properties: {
  readonly scope: ChatScope;
  readonly store: ScopedChatStore;
  readonly models: readonly ResolvedChatModel[];
  readonly modelOptions: readonly ModelOption[];
  readonly mentionItems: readonly MentionItem[];
  readonly focusChips: readonly ChatFocusChip[];
  readonly onRemoveFocusChip?: (chip: ChatFocusChip) => void;
  readonly readClipboardImage?: () => Promise<ClipboardImage | null>;
  readonly pickChatAttachments?: () => Promise<readonly File[] | null>;
  readonly inquiries?: AgentInquiries;
  readonly auditionSession: Pick<PlaybackSession, "previewPlan" | "endPreview"> | null;
})
{
  const { scope, store, models, modelOptions, mentionItems, focusChips, onRemoveFocusChip, readClipboardImage, pickChatAttachments, inquiries, auditionSession } = properties;
  const modelName = useAuiState((state) => state.modelContext.modelName);
  const selected = modelName === undefined ? null : models.find((model) => `${model.profileId}${PROJECT_CHAT_MODEL_ID_SEPARATOR}${model.modelId}` === modelName) ?? null;
  const decision = selected === null ? null : CapabilityPolicy.evaluateImageInput(selected.record);
  const unsupported = decision !== null && !decision.allowed && !decision.requiresVerification;

  // Stable identities: inline closures re-run the composer's restore load while a pick's save is in flight.
  const loadChatSelection = useCallback(async (chatId: string) => {
    const session = await store.getSession(scope, chatId);

    if (session === null) {
      return null;
    }

    return { profileId: session.profileId, modelId: session.modelId, reasoningEffort: session.reasoningEffort };
  }, [scope, store]);

  const saveChatSelection = useCallback((chatId: string, update: ChatSelectionUpdate) => {
    void store.setChatSelection(scope, chatId, update);
  }, [scope, store]);

  const saveChatReasoningEffort = useCallback((chatId: string, effort: ReasoningEffort | null) => {
    void store.setChatReasoningEffort(scope, chatId, effort);
  }, [scope, store]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col">
      {inquiries !== undefined && <AgentInquiryPanel inquiries={inquiries} session={auditionSession} />}
      <ChatFocusChips chips={focusChips} {...(onRemoveFocusChip === undefined ? {} : { onRemove: onRemoveFocusChip })} />
      <AssistantChatComposer
        loadChatSelection={loadChatSelection}
        saveChatSelection={saveChatSelection}
        saveChatReasoningEffort={saveChatReasoningEffort}
        models={models}
        modelOptions={modelOptions}
        imagesEnabled={!unsupported}
        imageBlockedNo={unsupported}
        readClipboardImage={readClipboardImage ?? (() => Promise.resolve(null))}
        pickChatAttachments={pickChatAttachments}
        {...(mentionItems.length === 0 ? {} : { mentionItems })}
      />
    </div>
  );
}
