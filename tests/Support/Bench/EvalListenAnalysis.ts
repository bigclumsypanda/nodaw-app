import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { AnalysisPort, ListenAnalysisRequest, ListenAnalysisResult, StemAnalysisItem, StemAnalysisResult } from "@/Application/Ports/Interfaces/AnalysisPort";
import { LISTEN_CLI, REPOSITORY_ROOT as ROOT, STEM_MEASURE } from "./Config/EvalListenConfig";

export class EvalListenAnalysis
{
  static create(contentRoot: string): AnalysisPort
  {
    const build = spawnSync("cargo", ["build", "--release", "-p", "nodaw-models", "--example", "listen_cli", "-p", "nodaw-dsp", "--example", "stem_measure"], {
      cwd: ROOT,
      stdio: ["ignore", "inherit", "inherit"],
    });

    if (build.status !== 0) {
      throw new Error("cannot build the listen_cli and stem_measure examples");
    }

    const unavailable = (): Promise<never> => Promise.reject(new Error("not available in the agent eval"));

    return {
      listenAnalysis: (request) => EvalListenAnalysis.listen(contentRoot, request),
      analyzeStems: (stems) => EvalListenAnalysis.stems(contentRoot, stems),
      cancelStems: () => Promise.resolve(),
      cachedStems: () => Promise.resolve([]),
      pickReference: unavailable,
      measureReference: unavailable,
      renderInternalImage: unavailable,
      exportSong: unavailable,
      renderSong: () => Promise.reject(new Error("rendering is not available here")),
      pickExportFolder: () => Promise.resolve(null),
      exportSongs: () => Promise.reject(new Error("songs export is not available here")),
      cancelExportSongs: () => Promise.resolve(),
      listenForSongsExportProgress: () => Promise.resolve(() => undefined),
      listenForExportProgress: () => Promise.resolve(() => undefined),
      exportLoop: unavailable,
      exportMidi: unavailable,
      exportStems: unavailable,
      exportGame: unavailable,
      exportDawproject: unavailable,
      exportReaper: unavailable,
      collectProject: unavailable,
      exportSfxVariants: unavailable,
      sfxMetrics: () => Promise.resolve([]),
      renderExport: unavailable,
    };
  }

  private static listen(contentRoot: string, request: ListenAnalysisRequest): Promise<ListenAnalysisResult>
  {
    const result = spawnSync(LISTEN_CLI, [contentRoot], { cwd: ROOT, input: JSON.stringify(request), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

    if (result.status !== 0) {
      return Promise.reject(new Error(result.stderr.trim().slice(0, 300) || "listen_cli failed"));
    }

    return Promise.resolve(JSON.parse(result.stdout) as ListenAnalysisResult);
  }

  private static stems(contentRoot: string, stems: readonly StemAnalysisItem[]): Promise<readonly StemAnalysisResult[]>
  {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nodaw-eval-stems-")), "stems.json");

    fs.writeFileSync(file, JSON.stringify({ stems: stems.map(({ key, plan, windows }) => ({ key, plan, windows })) }));

    const result = spawnSync(STEM_MEASURE, [file, "--content", contentRoot], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

    fs.rmSync(path.dirname(file), { recursive: true, force: true });

    if (result.status !== 0) {
      return Promise.reject(new Error(result.stderr.trim().slice(0, 300) || "stem_measure failed"));
    }

    return Promise.resolve(JSON.parse(result.stdout) as StemAnalysisResult[]);
  }
}
