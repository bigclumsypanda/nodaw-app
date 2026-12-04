import type { AssistantStudioPort } from "@/Application/Ports/Interfaces/AssistantStudioPort";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";

import { ASSISTANT_ACTIVITY_SHOWN } from "../Config/AssistantFilesConfig";
import type { AssistantSettingsState } from "../Interfaces/AssistantSettingsState";
import type { AssistantActivityLog } from "./AssistantActivityLog";

export class AssistantSettings
{
  private state: AssistantSettingsState = { loaded: false, enabled: true, locations: null, activity: [], error: null };
  private readonly listeners = new Set<() => void>();
  private readonly port: AssistantStudioPort;
  private readonly preferences: PreferencesService;
  private readonly activity: AssistantActivityLog;
  private readonly projectId: string | null;

  constructor(dependencies: { readonly port: AssistantStudioPort; readonly preferences: PreferencesService; readonly activity: AssistantActivityLog; readonly projectId: string | null })
  {
    this.port = dependencies.port;
    this.preferences = dependencies.preferences;
    this.activity = dependencies.activity;
    this.projectId = dependencies.projectId;
  }

  snapshot(): AssistantSettingsState
  {
    return this.state;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async load(): Promise<() => void>
  {
    await this.run(async () => {
      const [locations, preference] = await Promise.all([this.port.assistantLocations(), this.preferences.getAssistantFiles()]);

      this.update({ loaded: true, enabled: preference.enabled, locations });
      await this.readActivity();
    });

    return this.activity.subscribe((projectId) => {
      if (projectId === this.projectId) {
        void this.readActivity();
      }
    });
  }

  async setEnabled(enabled: boolean): Promise<void>
  {
    this.update({ enabled });
    await this.run(() => this.preferences.setAssistantFiles({ enabled }));
  }

  private async readActivity(): Promise<void>
  {
    const activity = this.projectId === null ? [] : await this.activity.list(this.projectId, ASSISTANT_ACTIVITY_SHOWN);

    this.update({ activity });
  }

  private async run(action: () => Promise<unknown>): Promise<void>
  {
    try {
      this.update({ error: null });
      await action();
    } catch (error) {
      this.update({ error: error instanceof Error ? error.message : String(error) });
    }
  }

  private update(patch: Partial<AssistantSettingsState>): void
  {
    this.state = { ...this.state, ...patch };

    for (const listener of this.listeners) {
      listener();
    }
  }
}
