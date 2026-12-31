import type { ComposeDiagnostic } from '../topology';

function expand(
  text: string,
  env: Readonly<Record<string, string>>,
  diagnostics: ComposeDiagnostic[],
  key: string,
): string {
  return text.replace(
    /\$\$|\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:-|:\?)([^}]*))?\}/g,
    (
      match: string,
      name: string | undefined,
      operator: string | undefined,
      fallback: string | undefined,
    ) => {
      if (match === '$$') return '$';
      if (name === undefined) return match;
      const value = env[name];
      if (value !== undefined && (value !== '' || operator === undefined)) return value;
      if (operator === ':-') return fallback ?? '';
      diagnostics.push({
        path: [key],
        message: operator === ':?' && fallback ? fallback : `undefined variable ${name}`,
      });
      return '';
    },
  );
}

/** Interpolate values, collecting every unresolved variable. */
export function interpolate(
  value: unknown,
  env: Readonly<Record<string, string>>,
  diagnostics: ComposeDiagnostic[],
  key: string,
): unknown {
  if (typeof value === 'string') return expand(value, env, diagnostics, key);
  if (Array.isArray(value)) return value.map((item) => interpolate(item, env, diagnostics, key));
  if (typeof value === 'object' && value !== null) {
    const result: Record<string, unknown> = { ...value };
    for (const [name, item] of Object.entries(value))
      result[name] = interpolate(item, env, diagnostics, key);
    return result;
  }
  return value;
}
