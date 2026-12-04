// Styling ::-webkit-scrollbar makes WebKit drop overlay bars for space-reserving ones; only such engines get thin bars.
export class ScrollbarStyle
{
  static apply(document: Document): void
  {
    const reservesSpace = ScrollbarStyle.reservesSpace(document);

    document.documentElement.dataset.scrollbars = reservesSpace ? "thin" : "overlay";
  }

  private static reservesSpace(document: Document): boolean
  {
    const probe = document.createElement("div");

    probe.style.cssText = "position:absolute;top:-9999px;left:-9999px;width:100px;height:100px;overflow:scroll;visibility:hidden";
    document.body.append(probe);

    const reserved = probe.offsetWidth - probe.clientWidth > 0;

    probe.remove();

    return reserved;
  }
}
