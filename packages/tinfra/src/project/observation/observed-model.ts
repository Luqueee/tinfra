import type { WebDiscoveryDiagnostic, WebEvidence } from '../../sources/core';
import { protectedValue } from './privacy';
import {
  assignedGroups,
  elementIdentifier,
  identifierPart,
  locatorCollision,
  shortenedGroups,
  testIdIdentifier,
} from './observed-identifiers';
import type { ObservedPage } from './observed-identifiers';

type PageCandidate = { subject: string; page: ObservedPage };
type PageGroups = Map<string, PageCandidate[]>;
type ElementsByPage = Map<ObservedPage, Map<string, ObservedPage['elements'][number][]>>;

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function sortWebDiagnostics(
  diagnostics: readonly WebDiscoveryDiagnostic[],
): WebDiscoveryDiagnostic[] {
  return diagnostics.toSorted(
    (left, right) =>
      compare(left.code, right.code) ||
      compare(left.source ?? '', right.source ?? '') ||
      compare(left.message, right.message),
  );
}

function pageIdentifier(path: string): string {
  return `page-${identifierPart(path) || 'root'}`;
}

function observedPage(fact: WebEvidence): ObservedPage | undefined {
  if (fact.kind !== 'page' || fact.provenance.kind !== 'observed' || fact.value !== true)
    return undefined;
  const path = new URL(fact.provenance.source).pathname;
  return {
    id: pageIdentifier(path),
    path,
    provenance: { kind: 'observed', source: fact.provenance.source },
    elements: [],
  };
}

