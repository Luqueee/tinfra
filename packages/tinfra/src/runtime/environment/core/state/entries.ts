import type {
  Capabilities,
  GeneratorCapability,
  Handle,
  IsolationScope,
  Resource,
} from '../../../resources';
import type { ScopeKind } from '../../types';
import type { ServiceSource } from '../../config';
import type { ResourceClientFactory } from '../../clients';

export interface ResourceEntry {
  readonly kind: 'resource';
  readonly build: (handles: Readonly<Record<string, Handle>>) => unknown;
  /** A direct resource descriptor, retained only for safe metadata inspection. */
  readonly directResource?: Resource;
  /** Adds `client` to what the test receives for this resource, built from its outputs. */
  readonly client?: ResourceClientFactory;
  readonly clientScope?: 'test';
  readonly timeoutMs?: number;
  /** A private copy of the resource per scope of this kind; see `Resource.isolate`. */
  readonly isolate?: IsolationScope;
  /** A new instance of the resource per scope of this kind; see `Resource.fresh`. */
  readonly fresh?: IsolationScope;
  readonly keep?: 'on-failure';
  readonly expect?: NonNullable<Resource['expect']>;
  readonly source?: ServiceSource;
  readonly openapi?: string;
}

export interface ValueEntry {
  readonly kind: 'value';
  readonly scope: ScopeKind;
  readonly needs: readonly string[];
  readonly build: (values: Readonly<Record<string, unknown>>) => unknown;
  readonly dispose?: (value: unknown) => void | Promise<void>;
}

export type Entry = ResourceEntry | ValueEntry;

export interface State {
  readonly entries: ReadonlyMap<string, Entry>;
  readonly capabilities: Capabilities;
  readonly generators: readonly GeneratorCapability[];
  readonly testing?: { readonly inferNeeds: boolean };
  readonly outputRoot?: string;
  readonly outputProject?: string;
  /** The one deadline of a cleanup; see `Tinfra.configure`. */
  readonly cleanupTimeoutMs?: number;
}

export const rank = { session: 0, suite: 1, test: 2 } as const satisfies Readonly<
  Record<ScopeKind, number>
>;
