import { TinfraError } from '../../errors';
import type { Environment, Resource } from '../../resources';

// Declarations may come from untyped JavaScript, so their shape is read as unknown.
function isCommand(value: unknown): value is readonly string[] {
  if (!Array.isArray(value)) return false;
  const parts: readonly unknown[] = value;
  return (
    // `includes` sees the holes that `every` skips; the count, any property besides the elements.
    !parts.includes(undefined) &&
    Reflect.ownKeys(parts).length === parts.length + 1 &&
    parts.every((part): part is string => typeof part === 'string' && !part.includes('\0')) &&
    Boolean(parts[0]?.trim())
  );
}

/** The argv of a declaration, told apart the way `checkMigrations` accepted it. */
export function commandOf(migrate: NonNullable<Resource['migrate']>): readonly string[] {
  return isCommand(migrate) ? migrate : migrate.command;
}

function isExternalHistory(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, 'history') === 'migrator' &&
    isCommand(Reflect.get(value, 'command')) &&
    Object.keys(value).every((key) => key === 'command' || key === 'history')
  );
}

function checkRetired(id: string, { schema, provider }: Resource): void {
  if (!schema || Reflect.get(schema, 'migrate') === undefined) return;
  const borrowed = provider.ownership === 'borrowed';
  throw new TinfraError(
    borrowed ? 'migration_failed' : 'invalid_options',
    borrowed
      ? `"${id}" is borrowed and Tinfra must not migrate it: migrate it yourself and remove \`migrate\` from its schema`
      : `Resource "${id}" declares \`schema.migrate\`, which is no longer read: move it to \`migrate\` on the resource and remove it from the schema`,
  );
}

function checkDeclaration(id: string, resource: Resource): void {
  const data: unknown = resource.data;
  if (data !== undefined && data !== 'new' && data !== 'retained')
    throw new TinfraError('invalid_options', `Resource "${id}": \`data\` is 'new' or 'retained'`);
  const { migrate } = resource;
  if (migrate !== undefined && !isCommand(migrate) && !isExternalHistory(migrate))
    throw new TinfraError(
      'invalid_options',
      `Resource "${id}": \`migrate\` is a command such as ['./migrate'], or { command, history: 'migrator' }`,
    );
}

function checkTarget(id: string, resource: Resource): void {
  const { migrate, provider, isolate, isolation, data } = resource;
  if (migrate === undefined) return;
  if (provider.ownership === 'borrowed')
    throw new TinfraError(
      'migration_failed',
      `"${id}" is borrowed and Tinfra must not migrate it: migrate it yourself and remove \`migrate\``,
    );
  if (!provider.outputs.includes('url'))
    throw new TinfraError('missing_output', `"${id}" has no url output to hand to its migration`);
  if (isolate !== undefined) {
    if (!isolation?.templateUrl)
      throw new TinfraError(
        'isolation_unsupported',
        `Resource "${id}" cannot be isolated: its isolation cannot make a private template to migrate`,
      );
  } else if (isCommand(migrate) && data !== 'new')
    throw new TinfraError(
      'migration_failed',
      `"${id}" may hold data from before, so Tinfra will not run \`migrate\` on it: declare { command, history: 'migrator' } if your migrator keeps its own history, or \`data: 'new'\` on the resource if every start creates a new database`,
    );
}

/** A job that runs the very command a resource it waits for already migrates with. */
function checkOwner(
  id: string,
  job: Resource,
  targets: readonly string[],
  environment: Environment,
): void {
  const { config } = job;
  if (typeof config !== 'object' || config === null) return;
  // Identity, not text: two equal commands are not evidence of the same work.
  const command: unknown = Reflect.get(config, 'command');
  for (const target of targets) {
    const migrate = environment[target]?.migrate;
    if (migrate === undefined) continue;
    if (command === commandOf(migrate))
      throw new TinfraError(
        'invalid_options',
        `Job "${id}" runs the command that "${target}" already declares as \`migrate\`: keep one of the two`,
      );
  }
}

/**
 * Rejects, before anything starts, a migration that Tinfra must not or cannot run.
 *
 * @param environment - What is about to be acquired, with `isolate` as bound.
 * @param dependencies - What each resource waits for, by name.
 * @throws `TinfraError` naming the resource and what to change.
 */
export function checkMigrations(
  environment: Environment,
  dependencies: ReadonlyMap<string, readonly string[]>,
): void {
  const entries = Object.entries(environment);
  for (const [id, resource] of entries) {
    checkRetired(id, resource);
    checkDeclaration(id, resource);
    checkTarget(id, resource);
  }
  for (const [id, resource] of entries)
    if (resource.provider.kind === 'job')
      checkOwner(id, resource, dependencies.get(id) ?? [], environment);
}
