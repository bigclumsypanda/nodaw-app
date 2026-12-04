// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vitest";

import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { SongMetadataService } from "@/Application/Projects/Workspace/Models/SongMetadataService";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { AuthorshipSettingsSection } from "@/Views/Containers/Settings/AuthorshipSettingsSection";
import { CoverDropChannel } from "@/Views/Models/Song/Models/CoverDropChannel";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongsPage } from "@/Views/Pages/Songs/SongsPage";
import { PreferencesProvider } from "@/Views/Providers/Preferences/preferences-provider";
import { SongMetadataProvider } from "@/Views/Providers/SongMetadata/SongMetadataProvider";
import { I18nInitializer } from "@/Views/Translations";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

async function studio()
{
  await I18nInitializer.apply("en");

  const bridge = new MockNativeBridge();
  const persistence = DatabaseServiceFactory.create(bridge);

  await persistence.init();

  const preferences = PreferencesServiceFactory.create(persistence.preferences);
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Winter Tapes");
  files.update(WorkspaceFileEdits.add(files.get(), [{ name: "cover.png", mediaType: "image/png", sizeBytes: 8, sha256: "f".repeat(64) }], files.get().createdAt).project, "picture", "files");
  await preferences.setAuthorship({ credits: { artist: "Ada Veter", copyright: "© {year} {artist}" } });

  const drops = new CoverDropChannel();

  const port = Object.assign(Object.create(bridge) as MockNativeBridge, {
    importDroppedWorkspaceFiles: (paths: readonly string[]) =>
      Promise.resolve({ files: paths.map((path) => ({ name: path.split("/").at(-1) ?? path, mediaType: "image/png", size: 8, sha256: "e".repeat(64) })), rejected: [] }),
  });

  const service = new SongMetadataService(files, port);

  const actions = { play: vi.fn(), open: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), remove: vi.fn(), move: vi.fn() };
  const telemetry = new PlaybackTelemetryStore();
  const shown: string[] = [];

  function Page()
  {
    const project = useSyncExternalStore((listener) => files.subscribe(listener), () => files.get());

    return <SongsPage actions={actions} activeSongId={project.songs[0]?.id ?? ""} project={project} soundCount={0} telemetry={telemetry} onCreate={vi.fn()} />;
  }

  const view = (): React.JSX.Element => (
    <PreferencesProvider preferences={preferences}>
      <SongMetadataProvider coverDrops={drops} dropping={false} port={bridge} projectId={files.get().id} service={service} onShow={(page) => shown.push(page)}>
        <Page />
        <AuthorshipSettingsSection preferences={preferences} />
      </SongMetadataProvider>
    </PreferencesProvider>
  );

  const rendered = render(view());

  return { files, preferences, drops, shown, rerender: () => rendered.rerender(view()), unmount: () => rendered.unmount() };
}

