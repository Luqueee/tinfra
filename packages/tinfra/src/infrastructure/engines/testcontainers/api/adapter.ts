import type { GenericContainer, WaitStrategy } from 'testcontainers';
import type { ContainerSpec } from '../../../../runtime/resources/containers';
import { splitMounts, stopSeconds } from '../../../../runtime/resources/containers';
import type { TestcontainersLibrary } from './model';

/** Tinfra waits for readiness itself, so the library must not wait for ports that may never listen. */
const noWait: WaitStrategy = {
  waitUntilReady: async () => {},
  withStartupTimeout: () => noWait,
  isStartupTimeoutSet: () => true,
  getStartupTimeout: () => 0,
};

/**
 * A container whose published ports bind 127.0.0.1 only, as the other engines do.
 *
 * `withExposedPorts` of the library sets `HostPort` and no `HostIp`, which Docker reads as every
 * interface; a test database would then be reachable from the network.
 */
export function loopbackContainer(
  lib: TestcontainersLibrary,
  spec: Pick<ContainerSpec, 'image' | 'mounts' | 'stopTimeoutMs'>,
): GenericContainer {
  class Loopback extends lib.GenericContainer {
    constructor() {
      super(spec.image);
      // The library has no setter for these; they go in the create request, as `docker run` does.
      const { volumes } = splitMounts(spec);
      if (volumes.length > 0)
        this.createOpts.Volumes = Object.fromEntries(volumes.map((path) => [path, {}]));
      this.createOpts.StopTimeout = stopSeconds(spec.stopTimeoutMs);
    }
    override withExposedPorts(...ports: Parameters<GenericContainer['withExposedPorts']>): this {
      super.withExposedPorts(...ports);
      // shortcut: relies on protected GenericContainer members, pinned to testcontainers 12.2.2; re-verify on upgrade.
      const bindings = Object.fromEntries(
        ports.map((port) => {
          const key =
            typeof port === 'number'
              ? `${port}/tcp`
              : typeof port === 'string'
                ? port
                : `${port.container}/${port.protocol ?? 'tcp'}`;
          const host = typeof port === 'object' ? String(port.host) : '0';
          return [key, [{ HostIp: '127.0.0.1', HostPort: host }]];
        }),
      );
      this.hostConfig.PortBindings = bindings;
      return this;
    }
  }
  return new Loopback().withWaitStrategy(noWait);
}
