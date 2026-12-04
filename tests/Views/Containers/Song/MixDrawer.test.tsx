import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { MixDrawer } from "@/Views/Containers/Song/MixDrawer";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import { EditLockContext } from "@/Views/Providers/EditLock/edit-lock-context";
import { autoMasterReportFixture } from "@test/Fakes/AutoMasterReportFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seededService(score = EXAMPLE_SCORE): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Mix");
  service.update(SongScores.with(service, score), "seed", "test");

  return service;
}

function compiledPlan(score: string): RenderPlan
{
  const parsed = ScoreParser.parse({ text: score });

  return RenderPlanCompiler.compile({ score: parsed, performed: ExpansionEngine.expand(parsed), dependencies: [] }).plan;
}

function frozenScore(): string
{
  const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "freezeClip", address: { track: "drums", section: "A", occurrence: null, variant: null } }]);

  if (!result.ok) {
    throw new Error(result.error);
  }

  return result.text;
}

function Harness({ service, track, plan, automix, tracks, onSelectTrack, focus }: {
  readonly service: ProjectFileService;
  readonly focus?: SongEffectsFocus;
  readonly track: string;
  readonly plan: RenderPlan | null;
  readonly automix?: AutoMixReport | null;
  readonly tracks?: readonly string[];
  readonly onSelectTrack?: (track: string) => void;
})
{
  const [score, setScore] = useState(service.activeSong().score);
  const [effectsFocus] = useState(() => focus ?? new SongEffectsFocus());

  useEffect(() => service.subscribe(() => setScore(service.activeSong().score)), [service]);

  return (
    <MixDrawer
      automix={automix ?? null}
      effectsFocus={effectsFocus}
      telemetry={new PlaybackTelemetryStore()}
      plan={plan}
      projectFiles={service}
      score={score}
      track={track}
      tracks={tracks ?? [track]}
      {...(onSelectTrack === undefined ? {} : { onSelectTrack })}
    />
  );
}

