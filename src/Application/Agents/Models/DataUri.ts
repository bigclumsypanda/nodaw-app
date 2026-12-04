import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { DataUriDecoding } from "../Types/DataUriDecoding";

// Only base64 `data:` URIs: any other scheme could make NoDAW read a path or fetch a URL.
export class DataUri
{
  private static readonly PATTERN = /^data:([^,]*?);base64,([A-Za-z0-9+/\s]*={0,2})$/su;

  static decode(uri: string, maxBytes: number): DataUriDecoding
  {
    if (!uri.startsWith("data:")) {
      return { ok: false, error: "data must be a data: URI with base64 content (data:<type>;base64,<bytes>); a file on NoDAW's computer goes by path instead, links are not read" };
    }

    const match = DataUri.PATTERN.exec(uri);
    const parameters = match?.[1];
    const payload = match?.[2]?.replace(/\s+/gu, "");

    if (parameters === undefined || payload === undefined || payload.length === 0) {
      return { ok: false, error: "data must be base64 encoded: data:<type>;base64,<bytes>" };
    }

    const tooLarge = `the file is larger than ${Math.round(maxBytes / (1024 * 1024))} MB; give its path on NoDAW's computer instead (path), or add it in NoDAW's Files panel`;

    if (Math.floor((payload.length * 3) / 4) > maxBytes + 2) {
      return { ok: false, error: tooLarge };
    }

    try {
      const bytes = Base64Bytes.decode(payload);

      return bytes.byteLength > maxBytes ? { ok: false, error: tooLarge } : { ok: true, bytes, mediaType: DataUri.mediaTypeOf(parameters), name: DataUri.nameOf(parameters) };
    } catch {
      return { ok: false, error: "data is not valid base64" };
    }
  }

  private static mediaTypeOf(parameters: string): string | null
  {
    const declared = parameters.split(";")[0]?.trim().toLowerCase() ?? "";

    return declared.includes("/") ? declared : null;
  }

  private static nameOf(parameters: string): string | null
  {
    const named = parameters.split(";").find((parameter) => parameter.trim().toLowerCase().startsWith("name="));

    if (named === undefined) {
      return null;
    }

    try {
      return decodeURIComponent(named.slice(named.indexOf("=") + 1).trim()) || null;
    } catch {
      return null;
    }
  }
}
