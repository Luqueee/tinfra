import type { GeneratorCapability, IsolationScope, MissingBinary, Resource } from '../../resources';
import type { PortableHttpContract } from '../../../protocols/contracts/http';
import type { ServiceSource } from '../config';
import type { ScopeKind } from './bindings';

/** Options of a value binding. */
export interface ValueOptions<
  Kind extends ScopeKind,
  Needs extends readonly string[],
  Value = unknown,
> {
  /** When the factory runs and how long its value lives. */
  readonly scope: Kind;
  /**
   * Bindings the factory reads. It receives exactly these, so dependencies are explicit and never
   * inferred from the function. Defaults to none.
   */
  readonly needs?: Needs;
  /**
   * Cleans the value up when its scope closes, even if the test failed. It replaces the value's own
   * `[Symbol.asyncDispose]` / `[Symbol.dispose]`, which is still used when this is omitted.
   */
  readonly dispose?: (value: NoInfer<Value>) => void | Promise<void>;
}

/**
 * Changes the imported HTTP contract of a source before anything is written from it, the same way
 * in `generate` and in every check. It receives a copy and returns the contract to emit, which is
 * validated like an imported one and must keep its `sources`.
 */
export type ContractTransform = (contract: PortableHttpContract) => PortableHttpContract;

type SourceOptions =
  | { readonly source?: ServiceSource; readonly openapi?: never; readonly transform?: never }
  | {
      readonly source: ServiceSource;
      readonly openapi?: string;
      readonly transform?: ContractTransform;
    };

/**
 * What a binding can set next to its definition: a source, a startup deadline, isolation, a fresh instance per scope, keeping and an expectation of use.
 *
 * `expect` declares that the resource must have been used during the session, for projects that
 * redirect a service to a simulator and want a silent redirect failure to fail the run. `used`
 * receives the outputs of the resource and returns whether it was used (a throw, or no answer
 * within `expect.timeoutMs`, 30 000 ms by default, counts as not verified); `reason` is added to the failure message. It runs once,
 * after the tests and before the resource is released, and only for a resource that was started
 * in that session. It is
 * skipped when the session already failed, and it cannot be combined with `isolate`, `fresh` or a
 * dependency on one of them. With `tinfra test` it runs once at the end of the run; with `start`,
 * `session` or `use()` outside `tinfra test` it runs when that scope closes. Tinfra never
 * prints the outputs.
 *
 * @example
 * ```ts
 * tinfra.bind('discord', service({ command: ['node', 'sim.js'], ready: { type: 'http', path: '/health' } }), {
 *   expect: {
 *     used: async ({ url }) => (await (await fetch(`${url}/requests`)).json()).length > 0,
 *     reason: 'the Core never reached the simulator',
 *   },
 * });
 * ```
 */
export type BindingOptions = SourceOptions &
  Pick<Resource, 'expect'> & {
    /** Bounds acquisition, readiness and required preparation; `ready.timeoutMs` only the probe. */
    readonly startupTimeoutMs?: number;
    readonly isolate?: IsolationScope;
    readonly fresh?: IsolationScope;
    readonly keep?: 'on-failure';
    /**
     * Caps each check whose faults name this binding; the lowest limit wins and a check that asks
     * for more is refused. It grants nothing.
     */
    readonly limits?: {
      readonly maxScenarios?: number;
      readonly maxInjections?: number;
      readonly timeoutMs?: number;
    };
    /**
     * What Tinfra may do on its own to this borrowed resource: `faults` names the operations of its
     * `client` that may get a fault. A redefinition does not inherit it.
     */
    readonly allow?: { readonly faults?: readonly string[] };
  };
export type WebBindingMetadata = {
  readonly command: readonly string[];
  readonly cwd: string;
  readonly port: number;
  readonly driver: 'playwright' | 'puppeteer';
  /** Tests whether text contains an explicitly configured service environment value. */
  readonly containsProtected: (text: string) => boolean;
};
export type SourceBinding = {
  readonly source: ServiceSource;
  readonly openapi?: string;
  readonly transform?: ContractTransform;
};

export interface TinfraInspection {
  /** Returns the discovery sources declared on resource bindings. */
  sources(): Readonly<Record<string, SourceBinding>>;
  /** Returns the generation capabilities contributed by configured resources and importers. */
  generators(): readonly GeneratorCapability[];
  /**
   * Returns safe, explicit execution metadata for a direct web service binding, without building
   * resource factories or exposing environment values.
   */
  webBinding(name: string): WebBindingMetadata | undefined;
  /**
   * Returns the executables declared with `requires` that are not on the `PATH` of the services of
   * `names` (every binding by default) and of what they need, without starting anything.
   */
  missingBinaries(names?: readonly string[]): readonly MissingBinary[];
}
