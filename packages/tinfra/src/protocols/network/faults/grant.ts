import type { Fault } from '../../checks';
import { targetsOf } from '../../../runtime/resources';
import type { Target, Targets } from '../../../runtime/resources';
import { declaredPath, fits, hasParameter, pathOf } from './rule';
import type { Incoming, Rule } from './rule';

const params = (path: string) => declaredPath(path).split('/').filter(hasParameter);

/** The operations that fit the most closely are all allowed: `/orders/new` is not `/orders/{id}`. */
function proven({ operations = [], faults = [] }: Target, method: string, path: string): boolean {
  const fitting = operations.filter(
    (operation) =>
      operation.method.toUpperCase() === method && fits(declaredPath(operation.path), path),
  );
  const fewest = Math.min(...fitting.map((operation) => params(operation.path).length));
  const closest = fitting.filter((operation) => params(operation.path).length === fewest);
  return closest.length > 0 && closest.every(({ name }) => faults.includes(name));
}

function refusalOf(target: Target, { kind, method, path }: Rule): string | undefined {
  const { binding, faults, operations } = target;
  if (!faults?.length)
    return `Binding "${binding}" is borrowed and allows no fault: declare \`allow: { faults: [...] }\` with the operations that may get one.`;
  if (!operations?.length)
    return `Binding "${binding}" is borrowed and none of its operations is known: give it \`client: http.bind(contract)\` or \`http.bindGenerated()\`, by whose names \`allow.faults\` is read.`;
  // A catalog asks for each call that it sees.
  if (kind === 'observe' || (method && path && proven(target, method, path))) return undefined;
  return `The fault is not proven to act only on what binding "${binding}" allows (${faults.join(', ')}): select one of those operations, or its method and path.`;
}

function limitsOf({ own }: Targets, behind: readonly Target[]) {
  const declared = [
    { source: 'limits of the project', budget: own.project },
    { source: 'limits of the network binding', budget: own.limits },
    ...behind.map(({ binding, limits }) => {
      return { source: `limits of binding "${binding}"`, budget: limits };
    }),
  ];
  const inherited = [own, ...behind].flatMap((one) => one.inherited ?? []);
  return [
    ...declared.flatMap(({ source, budget }) => (budget ? [{ source, budget }] : [])),
    ...inherited,
  ];
}

/** What the project and the bindings behind a network say about its faults. */
export function grantsOf(net: object) {
  const targets = targetsOf(net);
  const behind = (service: string | undefined): readonly Target[] => {
    if (!targets) return [];
    if (service === undefined) return Object.values(targets.inputs).flat();
    return targets.inputs[`services.${service}`] ?? [];
  };
  const borrowed = (service: string | undefined) =>
    behind(service).filter((target) => target.borrowed);
  return {
    /** Whether this call may be broken. */
    permits: ({ service, method, url }: Incoming) =>
      borrowed(service).every((target) => proven(target, method, pathOf(url))),
    declared: (rule: Rule): Fault['declared'] => {
      if (!targets) return undefined;
      const guarded = borrowed(rule.service);
      return {
        limits: limitsOf(targets, behind(rule.service)),
        borrowed: guarded.length > 0,
        refusal: guarded.map((target) => refusalOf(target, rule)).find(Boolean),
      };
    },
  };
}
