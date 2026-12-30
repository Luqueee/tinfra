import type { Binding, Value } from 'tinfra/project';

const keep = 200;
const secretName = /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|PRIVATE/i;

/** What the programs printed, per binding, and the way to show it without secrets. */
export interface Logs {
  push(name: string, line: string): void;
  lines(name: string): readonly string[];
  /** The last `count` lines, redacted, or undefined when there is nothing. */
  tail(name: string, count?: number): string | undefined;
  names(): readonly string[];
}

/** Replaces every occurrence of the given values by `[redacted]`; longest first, so a value inside another is not split. */
export function redactor(values: Iterable<string>): (text: string) => string {
  const found = [...new Set(values)]
    .filter((item) => item !== '')
    .toSorted((a, b) => b.length - a.length);
  return (text) => found.reduce((result, item) => result.replaceAll(item, '[redacted]'), text);
}

/**
 * The values that must not appear in a report: what `secret()` reads, literal values of
 * secret-looking variables in the bindings, and secret-looking variables of the environment the
 * programs inherit.
 */
export function secretValues(
  bindings: readonly Binding[],
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  const fromBindings = bindings.flatMap((binding) =>
    binding.kind === 'database' ? [] : fromEnv(binding.env, env),
  );
  const inherited = Object.entries(env).flatMap(([key, item]) =>
    secretName.test(key) && item !== undefined && item.length >= 6 ? [item] : [],
  );
  return [...fromBindings, ...inherited];
}

function fromEnv(
  record: Readonly<Record<string, Value>> | undefined,
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  return Object.entries(record ?? {}).flatMap(([key, item]): string[] => {
    if (typeof item === 'object') return item.kind === 'secret' ? [env[item.name] ?? ''] : [];
    return secretName.test(key) && item.length >= 4 ? [item] : [];
  });
}

export function createLogs(redact: (text: string) => string): Logs {
  const byName = new Map<string, string[]>();
  return {
    push(name, line) {
      const lines = byName.get(name) ?? [];
      lines.push(line);
      if (lines.length > keep) lines.shift();
      byName.set(name, lines);
    },
    lines: (name) => byName.get(name) ?? [],
    tail(name, count = 20) {
      const lines = (byName.get(name) ?? []).slice(-count);
      return lines.length ? redact(lines.join('\n')) : undefined;
    },
    names: () => [...byName.keys()],
  };
}
