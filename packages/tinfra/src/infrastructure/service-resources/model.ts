import type { Component } from '../components';
import type { Ready } from '../../runtime/resources/providers';
import type { Input, Resource } from '../../runtime/resources';
import type { ContainerResourceSpec } from '../resources';

/** When a component resource counts as ready; `tcp` (the default) and `http` use its `url` output. */
export type ComponentReady =
  | { readonly type: 'tcp'; readonly timeoutMs?: number }
  | Extract<Ready, { type: 'http' }>
  | {
      readonly type: 'probe';
      /** Retried until it resolves `true`; `signal` aborts at the deadline or on cancellation. */
      probe(
        outputs: Readonly<Record<string, string>>,
        options: { readonly signal: AbortSignal },
      ): Promise<boolean>;
      readonly timeoutMs?: number;
    };

/** What `start` of a component entry receives. */
export interface ComponentEntryContext {
  /** Private writable directory of this instance, removed on release. */
  readonly directory: string;
  /** The resolved `inputs` of the declaration. */
  readonly inputs: Readonly<Record<string, string>>;
  /** Aborts when Tinfra asks the process to stop. */
  readonly signal: AbortSignal;
}

/** What `start` of a component entry returns. */
export interface ComponentEntryResult {
  /** Exactly the declared outputs. */
  readonly outputs: Readonly<Record<string, string>>;
  /** Runs on a graceful stop, after `signal` aborted. */
  stop?(): void | Promise<void>;
}

/** The options of {@link defineComponentResource}. */
export interface ComponentResourceOptions<Output extends string> extends Pick<
  ContainerResourceSpec<never, string>,
  'relationalDriver' | 'keyValueDriver' | 'documentDriver' | 'isolation'
> {
  /** Technology name, used in errors and as progress text. */
  readonly name: string;
  /** What `defineComponent` returned, with a declaration or a pack descriptor. */
  readonly component: Component;
  /** Logical path in the manifest; defaults to the component's entry. */
  readonly entry?: string;
  /** Exactly what the entry must report. */
  readonly outputs: readonly Output[];
  /** Values delivered to the entry, never in its arguments or environment; refs are allowed. */
  readonly inputs?: Readonly<Record<string, Input>>;
  /** Defaults to `{ type: 'tcp' }`. */
  readonly ready?: ComponentReady;
  /** Directory of `components.lock`; defaults to the current directory. */
  readonly cwd?: string;
  /** Maximum time for acquisition and readiness, in milliseconds. */
  readonly timeoutMs?: number;
  /** Command run on the host with DATABASE_URL (and its parts) before schema introspection. */
  readonly migrate?: readonly string[];
}

/** What a component resource says about itself, without fetching or importing anything. */
export interface ComponentResourceConfig {
  readonly name: string;
  readonly component: Component;
  readonly entry: string;
  readonly ready: ComponentReady;
  readonly cwd: string;
}

/** A resource that runs a service from the component cache. */
export interface ComponentResource<Output extends string = string> extends Resource<
  Record<Output, string>,
  ComponentResourceConfig
> {}

// By shape, not identity: a config file may load its own copy of tinfra.
const isComponentConfig = (config: unknown): config is ComponentResourceConfig =>
  typeof config === 'object' && config !== null && 'component' in config && 'cwd' in config;

/** The component a resource runs and where its lock is; `undefined` for other resources. */
export function componentOf(
  resource: Resource,
): { readonly component: Component; readonly cwd: string } | undefined {
  const { kind, config } = resource;
  if (kind !== 'component' || !isComponentConfig(config)) return undefined;
  return { component: config.component, cwd: config.cwd };
}
