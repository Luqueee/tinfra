import type {
  PortableHttpOperation,
  PortableHttpParameter,
  PortableHttpResponse,
} from '../../../../protocols/contracts/http';
import { type Document, type DocumentSession, record } from '../../documents';
import type { Schemas } from '../../schemas/json-schema';

type Located = {
  readonly document: Document;
  readonly pointer: string;
  readonly object: Record<string, unknown>;
};
export type ImportContext = {
  readonly documents: DocumentSession;
  readonly schemas: Schemas;
  readonly document: Document;
};

export function only(
  object: Record<string, unknown>,
  allowed: readonly string[],
  where: string,
): void {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) throw new Error(`${where}: unsupported field ${key}`);
  }
}

async function dereference(
  documents: DocumentSession,
  document: Document,
  pointer: string,
  value: unknown,
): Promise<Located> {
  let located = { document, pointer, object: record(value, `${document.id}#${pointer}`) };
  const seen = new Set<string>();
  while ('$ref' in located.object) {
    only(located.object, ['$ref'], `${located.document.id}#${located.pointer}`);
    if (typeof located.object.$ref !== 'string') throw new Error('Reference must be a string');
    const next = await documents.reference(located.document, located.object.$ref);
    const id = `${next.document.id}#${next.fragment}`;
    if (seen.has(id)) throw new Error(`Cyclic non-schema reference: ${id}`);
    seen.add(id);
    located = { document: next.document, pointer: next.fragment, object: record(next.value, id) };
  }
  return located;
}

/** Rejects unsupported parameter schemas and reports whether the resolved one is an array. */
function requireParameterSchema(schemas: Schemas, id: string, location: string): boolean {
  const seen = new Set<string>();
  function check(current: string, arrayAllowed: boolean): boolean {
    if (seen.has(current)) throw new Error(`${id}: cyclic parameter schema`);
    seen.add(current);
    const object = record(schemas.get(current)?.schema, current);
    if (typeof object.$ref === 'string') return check(object.$ref, arrayAllowed);
    if (scalar(object)) return false;
    if (arrayAllowed && supportedArrayItems(object, current, check)) return true;
    throw new Error(
      `${id}: ${location} parameter must use a supported scalar${arrayAllowed ? ' or scalar array' : ''} schema`,
    );
  }
  return check(id, location === 'query');
}

function supportedArrayItems(
  object: Record<string, unknown>,
  current: string,
  check: (id: string, arrayAllowed: boolean) => void,
): boolean {
  if (object.type !== 'array' || object.items === undefined) return false;
  const items = record(object.items, `${current}/items`);
  if (typeof items.$ref === 'string') {
    check(items.$ref, false);
    return true;
  }
  return scalar(items);
}

function scalar(object: Record<string, unknown>): boolean {
  return (
    typeof object.type === 'string' &&
    ['string', 'number', 'integer', 'boolean'].includes(object.type)
  );
}

export async function parameter(
  { documents, schemas, document }: ImportContext,
  pointer: string,
  input: unknown,
): Promise<PortableHttpParameter> {
  const item = await dereference(documents, document, pointer, input);
  only(
    item.object,
    ['name', 'in', 'required', 'schema', 'description', 'deprecated', 'style', 'explode'],
    pointer,
  );
  const { name, schema, in: location, required, style, explode } = item.object;
  if (
    typeof name !== 'string' ||
    (location !== 'path' && location !== 'query' && location !== 'header') ||
    !validParameter(name, location, required, schema)
  )
    throw new Error(`${pointer}: invalid or unsupported parameter`);
  validateSerialization(location, style, explode, pointer);
  const schemaId = await schemas.add(item.document, `${item.pointer}/schema`, schema);
  // The client only writes arrays as repeated keys, so `?id=1,2` would be sent wrong.
  if (requireParameterSchema(schemas, schemaId, location) && explode === false)
    throw new Error(
      `${pointer}: array query parameters must be form/explode; explode false is supported only for scalars`,
    );
  return {
    name,
    in: location,
    required: required === true,
    schema: schemaId,
    ...parameterSerialization(location, style, explode),
  };
}

