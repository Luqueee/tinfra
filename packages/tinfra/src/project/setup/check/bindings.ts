import type { Binding, Problem } from '../manifest';
import { commandProblems, envProblems, isRecord, problem, unknownFields } from './fields';
import { pathProblem } from './naming';
import { containerPortProblems, listenProblems } from './ports';
import { readyProblems } from './readiness';
import type { Condition } from './readiness';
import { supportedEngines } from './references';

const fields: Readonly<Record<Binding['kind'], readonly string[]>> = {
  service: ['name', 'kind', 'cwd', 'listen', 'command', 'env', 'ready', 'webClient'],
  container: ['name', 'kind', 'image', 'build', 'endpoints', 'env', 'command', 'ready', 'expose'],
  database: ['name', 'kind', 'engine', 'container', 'database', 'isolate'],
};

function compact(items: readonly (Problem | undefined)[]): Problem[] {
  return items.filter((item): item is Problem => item !== undefined);
}

/** The image of a database: anything else would silently leave the default one in use. */
function imageProblems(owner: string, container: unknown): Problem[] {
  if (container === undefined) return [];
  const bad = {
    code: 'bad-image',
    message: `${owner}: container takes the image as { image: "name:tag" }`,
    hint: 'Give container.image as a non-empty string, or remove container',
  };
  if (!isRecord(container)) return [bad];
  const { image } = container;
  return [
    ...unknownFields(`${owner}: container`, container, ['image']),
    ...compactIf(image !== undefined && (typeof image !== 'string' || image === ''), bad),
  ];
}

function databaseProblems(binding: Extract<Binding, { kind: 'database' }>): Problem[] {
  const { name, engine } = binding;
  if (!supportedEngines.includes(engine))
    return [
      {
        code: 'unsupported-engine',
        message: `${name}: Tinfra has no resource for the database engine "${engine}"`,
        hint: `Use a container instead: .container("${name}", { image: "${engine}:<version>", endpoints: { address: { protocol: "tcp", port: <its port> } } }); the supported engines are ${supportedEngines.join(' and ')}`,
      },
    ];
  const options = engine !== 'postgres' && (binding.isolate ?? binding.database) !== undefined;
  return [
    ...imageProblems(name, binding.container),
    ...compactIf(options, {
      code: 'engine-option',
      message: `${name}: ${engine} has no database name and cannot be isolated per test`,
      hint: 'Remove database and isolate, or use postgres',
    }),
  ];
}

function compactIf(condition: boolean, item: Problem): Problem[] {
  return condition ? [item] : [];
}

/** What a service cannot check, or name. */
function serviceCondition(owner: string) {
  return (condition: Condition): Problem[] => [
    ...compactIf(condition.type === 'exec' || condition.type === 'imageHealth', {
      code: 'bad-ready',
      message: `${owner}: a service cannot use a "${condition.type}" readiness check`,
      hint: 'Use "http" or "tcp" for a service, or "started" for a worker with no port',
    }),
    ...compactIf('endpoint' in condition && condition.endpoint !== undefined, {
      code: 'bad-ready',
      message: `${owner}: a service has no endpoints to name in ready.endpoint`,
      hint: 'Remove ready.endpoint; a service is checked on the port it listens on',
    }),
  ];
}

function containerCondition(owner: string) {
  return (condition: Condition): Problem[] =>
    compactIf(condition.type === 'started', {
      code: 'bad-ready',
      message: `${owner}: a container cannot use a "started" readiness check`,
      hint: 'Use "http", "tcp", "exec" or "imageHealth" for a container',
    });
}

function webClientProblems(owner: string, value: unknown): Problem[] {
  if (value === undefined) return [];
  const driver =
    typeof value === 'object' && value !== null && !Array.isArray(value) && 'driver' in value
      ? value.driver
      : undefined;
  return driver === 'playwright' || driver === 'puppeteer'
    ? []
    : [
        {
          code: 'web-driver',
          message: `${owner}: a web client needs an explicit supported browser driver`,
          hint: "Set webClient.driver to 'playwright' or 'puppeteer'",
        },
      ];
}

function serviceProblems(binding: Extract<Binding, { kind: 'service' }>): Problem[] {
  const owner = binding.name;
  const { ready } = binding;
  // The type requires it; data may lack it, and the checks below read it.
  if (!isRecord(ready))
    return [
      problem(
        'bad-ready',
        `${owner}: a service needs a readiness check`,
        'Use { type: "http", path: "/health" }, "tcp", or "started" for a worker',
      ),
    ];
  return [
    ...commandProblems(owner, binding.command),
    ...listenProblems(binding),
    ...compact([binding.cwd === undefined ? undefined : pathProblem(owner, 'cwd', binding.cwd)]),
    ...envProblems(owner, binding.env),
    ...readyProblems(owner, ready, serviceCondition(owner)),
    ...webClientProblems(owner, binding.webClient),
  ];
}

function containerProblems(binding: Extract<Binding, { kind: 'container' }>): Problem[] {
  const owner = binding.name;
  const { build } = binding;
  const choice: Problem[] =
    (binding.image === undefined) === (build === undefined)
      ? [
          {
            code: 'image-or-build',
            message: `${owner}: a container needs exactly one of image and build`,
            hint: 'Name an image to pull, or a build with the project directory that holds the Dockerfile',
          },
        ]
      : [];
  return [
    ...choice,
    ...compact([
      build === undefined ? undefined : pathProblem(owner, 'build.context', build.context),
      build?.dockerfile === undefined
        ? undefined
        : pathProblem(owner, 'build.dockerfile', build.dockerfile),
    ]),
    ...containerPortProblems(binding),
    ...commandProblems(owner, binding.command),
    ...envProblems(owner, binding.env),
    ...(binding.ready === undefined
      ? []
      : readyProblems(owner, binding.ready, containerCondition(owner))),
  ];
}

function byKind(binding: Binding): Problem[] {
  if (binding.kind === 'service') return serviceProblems(binding);
  return binding.kind === 'database' ? databaseProblems(binding) : containerProblems(binding);
}

/** What is wrong inside one binding, by kind. */
export function bindingProblems(binding: Binding): Problem[] {
  const kind: unknown = binding.kind;
  if (typeof kind !== 'string' || !Object.hasOwn(fields, kind))
    return [
      problem(
        'unknown-kind',
        `${binding.name}: kind is not service, container or database`,
        'Declare it with plan().service(), .container() or .database()',
      ),
    ];
  return [...unknownFields(binding.name, binding, fields[binding.kind]), ...byKind(binding)];
}
