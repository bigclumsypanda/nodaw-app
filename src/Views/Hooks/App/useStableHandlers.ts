import { useMemo, useRef } from "react";

type Handlers = Record<string, (...args: never[]) => unknown>;

export function useStableHandlers<THandlers extends Handlers>(handlers: THandlers): THandlers
{
  const latest = useRef(handlers);

  latest.current = handlers;

  return useMemo(() => {
    const stable: Record<string, (...args: never[]) => unknown> = {};

    for (const key of Object.keys(latest.current)) {
      stable[key] = (...args: never[]) => latest.current[key]?.(...args);
    }

    return stable as THandlers;
  }, []);
}