describe("Song metadata on the Songs page", () => {
  it("opens a song's details in place under its row from the row's edit button, and closes them again", async () => {
    const { shown } = await studio();

    fireEvent.click(screen.getByTestId("song-row-edit-s1"));

    const editor = await screen.findByTestId("song-metadata-editor");

    expect(within(screen.getByTestId("song-row-s1")).getByTestId("song-metadata-editor")).toBe(editor);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(shown).toEqual(["songs"]);

    fireEvent.click(screen.getByTestId("song-row-edit-s1"));
    expect(screen.queryByTestId("song-metadata-editor")).toBeNull();
  });

  it("shows the user's own credits as what a song inherits and saves the song's details with a dropped cover as one Undo step", async () => {
    const { files, drops } = await studio();

    fireEvent.click(screen.getByTestId("song-row-edit-s1"));

    const artist = await screen.findByTestId("song-metadata-artist");

    await waitFor(() => expect(artist.getAttribute("placeholder")).toBe("Ada Veter"));
    expect(within(screen.getByTestId("song-metadata-editor")).getByText(`Files will read: © ${new Date().getFullYear()} Ada Veter`)).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("song-metadata-composer"), { target: { value: "Ilya Sneg" } });
    act(() => drops.deliver(["/home/me/art.png"]));
    await waitFor(() => expect(screen.getByTestId("cover-picker-song-trigger").getAttribute("aria-label")).toBe("Change cover"));
    expect(files.get().files.map((file) => file.name)).toEqual(["cover.png"]);

    fireEvent.click(screen.getByTestId("song-metadata-editor-save"));

    expect(files.get().files.map((file) => file.name)).toEqual(["cover.png", "art.png"]);
    expect(files.get().songs[0]?.metadata).toMatchObject({ credits: { composer: "Ilya Sneg" }, cover: "f2" });
    expect(screen.queryByTestId("song-metadata-editor")).toBeNull();

    files.undo();
    expect(files.get().songs[0]?.metadata.cover).toBeNull();
    expect(files.get().files.map((file) => file.name)).toEqual(["cover.png"]);
  });

  it("leaves an inherited credit out of one song without typing anything, and takes it in again", async () => {
    const { files, rerender } = await studio();

    fireEvent.click(screen.getByTestId("song-row-edit-s1"));
    fireEvent.click(await screen.findByTestId("song-metadata-artist-leave-out"));
    expect(screen.getByTestId("song-metadata-artist").getAttribute("placeholder")).toBe("Left out of the files");
    fireEvent.click(screen.getByTestId("song-metadata-editor-save"));

    expect(files.get().songs[0]?.metadata.excluded).toEqual(["artist"]);

    rerender();
    fireEvent.click(screen.getByTestId("song-row-edit-s1"));
    fireEvent.click(await screen.findByTestId("song-metadata-artist-include"));
    fireEvent.click(screen.getByTestId("song-metadata-editor-save"));

    expect(files.get().songs[0]?.metadata.excluded).toEqual([]);
  });

  it("shows the album artist the export writes: the user's own one, else the album's artist", async () => {
    const { preferences, rerender } = await studio();

    fireEvent.click(screen.getByTestId("songs-album"));
    fireEvent.change(await screen.findByTestId("album-metadata-artist"), { target: { value: "Album Band" } });
    await waitFor(() => expect(screen.getByTestId("album-metadata-albumArtist").getAttribute("placeholder")).toBe("Album Band"));
    fireEvent.click(screen.getByText("Cancel"));

    await preferences.setAuthorship({ credits: { artist: "Ada Veter", albumArtist: "Global Album Artist" } });
    rerender();
    fireEvent.click(screen.getByTestId("songs-album"));
    fireEvent.change(await screen.findByTestId("album-metadata-artist"), { target: { value: "Album Band" } });
    await waitFor(() => expect(screen.getByTestId("album-metadata-albumArtist").getAttribute("placeholder")).toBe("Global Album Artist"));
  });

  it("leaves the project as it was when a dialog with a dropped cover is canceled", async () => {
    const { files, drops } = await studio();
    const before = files.get();

    fireEvent.click(screen.getByTestId("songs-album"));
    await screen.findByTestId("album-metadata-editor");
    act(() => drops.deliver(["/home/me/art.png"]));
    await waitFor(() => expect(screen.getByTestId("cover-picker-album-trigger").getAttribute("aria-label")).toBe("Change cover"));
    fireEvent.click(screen.getByText("Cancel"));

    expect(files.get()).toBe(before);
  });

  it("switches the album's authorship off, and a song then says its files credit nobody", async () => {
    const { files, rerender } = await studio();

    fireEvent.click(screen.getByTestId("songs-album"));
    fireEvent.change(await screen.findByTestId("album-metadata-album"), { target: { value: "Winter" } });
    fireEvent.click(screen.getByTestId("album-metadata-authorship"));
    fireEvent.click(screen.getByTestId("album-metadata-editor-save"));

    expect(files.get().metadata).toMatchObject({ album: "Winter", authorship: false });

    rerender();
    fireEvent.click(screen.getByTestId("song-row-edit-s1"));
    expect(await screen.findByTestId("song-metadata-authorship-off")).toBeInTheDocument();
    expect(screen.getByTestId("song-metadata-artist")).toHaveProperty("disabled", true);
  });

  it("keeps what was typed in Settings when the page goes before the save delay", async () => {
    const { preferences, unmount } = await studio();
    const artist = await screen.findByTestId("settings-authorship-artist");

    await waitFor(() => expect((artist as HTMLInputElement).value).toBe("Ada Veter"));
    fireEvent.change(artist, { target: { value: "Ada Quick" } });
    unmount();

    await waitFor(async () => expect((await preferences.getAuthorship()).credits.artist).toBe("Ada Quick"));
  });

  it("keeps the user's own credits from Settings as they are typed", async () => {
    const { preferences } = await studio();
    const artist = await screen.findByTestId("settings-authorship-artist");

    await waitFor(() => expect((artist as HTMLInputElement).value).toBe("Ada Veter"));
    fireEvent.change(artist, { target: { value: "  Ada V.  " } });

    await waitFor(async () => expect((await preferences.getAuthorship()).credits.artist).toBe("Ada V."), { timeout: 2000 });
  });
});
