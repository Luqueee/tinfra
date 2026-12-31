import type { Binding, Problem } from '../../manifest';
import { isRecord, portProblems, problem, unknownFields } from '../fields';
import { conditionsOf } from '../readiness';
import type { Condition } from '../readiness';

type Endpoints = NonNullable<Extract<Binding, { kind: 'container' }>['endpoints']>;
type Expose = Readonly<Record<string, string>>;

const outputName = /^[a-z][A-Za-z0-9]*$/;
const protocolName = /^[a-z][a-z0-9+.-]*$/;
/** Outputs that a binding with clients adds under these names. */
const reserved = ['client', 'clients'];
const placeholders = ['host', 'port', 'address'];

function nameProblems(owner: string, code: string, name: string): Problem[] {
  return outputName.test(name) && !reserved.includes(name)
    ? []
    : [
        problem(
          code,
          `${owner}: "${name}" cannot be an output name`,
          'Use a camelCase name other than client and clients',
        ),
      ];
}

function endpointProblems(owner: string, name: string, endpoint: Endpoints[string]): Problem[] {
  if (typeof endpoint?.protocol !== 'string' || !protocolName.test(endpoint.protocol))
    return [
      problem(
        'bad-endpoint',
        `${owner}: endpoint "${name}" needs a protocol in lower case`,
        'Use { protocol: "http", port: 3000 }, or "tcp" or the protocol of the server',
      ),
    ];
  return [
    ...nameProblems(owner, 'bad-endpoint', name),
    ...unknownFields(`${owner}: endpoint "${name}"`, endpoint, ['protocol', 'port', 'hostPort']),
    // A missing port is a problem here: an endpoint without one publishes nothing.
    ...portProblems(owner, endpoint.port ?? Number.NaN),
    ...portProblems(owner, endpoint.hostPort),
  ];
}

/** Host ports that no engine can publish together. */
function hostPortProblems(owner: string, endpoints: Endpoints): Problem[] {
  const hostOf = new Map<number, number>();
  const portOf = new Map<number, number>();
  const clash = Object.values(endpoints).some(({ port, hostPort }) => {
    if (hostPort === undefined) return false;
    const taken =
      (hostOf.get(port) ?? hostPort) !== hostPort || (portOf.get(hostPort) ?? port) !== port;
    hostOf.set(port, hostPort);
    portOf.set(hostPort, port);
    return taken;
  });
  return clash
    ? [
        problem(
          'bad-endpoint',
          `${owner}: the endpoints ask for host ports that clash`,
          'Give one hostPort to each container port, and each hostPort to one container port',
        ),
      ]
    : [];
}

/** A template needs one port: the one of the endpoint with its name, or the only one there is. */
function exposeProblems(owner: string, expose: Expose, endpoints: Endpoints): Problem[] {
  const ports = new Set(Object.values(endpoints).map(({ port }) => port));
  return Object.entries(expose).flatMap(([name, template]) => {
    const problems = nameProblems(owner, 'bad-expose', name);
    if (typeof template !== 'string') {
      const hint = 'Write it as text, such as "tcp://{address}"';
      return [...problems, problem('bad-expose', `${owner}: output "${name}" is not text`, hint)];
    }
    const unknown = [...template.matchAll(/\{(\w*)\}/g)]
      .map((match) => match[1] ?? '')
      .find((word) => !placeholders.includes(word));
    if (unknown !== undefined)
      problems.push(
        problem(
          'bad-expose',
          `${owner}: output "${name}" uses {${unknown}}`,
          'Only {host}, {port} and {address} are available',
        ),
      );
    if (!Object.hasOwn(endpoints, name) && ports.size !== 1)
      problems.push(
        problem(
          'bad-expose',
          `${owner}: output "${name}" has no single port to be built from`,
          'Name it after one of the endpoints, or declare endpoints that share one port',
        ),
      );
    return problems;
  });
}

/** The TCP or HTTP check connects to the endpoint it names, or to the only port that can answer. */
function probeProblems(owner: string, ready: Condition, endpoints: Endpoints): Problem[] {
  if (ready.type !== 'tcp' && ready.type !== 'http') return [];
  const able = Object.entries(endpoints).filter(
    ([, { protocol }]) => ready.type === 'tcp' || protocol === 'http' || protocol === 'https',
  );
  const bad = (what: string, hint: string) => [problem('bad-ready', `${owner}: ${what}`, hint)];
  if (ready.endpoint !== undefined)
    return able.some(([name]) => name === ready.endpoint)
      ? []
      : bad(
          `ready.endpoint is not an endpoint the ${ready.type} check can use`,
          'Name a declared endpoint; an HTTP check needs one with the protocol http or https',
        );
  if (able.length === 0)
    return bad(
      `the ${ready.type} readiness check needs an endpoint`,
      'Declare one in endpoints, or use { type: "exec", command: [...] }',
    );
  const targets = new Set(
    able.map(([, { protocol, port }]) => (ready.type === 'http' ? `${protocol}:${port}` : port)),
  );
  return targets.size === 1
    ? []
    : bad(`several endpoints can be checked`, 'Name one in ready.endpoint');
}

/** The endpoints of a container and everything that is built from them. */
export function containerPortProblems(binding: Extract<Binding, { kind: 'container' }>): Problem[] {
  const { name, endpoints = {}, expose = {}, ready = { type: 'tcp' } } = binding;
  const shapes = [
    ...(isRecord(endpoints)
      ? []
      : [
          problem(
            'bad-endpoint',
            `${name}: endpoints is not an object of names`,
            'Use endpoints: { name: { protocol, port } }',
          ),
        ]),
    ...(isRecord(expose)
      ? []
      : [
          problem(
            'bad-expose',
            `${name}: expose is not an object of names`,
            'Use expose: { url: "tcp://{address}" }',
          ),
        ]),
  ];
  if (shapes.length > 0) return shapes;
  const declared = Object.entries(endpoints).flatMap(([key, endpoint]) =>
    endpointProblems(name, key, endpoint),
  );
  // Nothing can be said about what is built from an endpoint that is wrong itself.
  if (declared.length > 0) return declared;
  return [
    ...hostPortProblems(name, endpoints),
    ...exposeProblems(name, expose, endpoints),
    ...conditionsOf(ready).flatMap((condition) => probeProblems(name, condition, endpoints)),
  ];
}
