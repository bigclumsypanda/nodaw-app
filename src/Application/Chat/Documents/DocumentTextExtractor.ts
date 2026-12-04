import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import type { DocumentTextLimits } from "../Interfaces/DocumentTextLimits";

export class DocumentTextExtractor
{
  static async extract(bytes: Uint8Array, mediaType: string, limits: DocumentTextLimits): Promise<string>
  {
    return mediaType === "application/pdf" ? DocumentTextExtractor.pdfText(bytes, limits) : DocumentTextExtractor.plainText(bytes);
  }

  private static plainText(bytes: Uint8Array): string
  {
    if (bytes.includes(0)) {
      throw new Error("decode-failed");
    }

    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
    } catch {
      throw new Error("decode-failed");
    }
  }

  private static async pdfText(bytes: Uint8Array, limits: DocumentTextLimits): Promise<string>
  {
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
      throw new Error("signature-mismatch");
    }

    try {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      // pdf.js takes ownership of the buffer it is given; the caller keeps its bytes.
      const task = pdfjs.getDocument({ data: bytes.slice() });
      const document = await task.promise;

      try {
        const pages: string[] = [];
        let length = 0;

        for (let pageNumber = 1; pageNumber <= Math.min(document.numPages, limits.maxPages); pageNumber++) {
          const page = await document.getPage(pageNumber);
          const content = await page.getTextContent();
          const text = content.items.map((item) => "str" in item ? item.str : "").join(" ").trim();

          if (text.length > 0) {
            pages.push(`[Page ${pageNumber}]\n${text}`);
            length += text.length;
          }

          if (length >= limits.maxChars) {
            break;
          }
        }

        return pages.join("\n\n");
      } finally {
        await task.destroy();
      }
    } catch {
      throw new Error("decode-failed");
    }
  }
}
