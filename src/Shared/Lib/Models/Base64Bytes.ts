export class Base64Bytes
{
  // Chunked so large recordings do not overflow the argument limit of `String.fromCharCode`.
  static encode(bytes: Uint8Array): string
  {
    const chunk = 32_768;
    let binary = "";

    for (let offset = 0; offset < bytes.length; offset += chunk) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
    }

    return btoa(binary);
  }

  static decode(base64: string): Uint8Array
  {
    return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  }
}
