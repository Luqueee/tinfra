import { ComposeError } from './errors';
import type {
  ComposeDiagnostic,
  ComposeFile,
  ServiceHints,
  ServiceTopology,
  Topology,
} from './model';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function problem(
  diagnostics: ComposeDiagnostic[],
  serviceName: string | undefined,
  key: string,
  message: string,
): void {
  diagnostics.push({ path: serviceName === undefined ? [key] : [serviceName, key], message });
}

function portNumber(entry: unknown): number {
  let target: unknown = entry;
  if (record(entry)) {
    target = entry.protocol === undefined || entry.protocol === 'tcp' ? entry.target : undefined;
  } else if (typeof entry === 'string') {
    target = /^(?:.*:)?(\d+)(?:\/tcp)?$/.exec(entry)?.[1];
  }
  return typeof target === 'number' || typeof target === 'string' ? Number(target) : NaN;
}

function ports(value: unknown, name: string, diagnostics: ComposeDiagnostic[]): number[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problem(diagnostics, name, 'ports', 'must be a list');
    return [];
  }
  const result: number[] = [];
  for (const [index, entry] of value.entries()) {
    const port = portNumber(entry);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      problem(diagnostics, name, 'ports', `entry ${index + 1} is not a TCP container port`);
    } else if (!result.includes(port)) result.push(port);
  }
  return result;
}

function environmentList(
  value: unknown[],
  env: Record<string, string>,
  name: string,
  diagnostics: ComposeDiagnostic[],
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const item of value) {
    if (typeof item !== 'string') {
      problem(diagnostics, name, 'environment', 'list entries must be strings');
      continue;
    }
    const index = item.indexOf('=');
    const key = index < 0 ? item : item.slice(0, index);
    if (index >= 0) result[key] = item.slice(index + 1);
    else if (env[key] !== undefined) result[key] = env[key];
  }
  return result;
}

function scalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function environment(
  value: unknown,
  env: Record<string, string>,
  name: string,
  diagnostics: ComposeDiagnostic[],
): Record<string, string> {
  if (value === undefined) return {};
  if (Array.isArray(value)) return environmentList(value, env, name, diagnostics);
  const result: Record<string, string> = {};
  if (!record(value)) {
    problem(diagnostics, name, 'environment', 'must be a map or list');
    return result;
  }
  for (const [key, item] of Object.entries(value)) {
    if (item === null) {
      const inherited = env[key];
      if (inherited !== undefined) result[key] = inherited;
      continue;
    }
    if (scalar(item)) result[key] = String(item);
    else problem(diagnostics, name, 'environment', `invalid value for ${key}`);
  }
  return result;
}

function dependencies(value: unknown, name: string, diagnostics: ComposeDiagnostic[]): string[] {
  if (value === undefined) return [];
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value;
  if (record(value)) {
    for (const [dependency, config] of Object.entries(value)) {
      if (
        !record(config) ||
        !['service_started', 'service_healthy', 'service_completed_successfully'].includes(
          String(config.condition),
        )
      )
        problem(diagnostics, name, 'depends_on', `invalid condition for ${dependency}`);
    }
    return Object.keys(value);
  }
  problem(diagnostics, name, 'depends_on', 'must be a list or map');
  return [];
}

function hints(value: unknown, name: string, diagnostics: ComposeDiagnostic[]): ServiceHints {
  if (value === undefined) return {};
  if (!record(value)) {
    problem(diagnostics, name, 'x-tinfra', 'must be a map');
    return {};
  }
  for (const [key, item] of Object.entries(value)) {
    if (!['schema', 'source'].includes(key) || typeof item !== 'string')
      problem(diagnostics, name, `x-tinfra.${key}`, 'must be a supported string hint');
  }
  return {
    ...(typeof value.schema === 'string' ? { schema: value.schema } : {}),
    ...(typeof value.source === 'string' ? { source: value.source } : {}),
  };
}

function service(
  name: string,
  value: unknown,
  env: Record<string, string>,
  diagnostics: ComposeDiagnostic[],
): ServiceTopology | undefined {
  if (!record(value)) {
    problem(diagnostics, name, 'services', 'service must be a map');
    return undefined;
  }
  for (const key of Object.keys(value)) {
    if (
      ![
        'image',
        'ports',
        'environment',
        'depends_on',
        'healthcheck',
        'command',
        'labels',
        'x-tinfra',
      ].includes(key)
    )
      problem(diagnostics, name, key, 'unsupported service key');
  }
  if (typeof value.image !== 'string' || value.image.length === 0)
    problem(diagnostics, name, 'image', 'a nonempty image is required');
  const result = {
    name,
    image: typeof value.image === 'string' ? value.image : '',
    ports: ports(value.ports, name, diagnostics),
    environment: environment(value.environment, env, name, diagnostics),
    dependsOn: dependencies(value.depends_on, name, diagnostics),
    healthcheck: value.healthcheck !== undefined && value.healthcheck !== null,
    hints: hints(value['x-tinfra'], name, diagnostics),
  };
  return result;
}

/**
 * Validates a merged Compose document and builds its static topology.
 * @param files - Original input files.
 * @param merged - Merged and interpolated document.
 * @param env - Explicit interpolation environment.
 * @returns The validated topology.
 * @throws ComposeError when any input is unsupported or invalid.
 */
export function validateTopology(
  files: readonly ComposeFile[],
  merged: unknown,
  env: Record<string, string>,
): Topology {
  const diagnostics: ComposeDiagnostic[] = [];
  const services: Record<string, ServiceTopology> = {};
  if (!record(merged))
    throw new ComposeError([{ path: ['services'], message: 'Compose document must be a map' }]);
  for (const key of Object.keys(merged)) {
    if (key !== 'services' && key !== 'name' && !key.startsWith('x-'))
      problem(diagnostics, undefined, key, 'unsupported top-level key');
  }
  if (!record(merged.services)) problem(diagnostics, undefined, 'services', 'must be a map');
  else
    for (const [name, value] of Object.entries(merged.services)) {
      const parsed = service(name, value, env, diagnostics);
      if (parsed) services[name] = parsed;
    }
  if (diagnostics.length) throw new ComposeError(diagnostics);
  return { files, env, services };
}
