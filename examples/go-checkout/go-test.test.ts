import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import t from '#project';

const run = promisify(execFile);
const cwd = fileURLToPath(new URL('./go/', import.meta.url));

await test('runs concurrent Go billing tests against separate PostgreSQL servers', async (context) => {
  await using first = await t.start({ needs: ['db'] });
  await using second = await t.start({ needs: ['db'] });
  const databases = [
    { url: first.values.db.url, total: 2500 },
    { url: second.values.db.url, total: 4200 },
  ];
  const ports = databases.map(({ url }) => new URL(url).port);
  assert.notEqual(ports[0], ports[1], 'PostgreSQL ports must differ');

  const results = await Promise.allSettled(
    databases.map(({ url, total }) =>
      run('go', ['test', '-mod=readonly', '-count=1', '-run', '^TestBillingPostgres$', '-v'], {
        cwd,
        env: {
          ...process.env,
          TINFRA_TEST_DATABASE_URL: url,
          TINFRA_TEST_TOTAL_CENTS: String(total),
          PGSSLMODE: 'disable',
        },
      }),
    ),
  );
  for (const [index, result] of results.entries()) {
    const port = ports[index];
    assert.ok(
      result.status === 'fulfilled',
      `Go run ${index + 1} failed on PostgreSQL port ${port}`,
    );
    assert.ok(
      /^--- PASS: TestBillingPostgres(?:\s|$)/m.test(result.value.stdout),
      `Go run ${index + 1} did not pass TestBillingPostgres`,
    );
    context.diagnostic(`Go run ${index + 1} passed on PostgreSQL port ${port}`);
  }
});
