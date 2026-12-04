import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";

import { STRIP_HEIGHT, STRIP_WIDTH } from "../Config/ListenStripConfig";
import { ToolErrorMessage } from "./ToolErrorMessage";

export class ListenStripImage
{
  static async render(
    port: AnalysisPort | undefined,
    svg: string,
  ): Promise<{ readonly image: { readonly mediaType: string; readonly dataBase64: string; readonly width: number; readonly height: number } | null; readonly failure: string | null }>
  {
    if (port === undefined) {
      return { image: null, failure: null };
    }

    try {
      const rendered = await port.renderInternalImage({ svg, width: STRIP_WIDTH, height: STRIP_HEIGHT });

      return { image: { mediaType: "image/png", dataBase64: rendered.pngBase64, width: rendered.width, height: rendered.height }, failure: null };
    } catch (error) {
      return { image: null, failure: `image render failed: ${ToolErrorMessage.of(error, 160)}` };
    }
  }
}
