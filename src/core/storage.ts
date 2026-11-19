/** Runs `action` and returns its result, or `undefined` if it throws. */
export function attempt<T>(action: () => T): T | undefined {
  try {
    return action();
  } catch {
    return undefined;
  }
}

/**
 * Returns the browser storage, or `undefined` where it is unavailable
 * (e.g. Safari private mode or a sandboxed iframe, where merely reading it throws).
 */
export function getStorage(kind: 'local' | 'session'): Storage | undefined {
  return attempt(() => (kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage));
}
