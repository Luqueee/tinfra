import type { Binding, Problem } from '../../manifest';
import { isEnvName, isRecord, portProblems, problem, unknownFields } from '../fields';
import { conditionsOf } from '../readiness';

type Service = Extract<Binding, { kind: 'service' }>;
type Listen = NonNullable<Service['listen']>;

/** The ways of getting a port that cannot be combined with `listen`. */
function modeProblems({ name, ready, command }: Service): Problem[] {
  const problems: Problem[] = [];
  if (!conditionsOf(ready).some(({ type }) => type === 'http' || type === 'tcp'))
    problems.push(
      problem(
        'listen-ready',
        `${name}: listen requires HTTP or TCP readiness`,
        'Use an HTTP or TCP readiness check, or remove listen',
      ),
    );
  if (command.some((part) => part.includes('{port}')))
    problems.push(
      problem(
        'listen-placeholder',
        `${name}: listen cannot be combined with {port}`,
        'Pass the port as listen.env, or keep {port} in the command and remove listen',
      ),
    );
  return problems;
}

/** A variable that `env` already sets to something else than the port `listen` gives it. */
function clashProblems({ name, env }: Service, listen: Listen): Problem[] {
  const variable = listen.env;
  if (variable === undefined || !Object.hasOwn(env ?? {}, variable)) return [];
  if (listen.port !== undefined && env?.[variable] === String(listen.port)) return [];
  return [
    problem(
      'listen-conflict',
      `${name}: listen.env sets ${variable}, and env gives it another value`,
      `Remove ${variable} from env`,
    ),
  ];
}

/** How a service says it takes its port. */
export function listenProblems(binding: Service): Problem[] {
  const { name, listen } = binding;
  if (listen === undefined) return [];
  const shape = problem(
    'bad-listen',
    `${name}: listen needs env, port or both`,
    'Use listen: { env: "PORT" }, { port: 8080 } or both',
  );
  if (!isRecord(listen)) return [shape];
  const { env, port } = listen;
  return [
    ...unknownFields(`${name}: listen`, listen, ['env', 'port']),
    ...(env === undefined && port === undefined ? [shape] : []),
    ...(env === undefined || isEnvName(env)
      ? []
      : [
          problem(
            'bad-env-name',
            `${name}: listen.env is not a valid environment variable name`,
            'Use letters, digits and underscores, not starting with a digit',
          ),
        ]),
    ...portProblems(name, port),
    ...modeProblems(binding),
    ...clashProblems(binding, listen),
  ];
}
