// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { ProjectEditLock } from "@/Application/Projects/ProjectFiles/Models/ProjectEditLock";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { AgentScoreChange } from "@/Application/Projects/ProjectFiles/Types/AgentScoreChange";
import { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { PreferencesProvider } from "@/Views/Providers/Preferences/preferences-provider";
import { TipsProvider } from "@/Views/Providers/Tips/TipsProvider";

function laidOut(element: HTMLElement | null): void
{
  if (element === null) {
    return;
  }

  const rect = { x: 10, y: 10, left: 10, top: 10, right: 110, bottom: 40, width: 100, height: 30, toJSON: () => ({}) };
  element.getBoundingClientRect = () => rect;
  element.getClientRects = () => [rect] as unknown as DOMRectList;
}

function Board()
{
  return (
    <>
      <button ref={laidOut} data-tip-anchor="track-sound" data-tip-key="bass" type="button">Bass sound</button>
      <div ref={laidOut} data-tip-target="sound-browser" data-testid="sound-browser" />
    </>
  );
}

async function preferencesStore(): Promise<PreferencesService>
{
  const persistence = DatabaseServiceFactory.create(new MockNativeBridge());
  await persistence.init();

  return PreferencesServiceFactory.create(persistence.preferences);
}

async function studio(store?: PreferencesService): Promise<{
  readonly preferences: PreferencesService;
  readonly agentTurn: (commands: readonly ScoreCommand[]) => void;
  readonly openSettings: () => void;
  readonly end: () => void;
}>
{
  const preferences = store ?? await preferencesStore();
  const editLock = new ProjectEditLock();
  const commits = new Set<(change: AgentScoreChange) => void>();
  const files = { editLock, scores: { watchAgentCommits: (listener: (change: AgentScoreChange) => void) => (commits.add(listener), () => commits.delete(listener)) } };
  const openSettings = vi.fn();

  const { unmount } = render(
    <PreferencesProvider preferences={preferences}>
      <TipsProvider active files={files as unknown as ProjectFileService} focused={false} soundEffects={new SoundEffectLibrary(null, null)} onOpenSettings={openSettings}>
        <Board />
      </TipsProvider>
    </PreferencesProvider>,
  );

  const agentTurn = (commands: readonly ScoreCommand[]): void => {
    const release = editLock.acquire("agent");

    for (const listener of commits) {
      listener({ kind: "commands", commands });
    }

    release();
  };

  await settle(0);

  return { preferences, agentTurn, openSettings, end: unmount };
}

async function settle(ms: number): Promise<void>
{
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("TipsProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("points at the track the assistant gave a sound once the turn is over, and a click on it marks where it led", async () => {
    const { preferences, agentTurn } = await studio();

    agentTurn([{ kind: "setTrack", track: "bass", sound: "gm/bass" }]);
    await settle(2500);

    expect(screen.getByTestId("tip-trackSound")).toBeInTheDocument();
    expect(screen.getByTestId("tip-step")).toHaveTextContent("Click the instrument's name");
    const anchor = screen.getByRole("button", { name: "Bass sound" });
    expect(anchor).toHaveAttribute("data-tip-pulse");

    fireEvent.click(anchor);
    await settle(0);

    expect(screen.queryByTestId("tip-trackSound")).toBeNull();
    expect(anchor).not.toHaveAttribute("data-tip-pulse");
    expect(screen.getByTestId("sound-browser")).toHaveAttribute("data-tip-highlight");
    const stored = await preferences.getTips();
    expect(stored.followed).toEqual(["trackSound"]);
    expect(stored.shown).toEqual({ trackSound: 1 });
    expect(stored.turns).toBe(1);
  });

  it("lets OK or the gear bring a tip back another session, and Don't show again keeps it away", async () => {
    const first = await studio();
    first.agentTurn([{ kind: "setTrack", track: "bass", sound: "gm/bass" }]);
    await settle(2500);
    fireEvent.click(screen.getByTestId("tip-settings"));
    await settle(0);

    expect(first.openSettings).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("tip-trackSound")).toBeNull();
    first.end();

    const second = await studio(first.preferences);
    second.agentTurn([{ kind: "setTrack", track: "bass", sound: "gm/bass" }]);
    await settle(2500);
    fireEvent.click(screen.getByTestId("tip-hide"));
    await settle(0);

    expect(screen.queryByTestId("tip-trackSound")).toBeNull();
    expect((await first.preferences.getTips()).hidden).toEqual(["trackSound"]);
    second.end();

    const third = await studio(first.preferences);
    third.agentTurn([{ kind: "setTrack", track: "bass", sound: "gm/bass" }]);
    await settle(2500);

    expect(screen.queryByTestId("tip-trackSound")).toBeNull();
  });
});
