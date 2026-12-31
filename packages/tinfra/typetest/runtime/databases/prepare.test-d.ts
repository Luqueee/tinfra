import { expectTypeOf } from 'vitest';
import type { Document, DocumentConnection } from '../../../src/runtime/databases/documents/driver';

type Prepare = NonNullable<DocumentConnection['prepare']>;

declare const connection: DocumentConnection;
declare const before: Omit<DocumentConnection, 'prepare'>;
declare const document: Document;

// A driver written without `prepare` is still a driver, and a caller has to ask whether it has it.
expectTypeOf(before).toExtend<DocumentConnection>();
// @ts-expect-error `prepare` is optional
connection.prepare(document);
expectTypeOf(connection.prepare?.(document)).toEqualTypeOf<ReturnType<Prepare> | undefined>();

expectTypeOf<Parameters<Prepare>>().toEqualTypeOf<[document: Document]>();
expectTypeOf<ReturnType<Prepare>>().toEqualTypeOf<{
  readonly document: Document;
  readonly stored: Document;
}>();

declare const prepared: ReturnType<Prepare>;
// @ts-expect-error `document` is read-only
prepared.document = document;
// @ts-expect-error `stored` is read-only
prepared.stored = document;

// Both are required.
expectTypeOf<(given: Document) => { document: Document }>().not.toExtend<Prepare>();
expectTypeOf<(given: Document) => { stored: Document }>().not.toExtend<Prepare>();
