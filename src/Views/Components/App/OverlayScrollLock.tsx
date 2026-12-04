import { RemoveScrollBar } from "react-remove-scroll-bar";

// Held for the app's life: each insert/removal of the shared scroll-lock stylesheet makes WebKitGTK restyle the window
export function OverlayScrollLock()
{
  return <RemoveScrollBar />;
}
