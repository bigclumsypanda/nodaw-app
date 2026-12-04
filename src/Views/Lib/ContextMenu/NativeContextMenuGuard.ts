// WebKitGTK and WebView2 show navigation entries (Back, Reload) in release builds too, so this is not gated on debug builds.
export class NativeContextMenuGuard
{
  private static installed = false;

  static install(): void
  {
    if (NativeContextMenuGuard.installed || typeof document === "undefined") {
      return;
    }

    NativeContextMenuGuard.installed = true;

    document.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });
  }
}
