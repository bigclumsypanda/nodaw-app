import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

export class Sha256Hex
{
  static async of(bytes: Uint8Array): Promise<string>
  {
    const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);

    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  static text(text: string): string
  {
    return bytesToHex(sha256(new TextEncoder().encode(text)));
  }
}
