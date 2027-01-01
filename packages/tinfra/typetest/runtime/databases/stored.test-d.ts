import { expectTypeOf } from 'vitest';
import type { Document, DocumentConnection } from '../../../src/runtime/databases/documents/driver';

type Stored = NonNullable<DocumentConnection['stored']>;

// A connection without `stored` is still a connection.
declare const without: Omit<DocumentConnection, 'stored'>;
const connection: DocumentConnection = without;

// @ts-expect-error -- a connection may not have it, so a call checks first.
connection.stored({ _id: 'a' });

expectTypeOf<Parameters<Stored>>().toEqualTypeOf<[document: Document]>();
expectTypeOf<ReturnType<Stored>>().toEqualTypeOf<Document>();
