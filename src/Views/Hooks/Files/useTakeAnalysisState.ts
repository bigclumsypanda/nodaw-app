import { useEffect, useState } from "react";

import type { TakeAnalysisState } from "@/Application/Projects/Takes/Interfaces/TakeAnalysisState";
import type { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";

export function useTakeAnalysisState(analyses: TakeAnalyses, sha256: string, job: "analysis" | "clean-vocals" = "analysis"): TakeAnalysisState
{
  const read = (): TakeAnalysisState => (job === "analysis" ? analyses.state(sha256) : analyses.cleanState(sha256));
  const [state, setState] = useState(read);

  useEffect(() => {
    const update = (): void => {
      const next = job === "analysis" ? analyses.state(sha256) : analyses.cleanState(sha256);

      setState((held) => (JSON.stringify(held) === JSON.stringify(next) ? held : next));
    };

    update();

    return analyses.subscribe(update);
  }, [analyses, job, sha256]);

  return state;
}
