import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import type { McpServerCallContext } from "@/Application/McpServer/Interfaces/McpServerCallContext";
import { McpServerInstructionsBuilder } from "@/Application/McpServer/Models/McpServerInstructionsBuilder";
import { McpServerToolService } from "@/Application/McpServer/Models/McpServerToolService";
import type { McpServerHostRequest } from "@/Application/Ports/Types/McpServerHostRequest";
import { DEFAULT_MCP_SERVER_PREFERENCE } from "@/Application/Preferences/Config/McpServerPreferenceConfig";
import type { McpServerPreference } from "@/Application/Preferences/Interfaces/McpServerPreference";

import type { McpServerControllerDependencies } from "../Interfaces/McpServerControllerDependencies";
import type { McpServerControllerSnapshot } from "../Interfaces/McpServerControllerSnapshot";
import { McpServerActivityLog } from "./McpServerActivityLog";
import { McpServerInstructionsSync } from "./McpServerInstructionsSync";

export class McpServerController
{
  readonly log = new McpServerActivityLog();
  private readonly dependencies: McpServerControllerDependencies;
  private readonly tools: McpServerToolService;
  private readonly listeners = new Set<() => void>();
  private readonly instructionsSync: McpServerInstructionsSync;
  private state: McpServerControllerSnapshot = {
    settings: DEFAULT_MCP_SERVER_PREFERENCE,
    status: { state: "stopped" },
    busy: false,
    error: null,
    modeActive: false,
  };

  private unlisten: (() => void) | null = null;
  private unwatchProject: (() => void) | null = null;
  private projectId: string | null = null;
  // Bumped by every attach/detach so a late `initialize` never re-attaches a detached controller.
  private attachment = 0;

  constructor(dependencies: McpServerControllerDependencies)
  {
    this.dependencies = dependencies;
    this.instructionsSync = new McpServerInstructionsSync(dependencies.host);

    this.tools = new McpServerToolService({
      resolveToolSet: () => dependencies.toolSets.resolve(),
      onEvent: (event, call) => this.onToolEvent(event, call),
      isToolEnabled: (name) => !this.disabledTools().has(name),
      ...(dependencies.editLock === undefined ? {} : { editLock: dependencies.editLock }),
    });
  }

  snapshot(): McpServerControllerSnapshot
  {
    return this.state;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  async initialize(): Promise<void>
  {
    const attachment = ++this.attachment;
    const unlisten = await this.dependencies.host.listenForMcpServerRequests((request) => void this.answer(request));

    if (attachment !== this.attachment) {
      unlisten();

      return;
    }

    this.unlisten = unlisten;
    this.watchProject();

    const [settings, status, panel] = await Promise.all([
      this.dependencies.preferences.getMcpServer(),
      this.dependencies.host.getMcpServerStatus(),
      this.dependencies.preferences.getAssistantPanel(),
    ]);

    this.update({ settings, status, modeActive: panel.mcpMode });

    if (settings.autoStart && status.state === "stopped") {
      await this.start();
    }
  }

  dispose(): void
  {
    this.attachment += 1;
    this.unlisten?.();
    this.unlisten = null;
    this.unwatchProject?.();
    this.unwatchProject = null;
  }

  async start(): Promise<void>
  {
    await this.run(async () => {
      const { exposure, port } = this.state.settings;
      const instructions = await this.instructions();
      const status = await this.dependencies.host.startMcpServer({ exposure, port, instructions });

      this.instructionsSync.started(instructions);
      this.update({ status });
    });
  }

  async refreshInstructions(): Promise<void>
  {
    await this.instructionsSync.refresh(this.state.status.state === "running", await this.instructions());
  }

  async stop(): Promise<void>
  {
    await this.run(async () => {
      this.update({ status: await this.dependencies.host.stopMcpServer() });
    });
  }

  async updateSettings(patch: Partial<McpServerPreference>): Promise<void>
  {
    const previous = this.state.settings;
    const settings = { ...previous, ...patch };
    this.update({ settings });
    await this.dependencies.preferences.setMcpServer(settings);

    const addressChanged = settings.exposure !== previous.exposure || settings.port !== previous.port;

    if (addressChanged && this.state.status.state === "running") {
      await this.start();
    }
  }

  async setToolsEnabled(names: readonly string[], enabled: boolean): Promise<void>
  {
    const disabled = this.disabledTools();

    for (const name of names) {
      if (enabled) {
        disabled.delete(name);
      } else {
        disabled.add(name);
      }
    }

    await this.setDisabledTools([...disabled]);
  }

  async setDisabledTools(names: readonly string[]): Promise<void>
  {
    await this.updateSettings({ disabledTools: [...names].sort() });
  }

  disabledTools(): Set<string>
  {
    return new Set(this.state.settings.disabledTools ?? []);
  }

  setModeActive(modeActive: boolean): void
  {
    this.update({ modeActive });
    void this.dependencies.preferences.updateAssistantPanel({ mcpMode: modeActive }).catch(() => undefined);
  }

  private async answer(request: McpServerHostRequest): Promise<void>
  {
    const reply = await this.tools.handle(request);

    if (reply === null) {
      return;
    }

    try {
      await this.dependencies.host.respondToMcpServer(request.requestId, reply);
    } catch (error) {
      console.warn("[nodaw] MCP reply failed", error);
    }

    await this.refreshInstructions();
  }

  private watchProject(): void
  {
    const projectFiles = this.dependencies.projectFiles;

    if (projectFiles === undefined) {
      return;
    }

    this.projectId = projectFiles.current()?.id ?? null;

    this.unwatchProject = projectFiles.subscribe(() => {
      const projectId = projectFiles.current()?.id ?? null;

      if (projectId !== this.projectId) {
        this.projectId = projectId;
        this.tools.cancelAllCalls();
      }
    });
  }

  private async instructions(): Promise<string>
  {
    const fileActions = await (this.dependencies.fileActionsEnabled?.() ?? Promise.resolve(true)).catch(() => true);

    return McpServerInstructionsBuilder.build(fileActions);
  }

  private onToolEvent(event: NoDawAgentEvent, call: McpServerCallContext): void
  {
    this.log.record(event, call);
  }

  private async run(action: () => Promise<void>): Promise<void>
  {
    this.update({ busy: true, error: null });

    try {
      await action();
    } catch (error) {
      this.update({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      this.update({ busy: false });
    }
  }

  private update(patch: Partial<McpServerControllerSnapshot>): void
  {
    this.state = { ...this.state, ...patch };

    for (const listener of this.listeners) {
      listener();
    }
  }
}
