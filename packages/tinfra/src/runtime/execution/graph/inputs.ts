import { TinfraError } from '../../errors';
import { mapRefs, refTarget } from '../../resources';
import type { Environment, Resource } from '../../resources';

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
