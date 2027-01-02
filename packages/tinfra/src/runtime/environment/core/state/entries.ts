import type {
  Capabilities,
  Cap,
  CheckLimits,
  GeneratorCapability,
  Handle,
  IsolationScope,
  Resource,
} from '../../../resources';
import type { ContractTransform, ScopeKind } from '../../types';
import type { ServiceSource } from '../../config';
import type { BoundClient } from '../../clients';

export interface ResourceEntry {
  readonly kind: 'resource';
  readonly build: (handles: Readonly<Record<string, Handle>>) => unknown;
  /** A direct resource descriptor, retained only for safe metadata inspection. */
  readonly directResource?: Resource;
  /** Adds `client` and `clients` to what the test receives for this resource. */
  readonly clients?: readonly BoundClient[];
  readonly clientScope?: 'test';
  readonly startupTimeoutMs?: number;
  /** A private copy of the resource per scope of this kind; see `Resource.isolate`. */
  readonly isolate?: IsolationScope;
  /** A new instance of the resource per scope of this kind; see `Resource.fresh`. */
  readonly fresh?: IsolationScope;
  readonly keep?: 'on-failure';
  readonly expect?: NonNullable<Resource['expect']>;
  readonly source?: ServiceSource;
  readonly openapi?: string;
  readonly transform?: ContractTransform;
  /** Caps each check whose faults name the binding. */
  readonly limits?: CheckLimits;
  /** The limits of the included projects that the binding came with. */
  readonly inherited?: readonly Cap[];
  /** Granted to this declaration only: a redefinition does not inherit it. */
  readonly allow?: { readonly faults?: readonly string[] };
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
  readonly outputRoot?: string;
  readonly outputProject?: string;
  /** The one deadline of a cleanup; see `Tinfra.configure`. */
  readonly cleanupTimeoutMs?: number;
  /** Caps each check of the project; see `Tinfra.configure`. */
  readonly limits?: CheckLimits;
}

export const rank = { session: 0, suite: 1, test: 2 } as const satisfies Readonly<
  Record<ScopeKind, number>
>;
