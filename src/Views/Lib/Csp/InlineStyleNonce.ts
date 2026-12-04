import { setNonce } from "react-colorful";

// Release CSP drops <style> elements created without Tauri's per-load nonce; share it with style-injecting libraries.
export class InlineStyleNonce
{
  static share(document: Document): void
  {
    const nonce = document.querySelector<HTMLStyleElement>("style[nonce]")?.nonce ?? "";

    if (nonce === "") {
      return;
    }

    setNonce(nonce);
    Reflect.set(globalThis, "__webpack_nonce__", nonce);
  }
}
