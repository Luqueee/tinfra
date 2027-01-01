import { Effect, Result } from 'effect';
import { attempt } from './effect';
import type { WebPage, WebPageFactLimits } from './model';

export class InconclusiveDiscovery extends Error {}

export class StaleSemanticNode extends InconclusiveDiscovery {
  constructor() {
    super('The page changed during semantic discovery; uniqueness is inconclusive.');
  }
}

function links(limit: number) {
  const found: string[] = [];
  const budget = Math.min(limit * 100, 100_000);
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ALL);
  let scanned = 0;
  while (walker.nextNode()) {
    if (scanned++ === budget) return { links: found, linksTruncated: true };
    const node = walker.currentNode;
    if (!(node instanceof HTMLAnchorElement) || !node.hasAttribute('href')) continue;
    if (found.length === limit) return { links: found, linksTruncated: true };
    found.push(node.href);
  }
  const truncated = false;
  return { links: found, linksTruncated: truncated };
}

/** Builds a self-contained browser expression; page evaluation cannot capture module closures. */
export function pageEnumeration(limits: WebPageFactLimits): string {
  if (
    !Number.isSafeInteger(limits.elements) ||
    limits.elements < 1 ||
    !Number.isSafeInteger(limits.links) ||
    limits.links < 1
  )
    throw new RangeError('Page fact limits must be positive safe integers.');
  return `(${links.toString()})(${limits.links})`;
}

export type SemanticFact = {
  role: string;
  name: string;
  control?: 'textInput';
  testId?: string;
  testIdCount?: number;
};

export interface SemanticScan {
  readonly length: number;
  readonly truncated?: boolean;
  read(index: number): Promise<readonly SemanticFact[]>;
  close(): Promise<void>;
}

export interface SemanticSource {
  open(): Promise<SemanticScan>;
}
const controlOf = ({ control }: SemanticFact) => (control ? { control } : {});

function verifyTestIds(facts: readonly SemanticFact[]) {
  const idCounts = new Map<string, number>();
  for (const fact of facts)
    if (fact.testId) idCounts.set(fact.testId, (idCounts.get(fact.testId) ?? 0) + 1);
  const testIds: { id: string; role?: string; name?: string; control?: 'textInput' }[] = [];
  let ambiguous = false;
  for (const fact of facts) {
    if (fact.testId === undefined) continue;
    if (!fact.testId || fact.testIdCount !== 1 || idCounts.get(fact.testId) !== 1) {
      ambiguous = true;
      continue;
    }
    testIds.push({
      id: fact.testId,
      ...(fact.role ? { role: fact.role, name: fact.name } : {}),
      ...controlOf(fact),
    });
  }
  return { testIds, ambiguous };
}

function semanticGroups(facts: readonly SemanticFact[]) {
  const groups = new Map<string, SemanticFact[]>();
  for (const fact of facts) {
    if (!fact.role) continue;
    const key = JSON.stringify([fact.role, fact.name]);
    const group = groups.get(key) ?? [];
    group.push(fact);
    groups.set(key, group);
  }
  return groups;
}

function verifyFacts(
  facts: readonly SemanticFact[],
  count: (fact: SemanticFact) => Promise<number>,
) {
  return Effect.gen(function* () {
    const groups = semanticGroups(facts);
    const verified: SemanticFact[] = [];
    let ambiguous = false;
    for (const group of groups.values()) {
      const fact = group[0];
      if (!fact) continue;
      const result = yield* Effect.result(attempt(() => count(fact)));
      if (Result.isFailure(result)) continue;
      if (result.success > 1) ambiguous = true;
      else if (result.success === 1 && group.length === 1)
        verified.push({ role: fact.role, name: fact.name, ...controlOf(fact) });
    }
    const ids = verifyTestIds(facts);
    return { elements: verified, testIds: ids.testIds, ambiguous: ambiguous || ids.ambiguous };
  });
}

function scanSemanticFacts(
  source: SemanticSource,
  limit: number,
  count: (fact: SemanticFact) => Promise<number>,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const scan = yield* Effect.acquireRelease(
        attempt(() => source.open()),
        (value) => Effect.ignore(attempt(() => value.close())),
      );
      if (scan.truncated) return { elements: [], elementsTruncated: true };
      const facts: SemanticFact[] = [];
      for (let index = 0; index < scan.length; index += 1) {
        const found = yield* attempt(() => scan.read(index));
        for (const fact of found) {
          if (facts.length === limit) return { elements: [], elementsTruncated: true };
          facts.push(fact);
        }
      }
      return { ...(yield* verifyFacts(facts, count)), elementsTruncated: false };
    }),
  );
}

export function semanticFacts(
  source: SemanticSource,
  limit: number,
  count: (fact: SemanticFact) => Promise<number>,
) {
  return Effect.gen(function* () {
    const first = yield* Effect.result(scanSemanticFacts(source, limit, count));
    if (Result.isSuccess(first)) return first.success;
    if (!(first.failure instanceof StaleSemanticNode)) return yield* Effect.fail(first.failure);
    return yield* scanSemanticFacts(source, limit, count);
  });
}

const navigations = new WeakMap<WebPage, WebPage['goto']>();

export function registerObservationNavigation<T extends WebPage>(
  page: T,
  goto: WebPage['goto'],
): T {
  navigations.set(page, goto);
  return page;
}

export function navigateForObservation(
  page: WebPage,
  url: string,
  signal: AbortSignal,
): Promise<void> {
  const navigate = navigations.get(page);
  return navigate ? navigate(url, { signal }) : page.goto(url, { signal });
}
