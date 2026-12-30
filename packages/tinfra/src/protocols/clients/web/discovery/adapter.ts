import { Data, Effect } from 'effect';
import type { WebDiscoveryAdapter, WebDiscoveryDiagnostic } from '../../../../sources/core';
import type { WebDriver } from '../driver';
import { crawlWeb } from './crawl';
import { publicUrl } from './facts';
import type { WebObservationLimits, WebObservationNotice, WebObservationOptions } from './model';

class WebObservationError extends Data.TaggedError('WebObservationError')<{
  readonly message: string;
}> {}

function observationTarget(target: string): URL {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    throw new WebObservationError({ message: 'Observation target must be an absolute HTTP URL.' });
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password)
    throw new WebObservationError({
      message: 'Observation target must be an HTTP URL without credentials.',
    });
  url.hash = '';
  return url;
}

function observationLimits(options: WebObservationOptions): Required<WebObservationLimits> {
  const defaults: Required<WebObservationLimits> = {
    pages: 25,
    depth: 2,
    timeMs: 30_000,
    elements: 200,
    links: 100,
  };
  const limits = { ...defaults, ...options.limits };
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < (key === 'depth' ? 0 : 1))
      throw new WebObservationError({ message: `Invalid observation limit: ${key}` });
  }
  return limits;
}

function noticeFor(options: WebObservationOptions): WebObservationNotice {
  const url = observationTarget(options.target);
  const limits = observationLimits(options);
  if (typeof options.consent !== 'function')
    throw new WebObservationError({ message: 'Explicit observation consent is required.' });
  return {
    target: options.containsProtected?.(publicUrl(url.href)) ? '[protected]' : publicUrl(url.href),
    limits,
    risks:
      'Normal JavaScript and browser requests of any method, including third-party requests, can cause real effects or disclose data. If native AX data is used, it may contain sensitive names: raw replies exist only transiently in local controller memory and are filtered immediately, never logged or persisted. Filtered visible names and URL path segments can still be sensitive. Page, depth, time, element and link limits do not impose hard CPU or memory budgets or OS isolation. Tinfra is not a security sandbox, does not restrict traffic, and never clicks, fills or submits controls.',
    coverage:
      'A role-and-name locator is unique only in the captured page state; uniqueness and element identity are not guaranteed in other states or later. A dedicated browser is used and closed when observation ends. Depending on the driver, pages may be inspected after DOMContentLoaded without waiting for all resources to load. Only selected anchor links on the initial origin are explored. External redirects can reach their destination but are not inspected. A conservative subset of native controls and explicit roles is enumerated; unsupported names and dynamic content may be missed. URL query parameters and fragments are omitted from the notice and results but preserved for navigation. This is not network or host containment.',
  };
}

function noticeDiagnostic(notice: WebObservationNotice): WebDiscoveryDiagnostic {
  return {
    code: 'WEB-OBSERVATION-NOTICE',
    source: notice.target,
    message: `${notice.risks} ${notice.coverage} Limits: ${JSON.stringify(notice.limits)}`,
  };
}

function protectedError(error: unknown, contains: (text: string) => boolean): boolean {
  const seen = new Set<Error>();
  while (error instanceof Error && !seen.has(error)) {
    seen.add(error);
    if (contains(error.message) || contains(error.stack ?? '')) return true;
    error = error.cause;
  }
  return error !== undefined;
}

function protectFailure<T>(promise: Promise<T>, contains?: (text: string) => boolean): Promise<T> {
  return promise.catch((error: unknown) => {
    if (contains && protectedError(error, contains))
      throw new WebObservationError({
        message: 'Live web observation failed; details withheld for privacy.',
      });
    throw error;
  });
}

/**
 * Creates an explicitly authorized N0 adapter for a borrowed running application.
 *
 * The consent callback receives the target, risks and effective limits before any browser starts.
 * JavaScript and browser traffic run normally and may cause effects or disclose data; no controls
 * are clicked, filled or submitted. Results omit URL credentials, query and fragment, but paths
 * and visible names can contain sensitive data. The application is never stopped.
 *
 * @param driver - Portable browser driver; both built-in drivers implement the same contract.
 * @param options - Target, bounds and explicit consent callback.
 * @returns An uncached discovery adapter; its evidence is observed, never authoritative.
 * @throws If the target, limits or consent callback are invalid. Discovery can also reject on
 * browser failure or cancellation through the resolver's signal.
 * @example
 * ```ts
 * const adapter = sourceAdapters.observeWeb(playwright(), {
 *   target: 'http://localhost:3000/',
 *   consent: (notice) => askForConsent(notice),
 * });
 * ```
 */
export function observeWebAdapter(
  driver: WebDriver,
  options: WebObservationOptions,
): WebDiscoveryAdapter {
  const notice = noticeFor(options);
  const authorized = new WeakSet<object>();
  return {
    id: 'web-observation',
    level: 'N0',
    detect: async (context) => {
      const consent = await Effect.runPromise(
        Effect.tryPromise({
          try: () => Promise.resolve(options.consent(notice)),
          catch: (error) => error,
        }),
        { signal: context.signal },
      );
      const approved = Object.is(consent, true);
      if (approved) authorized.add(context);
      return {
        matched: approved,
        diagnostics: approved
          ? []
          : [
              noticeDiagnostic(notice),
              { code: 'WEB-CONSENT-DENIED', message: 'Live observation was not authorized.' },
            ],
      };
    },
    discover: async (context) => {
      if (!authorized.delete(context))
        throw new WebObservationError({
          message: 'Observation consent has not been granted for this discovery.',
        });
      const result = await protectFailure(
        Effect.runPromise(crawlWeb(driver, notice, options.target, options.containsProtected), {
          signal: context.signal,
        }),
        options.containsProtected,
      );
      return {
        evidence: result.evidence,
        diagnostics: [noticeDiagnostic(notice), ...result.diagnostics],
      };
    },
  };
}
