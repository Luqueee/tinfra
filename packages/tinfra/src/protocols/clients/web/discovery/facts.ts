import type { WebDiscoveryDiagnostic, WebEvidence } from '../../../../sources/core';
import type { WebPageFacts } from '../driver';
import type { WebObservationNotice } from './model';

export interface Crawl {
  readonly notice: WebObservationNotice;
  readonly origin: string;
  readonly containsProtected: (text: string) => boolean;
  readonly evidence: WebEvidence[];
  readonly diagnostics: WebDiscoveryDiagnostic[];
  readonly queue: { url: string; depth: number }[];
  pageCount: number;
  readonly seen: Set<string>;
}

/** Public evidence never contains URL credentials, query parameters, or fragments. */
export function publicUrl(raw: string): string {
  const url = new URL(raw);
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  return url.href;
}

export function diagnostic(crawl: Crawl, code: string, message: string, source?: string): void {
  const safeSource = source === undefined ? undefined : publicUrl(source);
  crawl.diagnostics.push({
    code,
    message,
    ...(safeSource === undefined || crawl.containsProtected(safeSource)
      ? {}
      : { source: safeSource }),
  });
}

function elementCounts(crawl: Crawl, elements: WebPageFacts['elements'], url: string) {
  const counts = new Map<string, number>();
  for (const element of elements) {
    if (crawl.containsProtected(element.role) || crawl.containsProtected(element.name)) continue;
    const key = JSON.stringify([element.role, element.name]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const count of counts.values()) {
    if (count > 1)
      diagnostic(
        crawl,
        'WEB-LOCATOR-AMBIGUOUS',
        'A semantic locator matched multiple elements.',
        url,
      );
  }
  return counts;
}
type ElementTarget = { readonly url: string; readonly source: string; readonly subject: string };

function recordTestIds(
  crawl: Crawl,
  target: ElementTarget,
  testIds: NonNullable<WebPageFacts['testIds']>,
  counts: ReadonlyMap<string, number>,
): void {
  for (const candidate of testIds.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (
      crawl.containsProtected(candidate.id) ||
      (candidate.role !== undefined && crawl.containsProtected(candidate.role)) ||
      (candidate.name !== undefined && crawl.containsProtected(candidate.name))
    ) {
      diagnostic(crawl, 'WEB-PROTECTED-OMITTED', 'A protected element was omitted.', target.url);
      continue;
    }
    if (
      candidate.role &&
      candidate.name &&
      counts.get(JSON.stringify([candidate.role, candidate.name])) === 1
    )
      continue;
    const key = JSON.stringify(['testId', candidate.id]);
    crawl.evidence.push({
      kind: 'element',
      subject: `${target.subject}-element-${encodeURIComponent(key)}`,
      value: { testId: candidate.id, ...(candidate.control ? { control: 'textInput' } : {}) },
      provenance: { kind: 'observed', source: target.source },
    });
  }
}

export function recordElements(
  crawl: Crawl,
  target: ElementTarget,
  elements: WebPageFacts['elements'],
  testIds: NonNullable<WebPageFacts['testIds']>,
): void {
  const counts = elementCounts(crawl, elements, target.url);
  for (const element of elements) {
    if (crawl.containsProtected(element.role) || crawl.containsProtected(element.name)) {
      diagnostic(crawl, 'WEB-PROTECTED-OMITTED', 'A protected element was omitted.', target.url);
      continue;
    }
    const key = JSON.stringify([element.role, element.name]);
    if (counts.get(key) !== 1) continue;
    crawl.evidence.push({
      kind: 'element',
      subject: `${target.subject}-element-${encodeURIComponent(key)}`,
      value: {
        role: element.role,
        name: element.name,
        ...(element.control ? { control: element.control } : {}),
      },
      provenance: { kind: 'observed', source: target.source },
    });
  }
  recordTestIds(crawl, target, testIds, counts);
}
