import { external } from '../../../src/infrastructure';
import type { Importer } from '../../../src/runtime';
import { expectTypeOf } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';

declare const importer: Importer<{ db: { host: string; port: string } }>;

async function checks() {
  const t = tinfra.include(importer).bind('api', () => external({ url: 'x' }));
  await using lab = await t.start({ needs: ['db', 'api'] });
  expectTypeOf(lab.values.db.port).toEqualTypeOf<string>();
  expectTypeOf(lab.values.db).not.toHaveProperty('url');
}
export type Checks = typeof checks;
