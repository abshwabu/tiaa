declare global {
  interface Window {
    plausible?: (
      eventName: string,
      options?: { props?: Record<string, string | number | boolean> }
    ) => void;
  }
}

export function trackEvent(
  eventName: string,
  props?: Record<string, string | number | boolean>
): void {
  if (typeof window === "undefined" || typeof window.plausible !== "function") {
    return;
  }
  try {
    window.plausible(eventName, props ? { props } : undefined);
  } catch {
    // Ignore analytics errors
  }
}
