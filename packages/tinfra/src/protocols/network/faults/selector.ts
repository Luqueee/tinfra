import { invalid } from '../proxy/invalid';
import type { HttpFaultSeen, HttpFaultsOptions } from './model';
import { declaredPath } from './rule';
import type { AnyWhen, Rule } from './rule';

/** A selector once its types have been checked. */
export interface Selector {
  readonly operation?: { readonly method: string; readonly path: string };
  readonly method?: string;
  readonly path?: string;
  readonly service?: string;
  readonly status?: number;
  readonly delayMs?: number;
  readonly when?: AnyWhen['test'];
}

function serviceOf({ service }: Selector, services: readonly string[]): string | undefined {
  if (service === undefined) {
    if (services.length === 1) return services[0];
    throw invalid(`This network has several services: name one of ${services.join(', ')}`);
  }
  if (services.includes(service)) return service;
  throw invalid(`"${service}" is not a service of this network`);
}

const answers = (status: number) => Number.isInteger(status) && status >= 200 && status <= 599;

function validate(kind: HttpFaultSeen['fault'], selector: Selector): void {
  const { operation, method, path, status, delayMs = 0 } = selector;
  if (operation && (method ?? path) !== undefined) {
    throw invalid('Select by "operation" or by "method" and "path", not both');
  }
  if (status === undefined ? kind === 'respond' : !answers(status)) {
    throw invalid('"status" must be a whole number from 200 to 599');
  }
  if (kind === 'latency' && !(Number.isFinite(delayMs) && delayMs > 0)) {
    throw invalid('"delayMs" must be a positive number of milliseconds');
  }
}

export function ruleOf(
  kind: HttpFaultSeen['fault'],
  selector: Selector,
  services: readonly string[],
  options: HttpFaultsOptions,
): Omit<Rule, 'once'> {
  validate(kind, selector);
  const { operation } = selector;
  const method = operation?.method ?? selector.method;
  const path = operation ? declaredPath(operation.path) : selector.path;
  if (path !== undefined && !path.startsWith('/')) throw invalid('"path" must start with "/"');
  const { status, delayMs, when = options.when } = selector;
  const service = serviceOf(selector, services);
  return { kind, service, method: method?.toUpperCase(), path, status, delayMs, when };
}
