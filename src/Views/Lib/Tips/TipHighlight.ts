import { TIP_PACING } from "@/Application/Tips/Config/TipsConfig";

import { TipAnchors } from "./TipAnchors";

export class TipHighlight
{
  static pulse(element: HTMLElement): () => void
  {
    element.setAttribute("data-tip-pulse", "");

    return () => element.removeAttribute("data-tip-pulse");
  }

  static mark(name: string): () => void
  {
    let element: HTMLElement | null = null;
    let timer: number | undefined;
    const startedAt = performance.now();

    const clear = (): void => {
      window.clearTimeout(timer);
      element?.removeEventListener("pointerdown", fade, true);
    };

    const fade = (): void => {
      clear();
      const marked = element;
      marked?.setAttribute("data-tip-highlight", "out");
      timer = window.setTimeout(() => marked?.removeAttribute("data-tip-highlight"), TIP_PACING.fadeMs);
    };

    const look = (): void => {
      const found = TipAnchors.destination(name);

      if (found !== null && TipAnchors.present(found)) {
        element = found;
        found.scrollIntoView({ block: "nearest", behavior: "smooth" });
        found.setAttribute("data-tip-highlight", "");
        found.addEventListener("pointerdown", fade, true);
        timer = window.setTimeout(fade, TIP_PACING.highlightMs);
      } else if (performance.now() - startedAt < TIP_PACING.destinationWaitMs) {
        timer = window.setTimeout(look, TIP_PACING.lookMs);
      }
    };

    look();

    return () => {
      clear();
      element?.removeAttribute("data-tip-highlight");
    };
  }
}
