/** Verbose logging for the Wayland backends. Enable with EE2_DEBUG=1. */
export function debugLog(...args: unknown[]) {
  if (process.env.EE2_DEBUG) console.log(...args);
}
