import type { Resource } from '../model';

/*
 * What declarations say about automated effects, and how it reaches whoever makes those effects.
 * Symbols of the registry are shared by every installed copy of the package.
 */

/**
 * On a client factory: the operations of its contract, or how to read them. `http.bind` and
 * `http.bindGenerated` write it.
 */
export const OPERATIONS = Symbol.for('tinfra.operations');
/** On a provider that only passes calls on: names the input behind each of its outputs. */
export const FORWARDS = Symbol.for('tinfra.forwards');
/** On a resource: what was declared about it. */
const DECLARED = Symbol.for('tinfra.declared');
/** On the signal of a project test: the limits of that project. */
const LIMITS = Symbol.for('tinfra.limits');
/** On `globalThis`: what was declared about each view and about what its inputs refer to. */
const TARGETS = Symbol.for('tinfra.targets');

export interface Route {
  readonly name: string;
  readonly method: string;
  readonly path: string;
}

export interface Forwarding {
  readonly [FORWARDS]?: (output: string) => string;
}

export interface CheckLimits {
  readonly maxScenarios?: number;
  readonly maxInjections?: number;
  readonly timeoutMs?: number;
}

/** Where the generated contract of a binding is. */
export interface OperationsContext {
  readonly binding: string;
  readonly outputRoot: string;
  readonly outputProject?: string;
}

/** What a client factory states about its operations. */
export type Operations =
  | readonly Route[]
  | ((context: OperationsContext) => Promise<readonly Route[]>);

export interface Cap {
  /** Where declared, as a message names it. */
  readonly source: string;
  readonly budget: CheckLimits;
}

export interface Declared {
  readonly limits?: CheckLimits | undefined;
  readonly project?: CheckLimits | undefined;
  /** The operations that may get a fault when the resource is borrowed: `allow.faults`. */
  readonly faults?: readonly string[] | undefined;
  /** What the clients of the binding know those names to be. */
  readonly operations?: readonly Route[] | undefined;
  /** More of them, in generated code that is read only when a grant needs it. */
  readonly generated?: readonly (() => Promise<readonly Route[]>)[] | undefined;
  /** Said by what stands in for a resource in a narrower scope; see `isBorrowed`. */
  readonly borrowed?: boolean | undefined;
  /** The limits of the included projects that the binding came with. */
  readonly inherited?: readonly Cap[] | undefined;
}

/** What one input of a resource refers to. */
export interface Target extends Declared {
  readonly binding: string;
  readonly borrowed: boolean;
}

export interface Targets {
  readonly own: Declared;
  /** By input name. */
  readonly inputs: Readonly<Record<string, readonly Target[]>>;
}

export function withDeclared<T extends object>(resource: T, declared: Declared): T {
  return { ...resource, [DECLARED]: declared };
}

export function declaredOf(resource: object): Declared {
  // Only `withDeclared` writes the symbol.
  const carrying: { readonly [DECLARED]?: Declared } = resource;
  return carrying[DECLARED] ?? {};
}

/**
 * Whether the project declares `resource` with `external()`. A value that this process only got from
 * an enclosing scope or from a run is not borrowed by that.
 */
export function isBorrowed(resource: Resource): boolean {
  return declaredOf(resource).borrowed ?? resource.provider.ownership === 'borrowed';
}

/** `standIn`, which reaches what `resource` made, with what was declared about `resource`. */
export function standingFor<T extends object>(standIn: T, resource: Resource): T {
  return withDeclared(standIn, { ...declaredOf(resource), borrowed: isBorrowed(resource) });
}

/** Beside the views, not on them: a provider may freeze what it returns. */
function viewTargets(): WeakMap<object, Targets> {
  // Only this function writes the symbol.
  const shared: typeof globalThis & { [TARGETS]?: WeakMap<object, Targets> } = globalThis;
  return (shared[TARGETS] ??= new WeakMap());
}

export function setTargets(view: object, targets: Targets): void {
  viewTargets().set(view, targets);
}

export function targetsOf(view: object): Targets | undefined {
  return viewTargets().get(view);
}

export function limitSignal(signal: AbortSignal, limits: CheckLimits | undefined): void {
  Object.defineProperty(signal, LIMITS, { value: limits, configurable: true });
}

export function signalLimits(signal: AbortSignal): CheckLimits | undefined {
  // Only `limitSignal` writes the symbol.
  const carrying: AbortSignal & { readonly [LIMITS]?: CheckLimits | undefined } = signal;
  return carrying[LIMITS];
}
