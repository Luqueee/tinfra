/**
 * Capture limits. Admission (`budget.ts`), the browser-side buffers of each adapter, and the deadline of
 * `page.observe` all depend on them.
 */
export const captureLimits = Object.freeze({
  /** Decompressed bytes of one body in one direction: the cap of the HTTP client's decoder. */
  maxBodyBytes: 1024 * 1024,
  /** Body bytes reserved at once by every open observation of one worker. */
  maxReservedBytes: 8 * 1024 * 1024,
  /** The browser's own buffer per slot, in bodies: request, raw response and its UTF-16 form. */
  browserBufferFactor: 4,
  /** Events kept while their request is not yet known. The oldest are discarded. */
  maxPendingEvents: 1024,
  /** Action, exchanges and validation together, unless `timeoutMs` says otherwise. */
  timeoutMs: 30_000,
});
