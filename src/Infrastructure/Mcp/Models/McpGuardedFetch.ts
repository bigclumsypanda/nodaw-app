import type { FetchLike } from "@modelcontextprotocol/client";

import { MCP_MAX_HTTP_RESPONSE_BYTES } from "@/Application/Mcp/Config/McpConfig";

export class McpGuardedFetch
{
  static create(inner?: FetchLike, maxBytes: number = MCP_MAX_HTTP_RESPONSE_BYTES): FetchLike
  {
    const base = inner ?? ((url: string | URL, init?: RequestInit) => globalThis.fetch(url, init));

    return async (url: string | URL, init?: RequestInit): Promise<Response> => {
      const requestUrl = new URL(typeof url === "string" ? url : url.toString());
      const response = await base(requestUrl, { ...init, credentials: "omit" });
      const responseOrigin = McpGuardedFetch.origin(response);

      if (responseOrigin !== null && responseOrigin !== requestUrl.origin) {
        throw new Error("remote MCP request was redirected to a different origin; redirect blocked");
      }

      return McpGuardedFetch.bound(response, maxBytes);
    };
  }

  private static bound(response: Response, maxBytes: number): Response
  {
    if (response.body === null) {
      return response;
    }

    let total = 0;

    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller)
      {
        total += chunk.byteLength;

        if (total > maxBytes) {
          controller.error(new Error("remote MCP response exceeds the size limit"));

          return;
        }

        controller.enqueue(chunk);
      },
    });

    return new Response(response.body.pipeThrough(counter), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }

  // The native transport follows redirects without setting `redirected`; compare the final URL's origin.
  private static origin(response: Response): string | null
  {
    if (response.url.length === 0) {
      return null;
    }

    try {
      return new URL(response.url).origin;
    } catch {
      return null;
    }
  }
}
