import { fileURLToPath } from 'node:url';
import { diagnose } from './diagnose';
import type { Diagnostic } from './diagnostic';
import { TAG } from './read';

// Where the code of each installed copy lives: `tinfra` prints the message only of errors made there.
const sources = Symbol.for('tinfra.sources');
const registered: unknown = Reflect.get(globalThis, sources);
const copies = registered instanceof Set ? registered : new Set<string>();
Reflect.set(globalThis, sources, copies);
const own = new URL('../../', import.meta.url);
copies.add(own.pathname).add(fileURLToPath(own));

// The family is recognized by data every installed copy of Tinfra agrees on, never by `instanceof`.

/**
 * Names an exported class for `is`. The name sits on its prototype, so every error of the class and
 * of its subclasses carries it, and it is explicit, so it holds across copies and minifiers.
 */
export function tagError(errorClass: { readonly prototype: object }, name: string): void {
  Object.defineProperty(errorClass.prototype, TAG, { value: `tinfra/${name}` });
}

// Reads the descriptor, so that no getter of the thrown value runs.
const ownTag = (object: object): unknown => Object.getOwnPropertyDescriptor(object, TAG)?.value;

function inherits(value: unknown, matches: (prototype: object) => boolean): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (typeof prototype !== 'object' || prototype === null) return false;
  return matches(prototype) || inherits(prototype, matches);
}

/**
 * The base of every error that Tinfra exports, with a stable machine-readable code and an optional
 * original cause. Recognize one with `TinfraError.is`, or with `is` of its class.
 *
 * @remarks Codes of the environment include `resource_failed`, `dependency_cycle`, `timeout`,
 * `unknown_binding`, `name_taken`, `scope_violation`, `invalid_binding`, `capability_registered`,
 * `missing_resource`, `missing_schema`, `migration_failed`, `missing_output`,
 * `isolation_unsupported`, `missing_binary`, `expectation_failed`, `invalid_network`,
 * `network_busy`, `scenario_failed`, `check_failed`, `check_incomplete`, `neither_order`, `operation_crashed` and
 * `unreachable_address`. Protocol,
 * database and import errors use `http_status`, `http_validation`, `http_parse`, `grpc_status`,
 * `constraint_violation`, `invalid_compose`, `invalid_contract` and `invalid_descriptor`;
 * `SourceError`, `ProjectError` and `ComponentError` have several each.
 */
export class TinfraError extends Error {
  static {
    tagError(this, 'TinfraError');
  }

  /**
   * Whether `value` is an error of this class, also one made by another installed copy of Tinfra.
   * A subclass of your own recognizes only its own errors. Never throws, whatever was thrown.
   * @param value - Anything, usually a caught value.
   */
  static is<T extends TinfraError>(this: { readonly prototype: T }, value: unknown): value is T {
    try {
      const tag = ownTag(this.prototype);
      // Without a name, no copy of the class exists to agree with: the class itself is its identity.
      return inherits(value, (prototype) =>
        tag === undefined ? prototype === this.prototype : ownTag(prototype) === tag,
      );
    } catch {
      return false;
    }
  }

  /**
   * What may leave the process about a thrown value: versioned, bounded data with codes and no
   * message, cause or stack. Runs no code of the value and never throws.
   * @param value - Anything, usually a caught value.
   */
  static diagnose(value: unknown): Diagnostic {
    return diagnose(value);
  }

  /**
   * Creates an error with its code, message and standard error options.
   * @param code - Stable snake_case identifier.
   * @param message - Human-readable explanation.
   * @param options - Standard error options, including the original cause.
   */
  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'TinfraError';
  }
}
