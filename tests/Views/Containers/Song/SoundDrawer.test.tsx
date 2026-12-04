import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { DxParams } from "@/Application/Audio/Types/DxParams";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { GearItem } from "@/Application/Gear/Interfaces/GearItem";
import { GearAssigner } from "@/Application/Gear/Models/GearAssigner";
import { GearLibrary } from "@/Application/Gear/Models/GearLibrary";
import { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import { PluginArticulationEditor } from "@/Application/Plugins/Models/PluginArticulationEditor";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginEditorSessions } from "@/Application/Plugins/Models/PluginEditorSessions";
import { PluginExpressionEditor } from "@/Application/Plugins/Models/PluginExpressionEditor";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginIndexBuilder } from "@/Application/Plugins/Models/PluginIndexBuilder";
import { PluginLibraryCapture } from "@/Application/Plugins/Models/PluginLibraryCapture";
import { PluginManager } from "@/Application/Plugins/Models/PluginManager";
import { PluginParameterEditor } from "@/Application/Plugins/Models/PluginParameterEditor";
import { PluginSoundInspector } from "@/Application/Plugins/Models/PluginSoundInspector";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import { PluginSoundNamer } from "@/Application/Plugins/Models/PluginSoundNamer";
import { PluginSoundSummaries } from "@/Application/Plugins/Models/PluginSoundSummaries";
import { PluginTelemetryStore } from "@/Application/Plugins/Models/PluginTelemetryStore";
import { PluginTrackAssigner } from "@/Application/Plugins/Models/PluginTrackAssigner";
import { PresetFingerprinter } from "@/Application/Plugins/Models/PresetFingerprinter";
import { SfizzSoundImporter } from "@/Application/Plugins/Models/SfizzSoundImporter";
import type { SoundBankPort } from "@/Application/Ports/Interfaces/SoundBankPort";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";
import { SoundDrawer } from "@/Views/Containers/Song/SoundDrawer";
import type { SoundAudition } from "@/Views/Models/Song/Interfaces/SoundAudition";
import { ContentContext } from "@/Views/Providers/Content/content-context";
import { ContentProvider } from "@/Views/Providers/Content/ContentProvider";
import type { ContentLibrary } from "@/Views/Providers/Content/Interfaces/ContentLibrary";
import { GearContext } from "@/Views/Providers/Gear/gear-context";
import { PluginsContext } from "@/Views/Providers/Plugins/plugins-context";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { DxSysexFixture } from "@test/Fakes/DxSysexFixture";
import { FakeGearLibraryPort } from "@test/Fakes/FakeGearLibraryPort";
import { memoryPreferenceRepository } from "@test/Fakes/FakeMcpServerController";
import { FakePluginHost } from "@test/Fakes/FakePluginHost";
import { FakePluginInstall } from "@test/Fakes/FakePluginInstall";
import { gearEntry } from "@test/Fakes/GearEntryFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { PLUGIN_SCORE, TONE_PLUGIN, WARM_TONE } from "@test/PluginFixtures";
import { TONE_SCAN } from "@test/PluginIndexFixtures";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

const RECIPE = "osc sine level=0.8 oct=2 | filter lp cutoff=2400 res=1.1 | gain level=0.85 | env amp a=0.001 d=0.05 s=0 r=0.04 -> amp";
const EDITED = "osc triangle level=0.7 oct=1 | filter lp cutoff=1800 res=1 | gain level=0.8 | env amp a=0.001 d=0.08 s=0 r=0.05 -> amp";

const PATCH_SCORE = `song tempo=100 key=C:major meter=4/4 seed=1 gen=1
form A:4
track pad sound=patch/warm role=pad
patch warm = ${RECIPE}
mix pad level=0
`;

const PROJECT_SOUND_SCORE = `song tempo=100 key=C:major meter=4/4 seed=1 gen=1
form A:4
track lead sound=sfx/blip role=lead
mix lead level=0
`;

function seededService(score = EXAMPLE_SCORE): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Sound");
  service.update(SongScores.with(service, score), "seed", "test");

  return service;
}

function Harness({ service, track, soundBanks, audition }: { readonly service: ProjectFileService; readonly track: string; readonly soundBanks?: SoundBankPort; readonly audition?: SoundAudition })
{
  const [score, setScore] = useState(service.activeSong().score);

  useEffect(() => service.subscribe(() => setScore(service.activeSong().score)), [service]);

  return <SoundDrawer projectFiles={service} score={score} track={track} {...(soundBanks === undefined ? {} : { soundBanks })} {...(audition === undefined ? {} : { audition })} />;
}

