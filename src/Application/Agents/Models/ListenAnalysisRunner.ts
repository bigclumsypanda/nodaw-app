import type { AnalysisPort, ListenAnalysisRequest, ListenAnalysisResult } from "@/Application/Ports/Interfaces/AnalysisPort";

import { EXPORT_TOOL_PRUNED_STEM_RETRIES } from "../Config/ExportToolConfig";
import type { MusicToolCompilation } from "../Interfaces/MusicToolCompilation";
import { ListenAnalysisCache } from "./ListenAnalysisCache";
import type { MusicToolContext } from "./MusicToolContext";
import { ToolErrorMessage } from "./ToolErrorMessage";

export class ListenAnalysisRunner
{
  static async listen(
    context: MusicToolContext,
    port: AnalysisPort | undefined,
    input: { readonly request: ListenAnalysisRequest; readonly planHash: string; readonly recompile: () => Promise<MusicToolCompilation>; readonly signal?: AbortSignal },
  ): Promise<{ readonly analysis: ListenAnalysisResult | null; readonly note: string | null }>
  {
    if (port === undefined) {
      return { analysis: null, note: "audio analysis is unavailable in this runtime (dev:web)" };
    }

    try {
      return { analysis: await ListenAnalysisRunner.runFresh(context, port, input), note: null };
    } catch (error) {
      return { analysis: null, note: `audio analysis unavailable: ${ToolErrorMessage.of(error, 160)}` };
    }
  }

  static async runFresh(
    context: MusicToolContext,
    port: AnalysisPort,
    input: { readonly request: ListenAnalysisRequest; readonly planHash: string; readonly recompile: () => Promise<MusicToolCompilation>; readonly signal?: AbortSignal },
  ): Promise<ListenAnalysisResult>
  {
    let current: { readonly request: ListenAnalysisRequest; readonly planHash: string; readonly signal?: AbortSignal } = input;

    for (let attempt = 0;; attempt += 1) {
      try {
        return await ListenAnalysisRunner.run(context, port, current);
      } catch (error) {
        if (attempt >= EXPORT_TOOL_PRUNED_STEM_RETRIES || !context.compiler.forgetMissingPrepared(error)) {
          throw error;
        }

        const compilation = await input.recompile();

        if (!compilation.ok) {
          throw error;
        }

        current = { ...current, request: { ...current.request, plan: compilation.plan }, planHash: compilation.plan.hash };
      }
    }
  }

  static async run(
    context: MusicToolContext,
    port: AnalysisPort,
    input: { readonly request: ListenAnalysisRequest; readonly planHash: string; readonly signal?: AbortSignal },
  ): Promise<ListenAnalysisResult>
  {
    const perceptionModel = context.contentLibrary().model("perception")?.pack.hash ?? null;
    const key = ListenAnalysisCache.key(input.request, { planHash: input.planHash, perceptionModel });
    const cached = ListenAnalysisCache.get(port, key);

    if (cached !== null) {
      return cached;
    }

    const result = await port.listenAnalysis(input.request, input.signal);

    if (input.signal?.aborted !== true) {
      ListenAnalysisCache.set(port, key, result);
    }

    return result;
  }
}
