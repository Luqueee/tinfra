import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { editor, repositoryOptions } from '../../project/fixtures/editor';

const use = `import { z } from 'zod';
import { documentClient } from '../../../src/runtime/databases/documents/collections';
import type { DocumentDriver } from '../../../src/runtime/databases/documents/driver';
import type { SqlDriver } from '../../../src/runtime/databases/relational/sql';
import { relationalClient } from '../../../src/runtime/databases/relational/tables';

const schema = {
  users: {
    columns: {
      id: { type: 'number', nullable: false },
      email: { type: 'string', nullable: false },
    },
    primaryKey: ['id'],
  },
  invoices: { columns: { total: { type: 'number', nullable: false } }, primaryKey: [] },
} as const;
declare const sql: SqlDriver<'named'>;
declare const documents: DocumentDriver<string, true, true>;
declare const signal: AbortSignal;

const db = await relationalClient(sql, {}, { schema, signal });
db.count('/*table*/');
db.find('users', { /*column*/ });

const collections = { bots: z.object({ name: z.string() }), notes: z.object({ text: z.string() }) };
const store = await documentClient(documents, {}, { database: 'app', collections, signal });
store.count('/*collection*/');
`;

it('completes table, column and collection names', { timeout: 60_000 }, () => {
  const ide = editor(dirname(fileURLToPath(import.meta.url)), use, repositoryOptions());
  expect(ide.offered('table')).toEqual(['invoices', 'users']);
  expect(ide.offered('column')).toEqual(['email', 'id']);
  expect(ide.offered('collection')).toEqual(['bots', 'notes']);
});
