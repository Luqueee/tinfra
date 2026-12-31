import type {
  ContainerSpec,
  DatabaseSpec,
  Manifest,
  Ref,
  Secret,
  Binding,
  ServiceSpec,
} from './model';

/** A manifest that can be extended; every method returns a new builder. */
export interface ManifestBuilder extends Manifest {
  service(name: string, spec: ServiceSpec): ManifestBuilder;
  container(name: string, spec: ContainerSpec): ManifestBuilder;
  database(name: string, spec: DatabaseSpec): ManifestBuilder;
}

function from(bindings: readonly Binding[]): ManifestBuilder {
  return {
    version: 2,
    bindings,
    service: (name, spec) => from([...bindings, { name, kind: 'service', ...spec }]),
    container: (name, spec) => from([...bindings, { name, kind: 'container', ...spec }]),
    database: (name, spec) => from([...bindings, { name, kind: 'database', ...spec }]),
  };
}

/**
 * Starts an empty manifest. Nothing is checked while it is built: `validate` reports every
 * problem at once.
 *
 * @example
 * ```ts
 * const manifest = plan()
 *   .database('db', { engine: 'postgres' })
 *   .service('api', { command: ['./api'], env: { DATABASE_URL: ref('db', 'url') }, ready: { type: 'http', path: '/health' } });
 * ```
 */
export function plan(): ManifestBuilder {
  return from([]);
}

/** An output of another binding. */
export function ref(binding: string, output: string): Ref {
  return { kind: 'ref', binding, output };
}

/** A variable of the environment that runs the tests; the configuration reads it and never stores it. */
export function secret(name: string): Secret {
  return { kind: 'secret', name };
}