describe("MixDrawer", () => {
  it("writes one setMacro per slider commit and Undo restores the value", () => {
    const service = seededService();
    const before = service.activeSong().score;
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness plan={null} service={service} track="pad" />);

    fireEvent.keyDown(screen.getByRole("slider", { name: "pad.brightness" }), { key: "ArrowRight" });

    expect(spy).toHaveBeenCalledTimes(1);

    const commands = spy.mock.calls[0]?.[0] ?? [];

    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ kind: "setMacro", track: "pad", name: "brightness", target: "sound.cutoff", range: "0.2..0.9", curve: "exp" });
    expect(service.activeSong().score).not.toBe(before);

    act(() => service.undo());

    expect(service.activeSong().score).toBe(before);
  });

  it("writes setMix for the fader and pan", () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness plan={null} service={service} track="bass" />);

    fireEvent.keyDown(screen.getByRole("slider", { name: "bass level" }), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider", { name: "bass pan" }), { key: "ArrowRight" });

    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setMix", track: "bass", params: { level: 3.1 } }]);
    expect(spy.mock.calls[1]?.[0]).toEqual([{ kind: "setMix", track: "bass", params: { pan: 0.01 } }]);
  });

  it("keeps only the faders live while the edit lock holds", () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(
      <EditLockContext.Provider value={{ locked: true, playback: true, agent: false }}>
        <Harness plan={null} service={service} track="pad" tracks={["pad", "bass"]} />
      </EditLockContext.Provider>,
    );

    fireEvent.keyDown(screen.getByRole("slider", { name: "bass pan" }), { key: "ArrowRight" });
    fireEvent.keyDown(screen.getByRole("slider", { name: "pad.brightness" }), { key: "ArrowRight" });
    fireEvent.keyDown(screen.getByRole("slider", { name: "bass level" }), { key: "ArrowUp" });

    expect(spy.mock.calls.map((call) => call[0])).toEqual([[{ kind: "setMix", track: "bass", params: { level: 3.1 } }]]);
    expect(screen.getByTestId("mix-master-target")).toBeDisabled();
    expect(screen.getByTestId("mix-master-automix")).toBeDisabled();

    act(() => service.undo());
    expect(screen.getByRole("slider", { name: "bass level" })).toHaveAttribute("aria-valuetext", "3.0 dB");
  });

  it("writes setMaster when the loudness target changes", async () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness plan={null} service={service} track="pad" />);

    fireEvent.click(screen.getByTestId("mix-master-target"));
    fireEvent.click(await screen.findByRole("option", { name: "EBU R128 · −23 LUFS" }));

    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setMaster", params: { target: "ebu" } }]);
    expect(service.activeSong().score).toContain("target=ebu");
  });

  it("writes setMaster when the reverb space changes", async () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness plan={null} service={service} track="pad" />);

    fireEvent.click(screen.getByTestId("mix-reverb-trigger"));
    fireEvent.click(await screen.findByTestId("mix-reverb-space"));
    fireEvent.click(await screen.findByRole("option", { name: "Hall · ~2.5 s" }));

    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setMaster", params: { reverb: "hall" } }]);
    expect(service.activeSong().score).toContain("reverb=hall");
    expect(screen.getByTestId("mix-reverb-trigger").textContent).toContain("hall");
  });

  it("edits the room bus space and decay next to the long tail", async () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness plan={null} service={service} track="pad" />);

    fireEvent.click(screen.getByTestId("mix-reverb-trigger"));
    fireEvent.click(await screen.findByTestId("mix-room-bus-space"));
    fireEvent.click(await screen.findByRole("option", { name: "Studio · ~1 s" }));
    fireEvent.keyDown(screen.getByRole("slider", { name: "Room decay" }), { key: "ArrowRight" });

    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setMaster", params: { "room.reverb": "studio" } }]);
    expect(spy.mock.calls[1]?.[0]).toEqual([{ kind: "setMaster", params: { "room.room": "0.55" } }]);
    expect(service.activeSong().score).toContain("room.reverb=studio room.room=0.55");
    expect(screen.getByTestId("mix-reverb-trigger").textContent).toBe("plate-dark");

    act(() => {
      service.applyScoreTransaction([{ kind: "setMix", track: "pad", params: { room: 0.3 } }], { source: "user" });
    });

    expect(screen.getByTestId("mix-reverb-trigger").textContent).toBe("plate-dark + studio");
    expect(screen.getByRole("slider", { name: "Long tail decay" })).toBeInTheDocument();
  });

  it("marks an inactive macro on the strip and explains why", async () => {
    render(<Harness plan={null} service={seededService(frozenScore())} track="drums" />);

    expect(screen.getByTestId("mix-control-drums.energy").getAttribute("data-inactive")).toBe("true");

    const badge = screen.getByTestId("mix-control-drums.energy-inactive");

    expect(badge.textContent).toBe("Inactive");

    fireEvent.pointerMove(badge);
    expect(await screen.findByTestId("mix-control-drums.energy-inactive-hint")).toHaveTextContent("Macros of a pattern clip stay on while the track keeps a pattern clip.");
  });

  it("writes the semantic track controls from the Advanced popover (texture and sound shaping)", () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness plan={null} service={service} track="lead" />);

    fireEvent.click(screen.getByTestId("mix-advanced-trigger"));
    fireEvent.keyDown(screen.getByRole("slider", { name: "Texture" }), { key: "ArrowRight" });

    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setMix", track: "lead", params: { texture: 0.01 } }]);
    expect(within(screen.getByTestId("mix-character")).getAllByRole("slider")).toHaveLength(11);

    fireEvent.keyDown(screen.getByRole("slider", { name: "Filter" }), { key: "ArrowRight" });

    expect(spy.mock.calls[1]?.[0]).toEqual([{ kind: "setMix", track: "lead", params: { filter: 0.01 } }]);
  });

  it("picks the stutter's step and kind next to its slider", async () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness plan={null} service={service} track="lead" />);

    fireEvent.click(screen.getByTestId("mix-advanced-trigger"));
    fireEvent.click(screen.getByRole("combobox", { name: "Stutter step" }));
    fireEvent.click(await screen.findByRole("option", { name: "1/8" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Stutter kind" }));
    fireEvent.click(await screen.findByRole("option", { name: "Repeat" }));

    expect(spy.mock.calls.map((call) => call[0])).toEqual([
      [{ kind: "setMix", track: "lead", params: { "stutter.rate": "1/8" } }],
      [{ kind: "setMix", track: "lead", params: { "stutter.mode": "repeat" } }],
    ]);

    expect(service.activeSong().score).toMatch(/mix .*lead .*stutter\.rate=1\/8 stutter\.mode=repeat/u);
  });

  it("marks the sliders an auto lane drives, with the sections it runs in", async () => {
    const text = `${EXAMPLE_SCORE}\nauto lead.filter A 0.2 -> 0.8\nauto lead.filter B 0.8 -> 0.2\nauto lead.level B -2 -> 0\nauto lead.space A 0 -> 1`;

    render(<Harness plan={null} service={seededService(text)} track="lead" />);

    expect(screen.getByTestId("mix-automated-level-lead")).toHaveTextContent("Auto");
    expect(screen.queryByTestId("mix-automated-pan-lead")).not.toBeInTheDocument();
    expect(screen.getByTestId("mix-control-lead.space-automated")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mix-advanced-trigger"));

    const filter = screen.getByTestId("mix-automated-filter");

    expect(screen.queryByTestId("mix-automated-gate")).not.toBeInTheDocument();
    fireEvent.pointerMove(filter);
    expect(await screen.findByTestId("mix-automated-filter-hint")).toHaveTextContent("Automated in A, B");
  });

  it("writes the short room send from the strip's Room slider", () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness plan={null} service={service} track="lead" />);
    fireEvent.keyDown(within(screen.getByTestId("mix-controls-lead")).getByRole("slider", { name: "Room" }), { key: "ArrowRight" });

    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setMix", track: "lead", params: { room: 0.01 } }]);
  });

  it("renders the plan's sends, inserts and the track's automation under Advanced", () => {
    const text = `${EXAMPLE_SCORE}\nauto lead.level A -2 -> 0`;
    const plan = compiledPlan(text);

    const chained = {
      ...plan,
      tracks: plan.tracks.map((track) => (track.id === "lead" ? { ...track, inserts: [{ kind: "delay", params: {} }] } : track)),
    };

    render(<Harness plan={chained} service={seededService(text)} track="lead" />);

    fireEvent.click(screen.getByTestId("mix-advanced-trigger"));

    expect(screen.getByTestId("mix-send-fx").textContent).toContain("-9.1");
    expect(screen.getByTestId("mix-insert-delay").textContent).toContain("delay");
    expect(screen.getByTestId("mix-automation-level-A").textContent).toContain("A · 2 points");
  });

  it("shows the automatic trim on the strip, its decisions under Advanced and writes the switches", async () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    const automix: AutoMixReport = {
      enabled: true,
      profile: "neutral",
      pending: [],
      residualMasking: [],
      master: autoMasterReportFixture(),
      tracks: [{
        track: "pad",
        role: "pad",
        state: "measured",
        stemLufs: -20,
        trimDb: 3.5,
        compressor: { kind: "removed", crestDb: 5 },
        hpfHz: 98,
        tiltDb: 0,
        cuts: [{ hz: 1_600, gainDb: -2, against: "lead" }],
        pan: null,
        optedOut: [],
      }],
    };

    render(<Harness automix={automix} plan={null} service={service} track="pad" />);

    expect(screen.getByTestId("mix-auto-pad").textContent).toBe("auto +3.5 dB");

    fireEvent.click(screen.getByTestId("mix-advanced-trigger"));

    const section = screen.getByTestId("mix-auto");

    expect(section.textContent).toContain("Trim +3.5 dB to the target for pad");
    expect(section.textContent).toContain("Compressor removed (crest 5.0 dB)");
    expect(section.textContent).toContain("-2.0 dB at 1600 Hz under lead");

    fireEvent.click(within(section).getByTestId("mix-auto-cuts-switch"));
    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setMix", track: "pad", params: { autocuts: "off" } }]);

    fireEvent.click(within(section).getByTestId("mix-auto-switch"));
    expect(spy.mock.calls[1]?.[0]).toEqual([{ kind: "setMix", track: "pad", params: { auto: "off" } }]);

    fireEvent.click(screen.getByTestId("mix-master-automix"));
    fireEvent.click(await screen.findByRole("option", { name: "Off · default mix" }));
    expect(spy.mock.calls[2]?.[0]).toEqual([{ kind: "setMaster", params: { automix: "off" } }]);
    expect(service.activeSong().score).toContain("automix=off");
  });

  it("renders one compact strip per track with the selected one highlighted", () => {
    const onSelectTrack = vi.fn();
    const tracks = ["bass", "drums", "pad", "lead"];

    render(<Harness onSelectTrack={onSelectTrack} plan={null} service={seededService()} track="pad" tracks={tracks} />);

    for (const track of tracks) {
      expect(screen.getByTestId(`mix-strip-${track}`)).toBeTruthy();
      expect(screen.getByTestId(`mix-meter-${track}`)).toBeTruthy();
    }

    expect(screen.getByTestId("mix-strip-pad").getAttribute("data-selected")).toBe("true");
    expect(screen.getByTestId("mix-strip-bass").getAttribute("data-selected")).toBeNull();
    expect(screen.getByTestId("mix-strips").className).toContain("overflow-x-auto");

    expect(within(screen.getByTestId("mix-controls-pad")).getAllByRole("slider")).toHaveLength(3);

    fireEvent.click(screen.getByTestId("mix-strip-select-bass"));
    expect(onSelectTrack).toHaveBeenCalledWith("bass");
  });

  it("shows a track's or a bus's chain in the drawer's Effects tab from its FX button", () => {
    const service = seededService();
    const focus = new SongEffectsFocus();

    render(<Harness focus={focus} plan={null} service={service} track="bass" tracks={["pad", "bass"]} />);

    fireEvent.click(screen.getByTestId("mix-fx-open-bass"));
    expect(focus.state()).toEqual({ target: "bass", slot: 0 });

    act(() => screen.getByTestId("mix-fx-open-bus:drums").click());
    expect(focus.state()).toEqual({ target: "bus:drums", slot: 0 });
    expect(focus.shown()).toBe(2);
    expect(screen.getByTestId("mix-strip-pad")).toBeInTheDocument();
  });
});
