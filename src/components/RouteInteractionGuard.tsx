import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * Radix dialogs/popovers set `pointer-events: none` on <body> while they are
 * open, and vaul drawers can leave `position`/`top` styles on <body>. If a
 * route change unmounts one of these overlays mid-animation (e.g. confirming an
 * order and navigating straight to Pack & Check, or unlocking a PIN dialog that
 * navigates), the cleanup can be skipped and the whole next page stops
 * responding to taps until the user navigates again.
 *
 * After every navigation we check whether any modal overlay is still open; if
 * none is, we remove those leftover body locks so every button on the new page
 * is interactive immediately.
 */
export function RouteInteractionGuard() {
  const location = useLocation();

  useEffect(() => {
    // Wait for exit animations of the previous page's overlays to finish
    const timer = window.setTimeout(() => {
      const openOverlay = document.querySelector(
        '[role="dialog"][data-state="open"], [vaul-drawer][data-state="open"]',
      );
      if (openOverlay) return;

      const body = document.body;
      if (body.style.pointerEvents === "none") {
        body.style.pointerEvents = "";
      }
      if (body.style.position === "fixed") {
        body.style.position = "";
        body.style.top = "";
        body.style.left = "";
        body.style.right = "";
        body.style.height = "";
      }
      body.removeAttribute("data-scroll-locked");
    }, 350);

    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  return null;
}
