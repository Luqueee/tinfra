import { Schema } from 'effect';
import type { WebContract } from './model';

const provenance = Schema.Struct({
  kind: Schema.Literals(['declared', 'static', 'observed']),
  source: Schema.NonEmptyString,
});
function routeParameters(pattern: string): string[] | undefined {
  const names: string[] = [];
  for (const segment of pattern === '/' ? [] : pattern.slice(1).split('/')) {
    const parameter = /^:([a-zA-Z_][a-zA-Z0-9_]*)$/.exec(segment);
    if (parameter?.[1]) names.push(parameter[1]);
    else if (!/^[a-zA-Z0-9_-]+$/.test(segment)) return undefined;
  }
  return names;
}

function routeIssue(pattern: string, parameters: readonly string[]): string | undefined {
  if (!pattern.startsWith('/') || (pattern !== '/' && pattern.endsWith('/')))
    return 'Route pattern must be an absolute path without a trailing slash';
  const names = routeParameters(pattern);
  if (!names) return 'Unsupported route segment';
  if (
    new Set(names).size !== names.length ||
    names.length !== parameters.length ||
    names.some((name, index) => parameters[index] !== name)
  )
    return 'Route parameters must match the unique pattern parameters in order';
  return undefined;
}

const route = Schema.Struct({
  pattern: Schema.NonEmptyString,
  parameters: Schema.Array(Schema.NonEmptyString),
}).check(Schema.makeFilter(({ pattern, parameters }) => routeIssue(pattern, parameters)));
const routeEvidence = Schema.Struct({
  subject: Schema.NonEmptyString,
  route,
  file: Schema.optionalKey(Schema.NonEmptyString),
  provenance: Schema.Struct({
    kind: Schema.Literals(['static', 'observed']),
    source: Schema.NonEmptyString,
  }),
});
const routeAssociation = Schema.Struct({
  pageId: Schema.NonEmptyString,
  subject: Schema.NonEmptyString,
  source: Schema.NonEmptyString,
});
const locator = Schema.Union([
  Schema.Struct({
    by: Schema.Literal('role'),
    role: Schema.NonEmptyString,
    name: Schema.optionalKey(Schema.String),
    exact: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({ by: Schema.Literal('label'), label: Schema.NonEmptyString }),
  Schema.Struct({ by: Schema.Literal('testId'), id: Schema.NonEmptyString }),
  Schema.Struct({ by: Schema.Literal('text'), text: Schema.NonEmptyString }),
]);
const element = Schema.Union([
  Schema.Struct({
    id: Schema.NonEmptyString,
    provenance,
    locator,
    // Only this fact lets a test fill the control; a label or a name does not.
    control: Schema.optionalKey(Schema.Literal('textInput')),
  }),
  Schema.Struct({ id: Schema.NonEmptyString, provenance, opaque: Schema.NonEmptyString }),
]);
const page = Schema.Struct({
  id: Schema.NonEmptyString,
  path: Schema.NonEmptyString,
  route: Schema.optionalKey(route),
  provenance,
  // The element that tells this page apart from others at the same address.
  marker: Schema.optionalKey(Schema.NonEmptyString),
  elements: Schema.Array(element),
});
export const webContract = Schema.Struct({
  version: Schema.Literal(1),
  protocol: Schema.Literal('web'),
  pages: Schema.Array(page),
  routeEvidence: Schema.optionalKey(Schema.Array(routeEvidence)),
  routeAssociations: Schema.optionalKey(Schema.Array(routeAssociation)),
});

/** Validate an external portable web contract, rejecting unknown properties. */
export function decodeWebContract(value: unknown): WebContract {
  return Schema.decodeUnknownSync(webContract, { onExcessProperty: 'error' })(value);
}
