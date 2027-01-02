import { TinfraError } from '../../errors';
import { declaredOf, FORWARDS, isBorrowed, mapRefs, refsOf, refTarget } from '../../resources';
import type { Environment, Forwarding, Input, Resource, Target, Targets } from '../../resources';

type Outputs = Readonly<Record<string, string>>;

/** What the references of one resource are resolved from. */
interface Sources {
  readonly ids: ReadonlyMap<object, string>;
  readonly environment: Environment;
}

/** A loopback host, on its own or inside an address. */
const loopback = /(?<![\w.-])(?:127(?:\.\d{1,3}){3}|localhost|\[::1\]|::1)(?![\w.-])/i;

/** A container with a network of its own, where a loopback address is the container itself. */
function isBridged({ provider, config }: Resource): boolean {
  if (provider.kind !== 'container') return false;
  const network: unknown = Reflect.get(Object(config), 'network');
  return network !== 'host';
}

function unreachable(consumer: string, variable: string, output: string, target: string) {
  return new TinfraError(
    'unreachable_address',
    `Binding "${consumer}", env "${variable}": output "${output}" of "${target}" is a loopback ` +
      `address of this machine, and inside a container on a bridged network it is the container ` +
      `itself. Set network: 'host' on "${consumer}" (needs a Linux engine). If only a browser ` +
      'uses the address, write its host yourself and reference the port: ' +
      "template`http://localhost:${ref(webPort, 'port')}`.",
  );
}

/**
 * The inputs of `resource` with every reference replaced. An address that the resource could not
 * reach is refused here, before it starts: only a referenced output counts, never a literal.
 */
export function resolvedInputs(
  { ids, environment }: Sources,
  { id, resource }: { readonly id: string; readonly resource: Resource },
  outputs: Readonly<Record<string, Outputs>>,
): Record<string, string> {
  const bridged = isBridged(resource);
  const inputs: Record<string, string> = {};
  for (const [key, value] of Object.entries(resource.inputs)) {
    inputs[key] = mapRefs(value, (reference) => {
      const target = refTarget(reference, ids, environment);
      const output = target === undefined ? undefined : outputs[target]?.[reference.output];
      if (target === undefined || output === undefined)
        throw new Error('Referenced resource output is missing');
      if (bridged && loopback.test(output)) throw unreachable(id, key, reference.output, target);
      return output;
    });
  }
  return inputs;
}

/**
 * What one input refers to, also behind resources that only pass calls on: a caller of those
 * reaches it, so what was declared about it counts as for a direct reference.
 */
function behindOf(sources: Sources, input: Input): Target[] {
  return refsOf(input).flatMap((reference): Target[] => {
    const binding = refTarget(reference, sources.ids, sources.environment);
    const target = binding === undefined ? undefined : sources.environment[binding];
    if (binding === undefined || !target) return [];
    const own = { ...declaredOf(target), binding, borrowed: isBorrowed(target) };
    const provider: Resource['provider'] & Forwarding = target.provider;
    const key = provider[FORWARDS]?.(reference.output);
    const further = key === undefined ? undefined : target.inputs[key];
    return further === undefined ? [own] : [own, ...behindOf(sources, further)];
  });
}

const says = ({ borrowed, limits, inherited, faults }: Target) =>
  borrowed || [limits, inherited, faults].some(Boolean);

/**
 * What was declared about `resource` and about what its inputs refer to, if that says anything:
 * a declaration, or a borrowed target.
 */
export function inputTargets(sources: Sources, resource: Resource): Targets | undefined {
  const own = declaredOf(resource);
  const inputs: Record<string, readonly Target[]> = {};
  for (const [key, value] of Object.entries(resource.inputs))
    inputs[key] = behindOf(sources, value);
  const telling =
    Object.values(own).some((value) => value !== undefined) ||
    Object.values(inputs).some((behind) => behind.some(says));
  return telling ? { own, inputs } : undefined;
}

/** `targets` with the operations that generated code knows, where a grant needs them. */
async function withOperations(target: Target): Promise<Target> {
  const { borrowed, generated = [], operations = [] } = target;
  if (!borrowed || generated.length === 0) return target;
  const read = await Promise.all(generated.map((load) => load()));
  return { ...target, operations: [...operations, ...read.flat()] };
}

/** What `inputTargets` says, ready to be asked. It fails as a missing or stale contract does. */
export async function declaredTargets(
  sources: Sources,
  resource: Resource,
): Promise<Targets | undefined> {
  const targets = inputTargets(sources, resource);
  if (!targets) return undefined;
  const inputs = await Promise.all(
    Object.entries(targets.inputs).map(
      async ([key, behind]) => [key, await Promise.all(behind.map(withOperations))] as const,
    ),
  );
  return { own: targets.own, inputs: Object.fromEntries(inputs) };
}