function instrumentGain(score: string): number | undefined
{
  const parsed = ScoreParser.parse({ text: score });

  return RenderPlanCompiler.compile({ score: parsed, performed: ExpansionEngine.expand(parsed), dependencies: [] }).plan.tracks.find((track) => track.id === "keys")?.instrument.gainDb;
}

const FM_SCORE = `song tempo=100 key=C:major meter=4/4 seed=1 gen=1
form A:4
track keys sound=fm/tine-keys role=keys
`;

describe("SoundDrawer", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(480);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(320);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lists presets and applies one setTrack per choice; Undo restores it", () => {
    const service = seededService();
    const before = service.activeSong().score;
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness service={service} track="pad" />);

    expect(screen.getByTestId("sound-drawer-current").getAttribute("title")).toBe("synth/warm-pad");
    expect(screen.getByTestId("sound-drawer-current").textContent).toContain("Warm pad");

    fireEvent.change(screen.getByRole("textbox", { name: "Search sounds" }), { target: { value: "kit-808" } });
    fireEvent.click(screen.getByTestId("sound-preset-drum/kit-trap"));

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setTrack", track: "pad", sound: "drum/kit-trap" }]);
    expect(service.activeSong().score).toContain("track pad sound=drum/kit-trap");

    act(() => service.undo());

    expect(service.activeSong().score).toBe(before);
  });

  it("shows the shared audition's tried sound and keeps the chosen one through it", () => {
    const service = seededService();
    const calls: string[] = [];

    const audition: SoundAudition = {
      playing: true,
      listening: true,
      tried: { track: "pad", sound: "drum/kit-trap", loading: false },
      toggleTry: (track, sound) => calls.push(`try:${track}:${sound}`),
      keep: (track, sound) => calls.push(`keep:${track}:${sound}`),
      toggleListen: (track) => calls.push(`listen:${track}`),
      finish: () => calls.push("finish"),
    };

    render(<Harness audition={audition} service={service} track="pad" />);

    fireEvent.change(screen.getByRole("textbox", { name: "Search sounds" }), { target: { value: "kit-808" } });

    expect(screen.getByTestId("sound-try-drum/kit-trap")).toHaveAccessibleName("Back to the track's own sound");
    expect(screen.getByTestId("sound-drawer-listen")).toHaveTextContent("Stop");

    fireEvent.click(screen.getByTestId("sound-try-drum/kit-trap"));
    fireEvent.click(screen.getByTestId("sound-preset-drum/kit-trap"));

    expect(calls).toEqual(["try:pad:drum/kit-trap", "keep:pad:drum/kit-trap"]);
  });

  it("discovers newly installed recordings after focus and allows an Undoable choice", async () => {
    const bridge = new MockNativeBridge();
    const service = seededService();
    const before = service.activeSong().score;

    const pack = contentPackFixture({
      id: "ui-strings",
      instruments: [{ id: "ui-strings/violin", name: "Recorded violin", path: "violin.sfz", roles: ["keys"], tags: ["violin"], description: "Real violin.", gainDb: 12 }],
    });

    render(
      <ContentProvider bridge={bridge}>
        <Harness service={service} track="pad" />
      </ContentProvider>,
    );

    expect(screen.queryByTestId("sound-preset-sfz/ui-strings/violin")).not.toBeInTheDocument();

    bridge.mockContentPacks.push(pack);
    fireEvent(window, new Event("focus"));
    fireEvent.change(screen.getByRole("textbox", { name: "Search sounds" }), { target: { value: "violin" } });
    fireEvent.click(await screen.findByTestId("sound-preset-sfz/ui-strings/violin"));

    expect(service.activeSong().score).toContain("sound=sfz/ui-strings/violin");

    act(() => service.undo());

    expect(service.activeSong().score).toBe(before);
  });

  it("writes one setMacro per declared macro commit", () => {
    const service = seededService();
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness service={service} track="pad" />);

    fireEvent.keyDown(screen.getByRole("slider", { name: "pad.brightness" }), { key: "ArrowRight" });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]?.[0]).toMatchObject({ kind: "setMacro", track: "pad", name: "brightness", target: "sound.cutoff" });
  });

  it("edits a declared patch through setPatch and Undo restores it", () => {
    const service = seededService(PATCH_SCORE);
    const before = service.activeSong().score;
    const spy = vi.spyOn(service, "applyScoreTransaction");

    render(<Harness service={service} track="pad" />);

    const textarea = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Patch warm" });

    expect(textarea.value).toBe(RECIPE);

    fireEvent.change(textarea, { target: { value: EDITED } });
    fireEvent.click(screen.getByRole("button", { name: "Apply patch" }));

    expect(spy.mock.calls[0]?.[0]).toEqual([{ kind: "setPatch", name: "warm", text: EDITED }]);
    expect(service.activeSong().score).toContain(`patch warm = ${EDITED}`);

    act(() => service.undo());

    expect(service.activeSong().score).toBe(before);
  });

  it("offers no empty patch to declare for a preset track", () => {
    render(<Harness service={seededService()} track="pad" />);

    expect(screen.queryByTestId("sound-drawer-editor")).toBeNull();
  });

  it("validates a bad recipe before writing anything", () => {
    const service = seededService(PATCH_SCORE);

    render(<Harness service={service} track="pad" />);

    fireEvent.change(screen.getByRole("textbox", { name: "Patch warm" }), { target: { value: "osc saw level=2" } });

    expect(screen.getByTestId("sound-drawer-validation").textContent).toContain("invalid");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Apply patch" }).disabled).toBe(true);
    expect(service.activeSong().score).toContain(`patch warm = ${RECIPE}`);
  });

  it("saves a project sound recipe through the asset store", () => {
    const service = seededService(PROJECT_SOUND_SCORE);

    service.assets.setSound("blip", RECIPE);

    render(<Harness service={service} track="lead" />);

    const textarea = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Project sound blip" });

    expect(textarea.value).toBe(RECIPE);

    fireEvent.change(textarea, { target: { value: EDITED } });
    fireEvent.click(screen.getByRole("button", { name: "Save patch" }));

    expect(service.assets.soundTexts().get("blip")).toBe(EDITED);
    expect(screen.getByTestId("sound-drawer-note").textContent).toContain("use Save");
  });

  it("switches the instrument chain with one undoable chain= edit and shows its stages", () => {
    const catalog = new ContentCatalog([contentPackFixture({
      id: "drawer-guitar",
      instruments: [{ id: "drawer-guitar/clean", name: "DI guitar", path: "clean.sfz", roles: ["keys"], tags: ["guitar"], description: "DI guitar.", gainDb: 0, defaultChain: "guitar-clean" }],
    })]);

    const service = seededService("song tempo=100 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack gtr sound=sfz/drawer-guitar/clean role=keys\n");
    const before = service.activeSong().score;

    render(
      <ContentContext.Provider value={{ catalog } as unknown as ContentLibrary}>
        <Harness service={service} track="gtr" />
      </ContentContext.Provider>,
    );

    expect(screen.getByTestId("sound-chain-stages").textContent).toContain("FireAmp");

    fireEvent.click(screen.getByRole("radio", { name: "Crunch" }));

    expect(service.activeSong().score).toContain("track gtr sound=sfz/drawer-guitar/clean role=keys chain=guitar-crunch");
    expect(screen.getByTestId("sound-chain-stages").textContent).toContain("GrindAmp");

    act(() => service.undo());

    expect(service.activeSong().score).toBe(before);
  });

  it("picks a declared amp and a library cabinet for the track, each one Undo step", async () => {
    const service = seededService("song tempo=100 key=C:major meter=4/4 seed=1 gen=1\nform A:1\namp plexi = amp-0a1b2c3d-plexi.nam\ntrack gtr sound=synth/warm-pad role=keys\n");
    const port = new FakeGearLibraryPort({ "/docs/NoDAW/Amps": [gearEntry("cab", "/docs/NoDAW/Amps/V30 SM57.wav")] }, { "/docs/NoDAW/Amps/V30 SM57.wav": new Uint8Array([7]) });
    const library = new GearLibrary(port, PreferencesServiceFactory.create(memoryPreferenceRepository()), () => []);
    const gear = { library, assigner: new GearAssigner(service, (item: GearItem) => library.bytes(item)) };

    await library.start();

    render(
      <GearContext.Provider value={gear}>
        <Harness service={service} track="gtr" />
      </GearContext.Provider>,
    );

    fireEvent.click(within(screen.getByTestId("sound-gear-row-amp")).getByRole("radio", { name: "plexi" }));

    expect(service.activeSong().score).toContain("track gtr sound=synth/warm-pad role=keys amp=plexi");

    fireEvent.click(screen.getByRole("button", { name: "Cabinet from your amps and cabinets" }));
    fireEvent.click(await screen.findByText("V30 SM57"));

    await waitFor(() => expect(service.activeSong().score).toContain("amp=plexi cab=v30-sm57"));
    expect(service.activeSong().score).toMatch(/^cab v30-sm57 = cab-[0-9a-f]{8}-v30-sm57\.wav$/mu);

    act(() => service.undo());

    expect(service.activeSong().score).not.toContain("cab");
  });

  it("offers the playing chain's undeclared controls and marks declared ones that nothing plays", () => {
    const catalog = new ContentCatalog([contentPackFixture({
      id: "drawer-di",
      instruments: [{ id: "drawer-di/clean", name: "DI guitar", path: "clean.sfz", roles: ["keys"], tags: ["guitar"], description: "DI guitar.", gainDb: 0, defaultChain: "guitar-clean" }],
    })]);

    const score =
      "song tempo=100 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack gtr sound=sfz/drawer-di/clean role=keys\nmacro gtr.drive = sound.level range=-24..6 default=0\nmacro gtr.chain_drive = mix.pan range=-1..1 default=0\n";

    const service = seededService(score);

    render(
      <ContentContext.Provider value={{ catalog } as unknown as ContentLibrary}>
        <Harness service={service} track="gtr" />
      </ContentContext.Provider>,
    );

    expect(screen.getByTestId("sound-chain-control-drive")).toBeTruthy();
    expect(screen.getByTestId("sound-chain-control-tone")).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId("sound-chain-control-drive").querySelector("[role=slider]") as HTMLElement, { key: "ArrowRight" });

    expect(service.activeSong().score).toContain("macro gtr.chain_drive_2 = sound.drive range=0..1");
    expect(service.activeSong().score).toContain("macro gtr.chain_drive = mix.pan");
    expect(service.activeSong().score).toContain("macro gtr.drive = sound.level");
    expect(screen.queryByTestId("sound-chain-control-drive")).toBeNull();

    act(() => {
      service.applyScoreTransaction([{ kind: "setTrack", track: "gtr", chain: "none" }], { source: "user" });
    });

    expect(screen.getByTestId("sound-macro-chain_drive_2").getAttribute("data-inactive")).toBe("true");
    expect(screen.getByTestId("sound-macro-drive").getAttribute("data-inactive")).toBeNull();
    expect(screen.queryByTestId("sound-chain-control-tone")).toBeNull();
  });

  it("shows a six-operator preset read-only and edits a copy as an undoable score patch", () => {
    const service = seededService(FM_SCORE);

    render(<Harness service={service} track="keys" />);

    expect(screen.getByTestId<HTMLInputElement>("sound-fm-op1-soundFmLevel").disabled).toBe(true);

    const before = instrumentGain(service.activeSong().score);

    fireEvent.click(screen.getByTestId("sound-fm-edit"));

    expect(instrumentGain(service.activeSong().score)).toBe(before);
    expect(service.activeSong().score).toContain("track keys sound=patch/keys-patch");
    expect(service.activeSong().score).toContain("patch keys-patch = dx algorithm=5 feedback=6");

    const level = screen.getByTestId<HTMLInputElement>("sound-fm-op2-soundFmLevel");

    expect(level.disabled).toBe(false);

    fireEvent.change(level, { target: { value: "72" } });
    fireEvent.blur(level);

    expect(service.activeSong().score).toMatch(/op2 coarse=1 level=72 /u);

    act(() => {
      service.undo();
    });

    expect(service.activeSong().score).toMatch(/op2 coarse=1 level=60 /u);
  });

  it("imports a SysEx bank as project sounds the browser offers", async () => {
    const service = seededService(FM_SCORE);
    const tine = SoundPresetCatalog.presets.find((preset) => preset.id === "fm/tine-keys")?.instrument.params as DxParams;
    const bank = Base64Bytes.encode(DxSysexFixture.bank([{ name: "SOFT KEYS", params: tine }]));
    const soundBanks: SoundBankPort = { pickSoundBank: () => Promise.resolve({ name: "Studio", base64: bank }) };

    render(<Harness service={service} soundBanks={soundBanks} track="keys" />);

    await act(async () => {
      fireEvent.click(screen.getByTestId("sound-bank-import"));
      await Promise.resolve();
    });

    expect(service.assets.soundTexts().size).toBe(32);
    expect(screen.getByTestId("sound-drawer-note").textContent).toContain("Imported 32 voices from Studio");

    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    fireEvent.click(screen.getByTestId("sound-project-sfx/studio-01-soft-keys"));

    expect(service.activeSong().score).toContain("track keys sound=sfx/studio-01-soft-keys");
  });

  it("shows a plugin track's plugin and freezes its instrument on request", async () => {
    const service = seededService(PLUGIN_SCORE);

    const freeze = vi.fn((track: string) => {
      service.update(ProjectSongEdits.withFrozen(service.get(), service.activeSong().id, [{ track, hash: "d".repeat(64), fingerprint: "ab", frames: 1 }], ""), "freeze", "test");

      return Promise.resolve();
    });

    const actions = { installed: () => new Map([[TONE_PLUGIN.id, TONE_PLUGIN]]), freeze, unfreeze: vi.fn() };

    render(<SoundDrawer pluginTracks={actions} projectFiles={service} score={service.activeSong().score} track="lead" />);

    expect(screen.getByTestId("sound-drawer-plugin")).toHaveTextContent("Test Tone");
    expect(screen.getByTestId("sound-drawer-plugin-freeze")).toHaveTextContent("still plays where the plugin is missing");

    await act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Freeze instrument" }));

      return Promise.resolve();
    });

    expect(freeze).toHaveBeenCalledWith("lead");
  });

  it("says when a plugin track's plugin is not installed", () => {
    const service = seededService(PLUGIN_SCORE);
    const actions = { installed: () => new Map(), freeze: vi.fn(), unfreeze: vi.fn() };

    render(<SoundDrawer pluginTracks={actions} projectFiles={service} score={service.activeSong().score} track="lead" />);

    expect(screen.getByText("Not installed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Freeze instrument" })).toBeDisabled();
  });

  it("says how far a plugin sound travels: parameters only without a plugin state", () => {
    const service = seededService(PLUGIN_SCORE);
    const actions = { installed: () => new Map([[TONE_PLUGIN.id, TONE_PLUGIN]]), freeze: vi.fn(), unfreeze: vi.fn() };

    service.update({ ...service.get(), pluginSounds: [{ ...WARM_TONE, stateSha256: null }] }, "sound", "test");
    render(<SoundDrawer pluginTracks={actions} projectFiles={service} score={service.activeSong().score} track="lead" />);

    expect(screen.getByTestId("sound-drawer-plugin-portability")).toHaveTextContent("Only its parameter values are saved");
  });

  it("opens the plugin's editor, offers a reload after a crash and edits a parameter as one Undo step", async () => {
    const service = seededService(PLUGIN_SCORE);
    const host = new FakePluginHost();
    const index = new PluginIndex();
    const catalog = new PluginCatalog();
    const telemetry = new PluginTelemetryStore();

    host.reports = [TONE_SCAN];
    void service.assets.pluginStates.add(WARM_TONE.stateSha256 ?? "", new Uint8Array([1]));
    service.update({ ...service.get(), pluginSounds: [WARM_TONE] }, "sound", "test");
    const built = PluginIndexBuilder.build([TONE_SCAN]);

    index.replace(built.plugins, built.presets);
    catalog.replace([TONE_PLUGIN]);

    const library = new PluginSoundLibrary(null, host);

    const services = {
      catalog,
      index,
      host,
      library,
      telemetry,
      manager: new PluginManager({ index, catalog, host }, null, null),
      editors: new PluginEditorSessions(host, service),
      parameters: new PluginParameterEditor(new PluginSoundInspector(index, host), service),
      summaries: new PluginSoundSummaries(new PluginParameterEditor(new PluginSoundInspector(index, host), service)),
      presets: new PluginTrackAssigner({ index, catalog, host, library }, service),
      naming: new PluginSoundNamer(service),
      expression: new PluginExpressionEditor(service),
      articulations: new PluginArticulationEditor({ host, catalog, library }, service),
      capture: new PluginLibraryCapture({ host, articulations: new PluginArticulationEditor({ host, catalog, library }, service), library }),
      measuring: new PresetFingerprinter(index, host, null),
      installer: new FreePluginInstaller(new FakePluginInstall(), () => Promise.resolve()),
      sfizz: new SfizzSoundImporter({ index, host, library }),
    };

    const actions = { installed: () => new Map([[TONE_PLUGIN.id, TONE_PLUGIN]]), freeze: vi.fn(), unfreeze: vi.fn() };

    render(
      <PluginsContext.Provider value={{ services, openPage: vi.fn(), browser: { openExternalUrl: () => Promise.resolve() } }}>
        <SoundDrawer pluginTracks={actions} projectFiles={service} score={service.activeSong().score} track="lead" />
      </PluginsContext.Provider>,
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId("sound-drawer-plugin-editor"));
      await Promise.resolve();
    });

    expect(host.calls).toContain("open:track:lead");
    expect(screen.getByTestId("sound-drawer-plugin-editor")).toHaveTextContent("Close editor");

    act(() => telemetry.update([{ instance: 1, pluginId: TONE_PLUGIN.id, node: "track:lead", misses: 0, crashed: true, cpuPercent: 0, warning: null, loading: false }]));
    fireEvent.click(screen.getByRole("button", { name: "Reload plugin" }));
    expect(host.calls).toContain(`reload:${TONE_PLUGIN.id}`);

    await screen.findByTestId("plugin-param-1");

    const before = service.get().pluginSounds[0];
    const slider = within(screen.getByTestId("plugin-param-1")).getByRole("slider");

    act(() => {
      fireEvent.keyDown(slider, { key: "End" });
    });

    await waitFor(() => expect(service.get().pluginSounds[0]?.params["1"]).toBe(1));

    service.undo();
    expect(service.get().pluginSounds[0]).toEqual(before);

    await screen.findByTestId("plugin-param-3");

    act(() => {
      fireEvent.keyDown(within(screen.getByTestId("plugin-param-3")).getByRole("slider"), { key: "ArrowRight" });
    });

    await waitFor(() => expect(service.get().pluginSounds[0]?.params["3"]).toBe(1));
    service.undo();

    const scoreBefore = service.activeSong().score;

    fireEvent.click(screen.getByRole("radio", { name: "Plugins" }));
    fireEvent.click(screen.getByTestId("plugin-preset-plugin/test-tone/loud"));
    await waitFor(() => expect(service.activeSong().score).toContain("sound=plugin/tone/loud"));
    expect(service.activeSong().score).toContain("sound.param:1");
    expect(service.get().pluginSounds.map((sound) => sound.name)).toContain("loud");

    service.undo();
    expect(service.activeSong().score).toBe(scoreBefore);

    fireEvent.click(screen.getByTestId("plugin-sound-name"));
    fireEvent.change(screen.getByTestId("plugin-sound-name-input"), { target: { value: "felt-keys" } });
    fireEvent.change(screen.getByTestId("plugin-sound-description-input"), { target: { value: "warm felt piano,\nsoft attack" } });
    fireEvent.click(screen.getByTestId("plugin-sound-name-save"));

    await waitFor(() => expect(service.activeSong().score).toContain("sound=plugin/tone/felt-keys"));
    expect(service.get().pluginSounds.find((sound) => sound.name === "felt-keys")).toMatchObject({ description: "warm felt piano, soft attack", stateSha256: WARM_TONE.stateSha256 });
    expect(service.get().pluginSounds.map((sound) => sound.name)).toContain("warm");

    service.undo();
    expect(service.activeSong().score).toBe(scoreBefore);

    fireEvent.click(screen.getByTestId("plugin-expression"));
    fireEvent.change(screen.getByTestId("plugin-expression-cc"), { target: { value: "40" } });
    fireEvent.click(screen.getByTestId("plugin-expression-fine"));
    fireEvent.click(screen.getByTestId("plugin-expression-save"));
    expect(screen.getByTestId("plugin-expression-error")).toHaveTextContent("1 to 31");

    fireEvent.change(screen.getByTestId("plugin-expression-cc"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("plugin-expression-save"));

    await waitFor(() => expect(screen.getByTestId("plugin-expression")).toHaveTextContent("CC2+34 (14-bit)"));
    expect(service.get().pluginSounds.find((sound) => sound.name === "warm")?.expression).toEqual({ cc: 2, fine: true });
  });
});
