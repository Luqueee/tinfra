/** A reference to an output of a resource object (see {@link ref}). */
export interface ResourceRef<K extends string = string> {
  readonly resource: { readonly kind: string };
  readonly output: K;
  readonly type: 'tinfra.ref';
}

/**
 * A reference to an output of whatever is bound under a name in the environment that is finally
 * planned, so a scoped redefinition of that name re-points every dependent.
 */
export interface BindingRef<K extends string = string> {
  readonly binding: string;
  readonly output: K;
  readonly type: 'tinfra.ref';
}

/** A dependency on an output of another resource; created with {@link ref}. */
export type Ref<K extends string = string> = ResourceRef<K> | BindingRef<K>;

/**
 * A string made of literal text and {@link Ref}s, created with {@link template}. It resolves to
 * the concatenation once every referenced resource is ready.
 */
export interface Template {
  readonly type: 'tinfra.template';
  readonly parts: readonly (string | Ref)[];
}

/** What an input or `env` value can be: a literal, a reference or a template. */
export type Input = string | Ref | Template;

/**
 * Typed stand-in for the resource bound under `binding`, created with {@link handle}.
 *
 * @typeParam Outputs - The outputs of the bound resource; exists only for the type checker.
 */
export interface Handle<Outputs extends Record<string, string> = Record<string, string>> {
  readonly type: 'tinfra.handle';
  readonly binding: string;
  readonly outputs?: Outputs;
}
