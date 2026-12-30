// The public shape of a service manifest, written by hand so no declaration leads to Effect.
// The type test checks it against the schema in both directions.

// Local on purpose: this module may not depend on the contracts module that owns `JsonValue`.
type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

export type BodySpec = {
  readonly required: boolean;
  readonly schema: string;
};

export type HeaderSpec = {
  readonly name: string;
  readonly required: boolean;
  readonly schema: string;
};

export type ManifestOperation = {
  readonly id: string;
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly path: string;
  readonly params?: readonly { readonly name: string; readonly schema: string }[];
  readonly query?: readonly HeaderSpec[];
  readonly headers?: readonly HeaderSpec[];
  readonly body?: BodySpec;
  readonly responses: readonly { readonly status: number; readonly schema?: string }[];
};

export type ManifestService = {
  readonly definitions: { readonly [name: string]: Json };
  readonly operations: readonly ManifestOperation[];
};
