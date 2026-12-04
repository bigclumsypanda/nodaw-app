// WebKitGTK (Linux/Wayland) does not expose a copied bitmap to `ClipboardEvent`; this port reads it natively.

export interface ClipboardImage
{
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
}