function parentPage(subject: string): string | undefined {
  return /^([^#]+#page-\d+)-element-/.exec(subject)?.[1];
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function observedElement(fact: WebEvidence): ObservedPage['elements'][number] | undefined {
  if (
    fact.kind !== 'element' ||
    fact.provenance.kind !== 'observed' ||
    typeof fact.value !== 'object' ||
    fact.value === null
  )
    return undefined;
  const role: unknown = Reflect.get(fact.value, 'role');
  const name: unknown = Reflect.get(fact.value, 'name');
  const control =
    Reflect.get(fact.value, 'control') === 'textInput' ? ({ control: 'textInput' } as const) : {};
  if (nonEmpty(role) && nonEmpty(name))
    return {
      ...control,
      id: elementIdentifier(role, name),
      provenance: { kind: 'observed', source: fact.provenance.source },
      locator: { by: 'role', role, name, exact: true },
    };
  const testId: unknown = Reflect.get(fact.value, 'testId');
  if (nonEmpty(testId))
    return {
      ...control,
      id: testIdIdentifier(testId),
      provenance: { kind: 'observed', source: fact.provenance.source },
      locator: { by: 'testId', id: testId },
    };
  return undefined;
}

function pageGroups(evidence: readonly WebEvidence[]): PageGroups {
  const groups: PageGroups = new Map();
  for (const fact of evidence) {
    const page = observedPage(fact);
    if (!page) continue;
    const group = groups.get(page.id);
    const candidate = { subject: fact.subject, page };
    if (group) group.push(candidate);
    else groups.set(page.id, [candidate]);
  }
  return groups;
}

function uniquePages(groups: PageGroups) {
  const pages: ObservedPage[] = [];
  const bySubject = new Map<string, ObservedPage>();
  const diagnostics: WebDiscoveryDiagnostic[] = [];
  for (const [, group] of [...groups].toSorted(([left], [right]) => compare(left, right))) {
    const candidate = group.toSorted(
      (left, right) =>
        compare(left.page.path, right.page.path) || compare(left.subject, right.subject),
    )[0];
    if (!candidate) continue;
    if (group.length > 1) {
      diagnostics.push({
        code: 'WEB-PAGE-ID-COLLISION',
        message:
          'Observed page states share a semantic identifier; affected pages and locators were omitted.',
        source: candidate.page.path,
      });
      continue;
    }
    pages.push(candidate.page);
    bySubject.set(candidate.subject, candidate.page);
  }
  return { pages, bySubject, diagnostics };
}

function elementGroups(
  evidence: readonly WebEvidence[],
  pagesBySubject: ReadonlyMap<string, ObservedPage>,
) {
  const byPage: ElementsByPage = new Map();
  const diagnostics: WebDiscoveryDiagnostic[] = [];
  for (const fact of evidence) {
    if (fact.kind !== 'element' || fact.provenance.kind !== 'observed') continue;
    const parent = parentPage(fact.subject);
    const owner = parent === undefined ? undefined : pagesBySubject.get(parent);
    if (!owner) continue;
    const element = observedElement(fact);
    if (!element) {
      diagnostics.push({
        code: 'WEB-LOCATOR-UNSUPPORTED',
        message:
          'An observed element lacks a supported role and non-empty accessible name or test identifier; its locator was omitted.',
        source: owner.path,
      });
      continue;
    }
    const groups: Map<string, ObservedPage['elements'][number][]> =
      byPage.get(owner) ?? new Map<string, ObservedPage['elements'][number][]>();
    const group = groups.get(element.id);
    if (group) group.push(element);
    else groups.set(element.id, [element]);
    byPage.set(owner, groups);
  }
  return { byPage, diagnostics };
}

function attachPageElements(
  page: ObservedPage,
  groups: Map<string, ObservedPage['elements'][number][]>,
  diagnostics: WebDiscoveryDiagnostic[],
) {
  const shortened = shortenedGroups(page, groups, diagnostics);
  for (const [id, group] of shortened) {
    if (group.length > 1 && group.some((element) => element.locator.by === 'testId')) {
      diagnostics.push(locatorCollision(id, page));
      shortened.delete(id);
    }
  }
  const assigned = assignedGroups(shortened);
  for (const [id, group] of assigned) {
    if (group.length > 1) diagnostics.push(locatorCollision(id, page));
    else if (group[0]) page.elements.push(group[0]);
  }
  page.elements.sort((left, right) => compare(left.id, right.id));
}

function attachUniqueElements(pages: readonly ObservedPage[], byPage: ElementsByPage) {
  const diagnostics: WebDiscoveryDiagnostic[] = [];
  for (const page of pages) {
    const groups = byPage.get(page) ?? new Map<string, ObservedPage['elements'][number][]>();
    attachPageElements(page, groups, diagnostics);
  }
  return diagnostics;
}

export function observedPages(
  evidence: readonly WebEvidence[],
  contains?: (text: string) => boolean,
) {
  const pageResult = uniquePages(pageGroups(evidence));
  const elementResult = elementGroups(evidence, pageResult.bySubject);
  const diagnostics = [
    ...pageResult.diagnostics,
    ...elementResult.diagnostics,
    ...attachUniqueElements(pageResult.pages, elementResult.byPage),
  ];
  if (!contains) return { pages: pageResult.pages, diagnostics: sortWebDiagnostics(diagnostics) };
  const pages = pageResult.pages.filter((page) => !contains(page.id));
  let omitted = pages.length !== pageResult.pages.length;
  for (const page of pages) {
    const retained = page.elements.filter((element) => !contains(element.id));
    omitted ||= retained.length !== page.elements.length;
    page.elements.splice(0, page.elements.length, ...retained);
  }
  const safeDiagnostics = diagnostics.filter((item) => !protectedValue(item, contains));
  if (omitted || safeDiagnostics.length !== diagnostics.length)
    safeDiagnostics.push({
      code: 'WEB-PROTECTED-OMITTED',
      message: 'Protected discovery data was omitted.',
    });
  return { pages, diagnostics: sortWebDiagnostics(safeDiagnostics) };
}

export function routeCandidate(fact: WebEvidence) {
  const value = fact.value;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Unsupported route evidence');
  return {
    subject: fact.subject,
    ...('file' in value ? { file: value.file } : {}),
    route: {
      pattern: 'pattern' in value ? value.pattern : undefined,
      parameters: 'parameters' in value ? value.parameters : undefined,
    },
    provenance: fact.provenance,
  };
}