function validParameter(
  name: string,
  location: 'path' | 'query' | 'header',
  required: unknown,
  schema: unknown,
): boolean {
  return (
    /^[A-Za-z0-9_-]+$/.test(name) &&
    (required === undefined || typeof required === 'boolean') &&
    (location !== 'path' || required === true) &&
    schema !== undefined
  );
}

function parameterSerialization(location: string, style: unknown, explode: unknown) {
  return {
    ...(location === 'query' && style !== undefined ? { style: 'form' as const } : {}),
    // A scalar's `explode: false` has the same wire form, so it is left out.
    ...(location === 'query' && explode === true ? { explode: true as const } : {}),
  };
}

function validateSerialization(
  location: string,
  style: unknown,
  explode: unknown,
  pointer: string,
): void {
  if (location === 'query') {
    if (
      (style !== undefined && style !== 'form') ||
      (explode !== undefined && typeof explode !== 'boolean')
    )
      throw new Error(`${pointer}: only form/explode query parameters are supported`);
  } else if (
    (style !== undefined && style !== 'simple') ||
    (explode !== undefined && explode !== false)
  )
    throw new Error(`${pointer}: unsupported ${location} parameter serialization`);
}

export async function response(
  { documents, schemas, document }: ImportContext,
  pointer: string,
  status: string,
  input: unknown,
): Promise<PortableHttpResponse> {
  if (!/^[1-5]\d\d$/.test(status))
    throw new Error(`${pointer}: only explicit numeric response statuses are supported`);
  const item = await dereference(documents, document, pointer, input);
  only(item.object, ['description', 'content'], pointer);
  if (typeof item.object.description !== 'string')
    throw new Error(`${pointer}: response description is required`);
  if (item.object.content === undefined) return { status: Number(status) };
  const content = record(item.object.content, `${pointer}/content`);
  const type = jsonMediaType(content, `${pointer}/content`);
  const token = type.replace('/', '~1');
  const media = record(content[type], `${pointer}/content/${token}`);
  only(media, ['schema'], pointer);
  if (media.schema === undefined) throw new Error(`${pointer}: JSON response schema is required`);
  const schema = await schemas.add(
    item.document,
    `${item.pointer}/content/${token}/schema`,
    media.schema,
  );
  return { status: Number(status), schema };
}

/** The one JSON type of a response: `application/json` or a suffix such as `problem+json`. */
function jsonMediaType(content: Record<string, unknown>, where: string): string {
  const types = Object.keys(content);
  const json = types.filter((type) => /^application\/(?:[\w.-]+\+)?json$/.test(type));
  only(content, json, where);
  if (json.length > 1) throw new Error(`${where}: only one JSON media type is supported`);
  return json[0] ?? 'application/json';
}

export async function requestBody(
  { documents, schemas, document }: ImportContext,
  pointer: string,
  input: unknown,
): Promise<NonNullable<PortableHttpOperation['requestBody']>> {
  const item = await dereference(documents, document, pointer, input);
  only(item.object, ['description', 'required', 'content'], pointer);
  if (item.object.required !== undefined && typeof item.object.required !== 'boolean')
    throw new Error(`${pointer}: invalid request body required flag`);
  const content = record(item.object.content, `${pointer}/content`);
  only(content, ['application/json'], `${pointer}/content`);
  const media = record(content['application/json'], `${pointer}/content/application~1json`);
  only(media, ['schema'], pointer);
  if (media.schema === undefined)
    throw new Error(`${pointer}: JSON request body schema is required`);
  return {
    required: item.object.required === true,
    schema: await schemas.add(
      item.document,
      `${item.pointer}/content/application~1json/schema`,
      media.schema,
    ),
  };
}
