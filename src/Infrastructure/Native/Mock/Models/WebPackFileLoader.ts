import { AMP_ENGINE_PATH, CAB_ENGINE_PATH } from "@/Application/Audio/Config/GearConfig";
import { PROJECT_SAMPLE_PATH } from "@/Application/Audio/Config/SampleSourceConfig";
import { DEV_CONTENT_BASE_URL } from "@/Infrastructure/Native/Mock/Config/WebAudioEngineConfig";

export class WebPackFileLoader
{
  private static readonly SAMPLE_OPCODE = /\bsample=(\S+)/gu;

  private readonly sent = new Set<string>();
  private readonly projectSample: (name: string) => Uint8Array | undefined;

  constructor(projectSample: (name: string) => Uint8Array | undefined = () => undefined)
  {
    this.projectSample = projectSample;
  }

  async missing(json: string): Promise<{ readonly path: string; readonly bytes: ArrayBuffer }[]>
  {
    const files: { path: string; bytes: ArrayBuffer }[] = [];
    const visited = new Set<string>();

    for (const path of WebPackFileLoader.paths(json)) {
      await this.collect(path, files, visited);
    }

    return files;
  }

  delivered(paths: readonly string[]): void
  {
    for (const path of paths) {
      this.sent.add(path);
    }
  }

  private async collect(path: string, files: { path: string; bytes: ArrayBuffer }[], visited: Set<string>): Promise<void>
  {
    if (this.sent.has(path) || visited.has(path)) {
      return;
    }

    visited.add(path);

    const project = [PROJECT_SAMPLE_PATH, AMP_ENGINE_PATH, CAB_ENGINE_PATH].find((prefix) => path.startsWith(prefix));
    const bytes = project === undefined ? await WebPackFileLoader.fetch(path) : this.registered(path, project);

    if (path.toLowerCase().endsWith(".sfz")) {
      const folder = path.slice(0, path.lastIndexOf("/") + 1);

      for (const match of new TextDecoder().decode(bytes).matchAll(WebPackFileLoader.SAMPLE_OPCODE)) {
        await this.collect(`${folder}${match[1] ?? ""}`, files, visited);
      }
    }

    files.push({ path, bytes });
  }

  private registered(path: string, prefix: string): ArrayBuffer
  {
    const bytes = this.projectSample(path.slice(prefix.length));

    if (bytes === undefined) {
      throw new Error(`Generated sample \`${path}\` was not registered`);
    }

    return bytes.slice().buffer;
  }

  private static async fetch(path: string): Promise<ArrayBuffer>
  {
    const response = await fetch(`${DEV_CONTENT_BASE_URL}/${path.split("/").map(encodeURIComponent).join("/")}`);

    if (!response.ok) {
      throw new Error(`Pack file \`${path}\` is not installed (${response.status})`);
    }

    return response.arrayBuffer();
  }

  private static paths(json: string): Set<string>
  {
    const message = JSON.parse(json) as { readonly tracks?: unknown; readonly plan?: { readonly tracks?: unknown } };
    const tracks = message.tracks ?? message.plan?.tracks;
    const paths = new Set<string>();

    if (!Array.isArray(tracks)) {
      return paths;
    }

    for (const track of tracks as { readonly instrument?: { readonly kind?: unknown; readonly params?: Record<string, unknown> }; readonly inserts?: unknown }[]) {
      for (const path of WebPackFileLoader.instrumentPaths(track.instrument?.kind, track.instrument?.params ?? {})) {
        paths.add(path);
      }

      for (const insert of Array.isArray(track.inserts) ? (track.inserts as { readonly kind?: unknown; readonly params?: { readonly path?: unknown } }[]) : []) {
        if ((insert.kind === "amp" || insert.kind === "cab") && typeof insert.params?.path === "string") {
          paths.add(insert.params.path);
        }
      }
    }

    return paths;
  }

  private static vinylPaths(source: unknown): string[]
  {
    if (typeof source === "string") {
      return source.startsWith("@takes/") ? [] : [source];
    }

    const instrument = (source as { readonly instrument?: { readonly kind?: unknown; readonly params?: Record<string, unknown> } } | null)?.instrument;

    return instrument === undefined ? [] : WebPackFileLoader.instrumentPaths(instrument.kind, instrument.params ?? {});
  }

  private static instrumentPaths(kind: unknown, params: Record<string, unknown>): string[]
  {
    if (kind === "sfizz" && typeof params["path"] === "string") {
      return [params["path"]];
    }

    if (kind === "vinyl" && Array.isArray(params["sources"])) {
      return (params["sources"] as unknown[]).flatMap((source) => WebPackFileLoader.vinylPaths(source));
    }

    const samples = params["samples"] as { readonly path?: unknown } | undefined;

    if (kind === "kit" && typeof samples?.path === "string") {
      return [samples.path];
    }

    if (kind !== "patch" || !Array.isArray(params["nodes"])) {
      return [];
    }

    return (params["nodes"] as { readonly kind?: unknown; readonly path?: unknown }[]).flatMap((node) => (node.kind === "sample" && typeof node.path === "string" ? [node.path] : []));
  }
}
