import type { PortableSchema } from './model';
import { bundleSchemas, type SchemaBundle } from './bundle';
import { listKeys, mapKeys, scalarKeys, schemaKeys } from './keywords';
type Keywords = Readonly<Record<string, true>>;

// Annotated: `typeof bundleSchemas` is not nameable outside the package.
export const jsonSchemaCodec: {
  bundleSchemas: (schemas: readonly PortableSchema[]) => SchemaBundle;
  listKeys: Keywords;
  mapKeys: Keywords;
  scalarKeys: Keywords;
  schemaKeys: Keywords;
} = { bundleSchemas, listKeys, mapKeys, scalarKeys, schemaKeys };
