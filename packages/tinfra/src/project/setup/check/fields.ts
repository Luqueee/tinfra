import type { Problem, Ready, Value } from '../manifest';

const envName = /^[A-Za-z_][A-Za-z0-9_]*$/;
const secretName = /^[A-Z_][A-Z0-9_]*$/;

export function problem(code: string, message: string, hint: string): Problem {
  return { code, message, hint };
}

/** Whether `name` can be an environment variable. */
export function isEnvName(name: unknown): boolean {
  return typeof name === 'string' && envName.test(name);
}

/** Whether data is an object with named keys: a manifest from JSON can hold anything anywhere. */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keys nothing reads: data from JavaScript or JSON would otherwise lose them without a word. */
export function unknownFields(owner: string, value: object, known: readonly string[]): Problem[] {
  return Object.entries(value)
    .filter(([key, entry]) => entry !== undefined && !known.includes(key))
    .map(([key]) =>
      problem(
        'unknown-field',
        `${owner}: "${key}" is not a field here`,
        `The fields here are ${known.join(', ')}`,
      ),
    );
}

/** Environment names, and the names of the secrets they read. */
export function envProblems(
  owner: string,
  env: Readonly<Record<string, Value>> | undefined,
): Problem[] {
  const problems: Problem[] = [];
  for (const [name, value] of Object.entries(env ?? {})) {
    if (!isEnvName(name))
      problems.push(
        problem(
          'bad-env-name',
          `${owner}: "${name}" is not a valid environment variable name`,
          'Use letters, digits and underscores, not starting with a digit',
        ),
      );
    if (typeof value === 'object' && value.kind === 'secret' && !secretName.test(value.name))
      problems.push(
        problem(
          'bad-secret-name',
          `${owner}: secret "${value.name}" is not an upper-case variable name`,
          'Name the variable the tests read, such as ADMIN_API_TOKEN',
        ),
      );
  }
  return problems;
}

/** A command that must have something to run. */
export function commandProblems(owner: string, command: readonly string[] | undefined): Problem[] {
  return command !== undefined && (command.length === 0 || command[0] === '')
    ? [
        problem(
          'empty-command',
          `${owner}: the command is empty`,
          'Give the program and its arguments as a list, such as ["./server"]',
        ),
      ]
    : [];
}

function positive(value: number | undefined): boolean {
  return value === undefined || (Number.isInteger(value) && value > 0);
}

/** An `exec` check with nothing to run. */
function lacksCommand(ready: Ready): boolean {
  if (ready.type !== 'exec') return false;
  const command: unknown = ready.command;
  return !Array.isArray(command) || !command[0];
}

/** A readiness check with a usable path, command and times. */
export function readyProblems(owner: string, ready: Ready | undefined): Problem[] {
  if (ready === undefined) return [];
  const hint =
    'Use { type: "http", path: "/health" }, "tcp", "exec" with a command, or "started" for a worker';
  if (!isRecord(ready))
    return [problem('bad-ready', `${owner}: ready is not a readiness check`, hint)];
  const wait = ready.type === 'started' ? ready.settleMs : ready.timeoutMs;
  if (ready.type === 'http' && !ready.path.startsWith('/'))
    return [
      problem(
        'bad-ready',
        `${owner}: the readiness path "${ready.path}" must start with "/"`,
        hint,
      ),
    ];
  if (lacksCommand(ready))
    return [problem('bad-ready', `${owner}: the readiness command is empty`, hint)];
  return positive(wait)
    ? []
    : [
        problem(
          'bad-ready',
          `${owner}: the readiness time must be a positive whole number of milliseconds`,
          hint,
        ),
      ];
}

/** A valid listening port. */
export function portProblems(owner: string, port: number | undefined): Problem[] {
  return port === undefined || (Number.isInteger(port) && port >= 1 && port <= 65_535)
    ? []
    : [
        problem(
          'bad-port',
          `${owner}: port ${port} is not between 1 and 65535`,
          'Give the port the program listens on, between 1 and 65535',
        ),
      ];
}
