import { DEV_CONTENT_BASE_URL } from "@/Infrastructure/Native/Mock/Config/WebAudioEngineConfig";

export class WebSoundFontLoader
{
  private readonly sent = new Set<string>();

  async missing(json: string): Promise<{ readonly path: string; readonly bytes: ArrayBuffer }[]>
  {
    const banks: { path: string; bytes: ArrayBuffer }[] = [];

    for (const path of WebSoundFontLoader.paths(json)) {
      if (this.sent.has(path)) {
        continue;
      }

      const response = await fetch(`${DEV_CONTENT_BASE_URL}/${path.split("/").map(encodeURIComponent).join("/")}`);

      if (!response.ok) {
        throw new Error(`SoundFont \`${path}\` is not installed (${response.status})`);
      }

      banks.push({ path, bytes: await response.arrayBuffer() });
    }

    return banks;
  }

  delivered(paths: readonly string[]): void
  {
    for (const path of paths) {
      this.sent.add(path);
    }
  }

  private static paths(json: string): Set<string>
  {
    const message = JSON.parse(json) as { readonly tracks?: unknown; readonly plan?: { readonly tracks?: unknown } };
    const tracks = message.tracks ?? message.plan?.tracks;
    const paths = new Set<string>();

    if (!Array.isArray(tracks)) {
      return paths;
    }

    for (const track of tracks as { readonly instrument?: { readonly kind?: unknown; readonly params?: { readonly path?: unknown } } }[]) {
      const path = track.instrument?.params?.path;

      if (track.instrument?.kind === "soundfont" && typeof path === "string") {
        paths.add(path);
      }
    }

    return paths;
  }
}
