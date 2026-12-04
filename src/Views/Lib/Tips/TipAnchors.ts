import type { TipDefinition } from "@/Application/Tips/Interfaces/TipDefinition";

export class TipAnchors
{
  static find(anchor: string, key: string | null): HTMLElement | null
  {
    const marked = document.querySelectorAll<HTMLElement>("[data-tip-anchor]");

    return Array.from(marked).find((element) => element.dataset["tipAnchor"] === anchor && (key === null || element.dataset["tipKey"] === key)) ?? null;
  }

  static destination(name: string): HTMLElement | null
  {
    const marked = document.querySelectorAll<HTMLElement>("[data-tip-target]");

    return Array.from(marked).find((element) => element.dataset["tipTarget"] === name) ?? null;
  }

  static place(tip: TipDefinition, keys: readonly string[]): string | null
  {
    if (keys.length === 0) {
      const element = TipAnchors.find(tip.anchor, null);

      return element !== null && TipAnchors.visible(element) ? "" : null;
    }

    return keys.find((key) => {
      const element = TipAnchors.find(tip.anchor, key);

      return element !== null && TipAnchors.visible(element);
    }) ?? null;
  }

  static present(element: HTMLElement): boolean
  {
    return element.isConnected && element.closest("[hidden], [inert]") === null && element.getClientRects().length > 0;
  }

  static visible(element: HTMLElement): boolean
  {
    if (!TipAnchors.present(element)) {
      return false;
    }

    const rect = element.getBoundingClientRect();

    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
  }
}
