import { external } from '../../../src/infrastructure';
import type { Importer } from '../../../src/runtime';
import { expectTypeOf } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';

declare const importer: Importer<{ db: { host: string; port: string } }>;

async function checks() {
  const t = tinfra.use(importer).bind('api', () => external({ url: 'x' }));
  await using env = await t.start(['db', 'api']);
  expectTypeOf(env.db.port).toEqualTypeOf<string>();
  expectTypeOf(env.db).not.toHaveProperty('url');
}
export type Checks = typeof checks;
