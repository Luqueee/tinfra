import type { ContainerPlugin } from '../../../runtime/resources/containers';
import { createApiRuntime } from './api';

/**
 * The container platform capability backed by the Testcontainers library.
 *
 * Register it with `tinfra.use(testcontainers())`. It is a container engine of its own, next to
 * `docker()`: it loads `testcontainers` on the first operation, so
 * importing this package loads nothing and starting nothing happens until a resource asks.
 *
 * @returns A {@link ContainerPlugin}: a container runtime that `tinfra.use` recognizes.
 * @throws At the first operation, if the Tinfra installation is missing `testcontainers`.
 * @remarks Ports publish on 127.0.0.1 only. The library offers no way to ask for that, so the
 * engine sets it through members of `GenericContainer` that are `protected`; the SDK version is
 * pinned and a test fails if a newer one stops honouring it. Cancelling a start waits for the
 * library to finish and then removes whatever it created, found by a label of its own.
 * @example
 * ```ts
 * const t = tinfra.use(testcontainers()).bind('db', postgres());
 * ```
 */
export function testcontainers(): ContainerPlugin {
  return { capability: 'containers', ...createApiRuntime() };
}
