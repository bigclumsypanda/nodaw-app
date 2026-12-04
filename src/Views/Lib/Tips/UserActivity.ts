import { TIP_PACING } from "@/Application/Tips/Config/TipsConfig";

import { OPEN_LAYERS } from "./UserActivityConfig";

export class UserActivity
{
  private pointerHeld = false;
  private lastKeyAt = Number.NEGATIVE_INFINITY;

  attach(target: Window): () => void
  {
    const down = (): void => {
      this.pointerHeld = true;
    };

    const up = (): void => {
      this.pointerHeld = false;
    };

    const key = (): void => {
      this.lastKeyAt = performance.now();
    };

    target.addEventListener("pointerdown", down, true);
    target.addEventListener("pointerup", up, true);
    target.addEventListener("pointercancel", up, true);
    target.addEventListener("blur", up);
    target.addEventListener("keydown", key, true);

    return () => {
      target.removeEventListener("pointerdown", down, true);
      target.removeEventListener("pointerup", up, true);
      target.removeEventListener("pointercancel", up, true);
      target.removeEventListener("blur", up);
      target.removeEventListener("keydown", key, true);
    };
  }

  busy(): boolean
  {
    return this.pointerHeld || performance.now() - this.lastKeyAt < TIP_PACING.typingMs || document.querySelector(OPEN_LAYERS) !== null;
  }
}
