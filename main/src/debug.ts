/** Verbose logging for the Wayland backends. Enable with APT_DEBUG=1. */
export function debugLog(...args: unknown[]) {
  if (process.env.APT_DEBUG) console.log(...args)
}
