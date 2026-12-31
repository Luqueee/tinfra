import type { OperationSelection } from '../selection';

/** Where an Express service is read from; the single operation is the one to import. */
export interface ExpressSourceOptions {
  readonly root: string;
  readonly entry: string;
  readonly operation: OperationSelection;
}

export interface FastifySourceOptions {
  readonly root: string;
  readonly entry: string;
  readonly operations: readonly OperationSelection[];
}

/** What the Go analyzer needs; Fiber and Gin read the same shape. */
export interface GoSourceOptions {
  readonly root: string;
  readonly analyzer?: string;
  readonly operations: readonly OperationSelection[];
}

export type FiberSourceOptions = GoSourceOptions;
export type GinSourceOptions = GoSourceOptions;

/**
 * The `source` of a binding whose contract is described by OpenAPI documents: `files` are
 * imported, one contract each, and joined into the contract of the binding.
 */
export interface OpenApiSourceOptions {
  /** The documents of the service, relative to the configuration directory; at least one. */
  readonly files: readonly string[];
  /** Directories the documents and their references may live in; defaults to the configuration directory. */
  readonly roots?: readonly string[];
  /** Parts of the documents to drop instead of rejecting; see `OpenApiIgnorable`. */
  readonly ignore?: readonly ('extensions' | 'security' | 'headers')[];
  /** Raises the slice limit of each document; defaults are 20 operations and 128 schemas. */
  readonly limits?: { readonly operations?: number; readonly schemas?: number };
}

/**
 * The `source` of a binding whose contract is described by TypeSpec: `entry` is compiled and the
 * OpenAPI 3.1 document it describes is imported like an OpenAPI source.
 */
export interface TypeSpecSourceOptions extends Omit<OpenApiSourceOptions, 'files'> {
  /** The `.tsp` file of the service, relative to the configuration directory. */
  readonly entry: string;
}
