import { $ } from 'bun';
import { createTempDirectory, exec } from '../process';
import { join, resolve } from 'node:path';
import { checkReferences } from '../components';
import { distributionPackages, releaseVersion } from '../workspaces';
import { verifyColdConsumers } from './cold-consumer';
import { checkConsumerCoverage } from './consumer-coverage';
import { packEmbeddedFixture, verifyEmbeddedConsumer } from './embedded-consumer';
import { checkOfflineImport, checkSizes } from './footprint';

const root = resolve(import.meta.dir, '../../../..');
const output = process.argv[2] ? resolve(process.argv[2]) : undefined;
const packages = (await distributionPackages(root)).filter((item) => !item.private);
const consumerTypes = [
  'consumer.ts',
  'components/consumer-entry-types.ts',
  'web/consumer-web.ts',
  'protocols/consumer-rpc.ts',
  'project/types.ts',
  'project/api.ts',
  'components/consumer-components.ts',
  'components/consumer-services.ts',
  'protocols/consumer-gin.ts',
  'consumer-resources.ts',
  'project/consumer-bun.ts',
  'consumer-databases.ts',
  'project/consumer-container-options.ts',
  'project/consumer-expect.ts',
  'project/consumer-pipe.ts',
  'project/consumer-sweep.ts',
  'project/consumer-sandbox.ts',
  'protocols/consumer-network.ts',
  'protocols/consumer-at-once.ts',
];
const consumerScripts = [
  'consumer.mjs',
  'web/consumer-web.mjs',
  'web/consumer-include.mjs',
  'protocols/consumer-rpc.mjs',
  'project/consumer.mjs',
  'consumer-resources.mjs',
  'consumer-databases.mjs',
  'project/consumer-container-options.mjs',
  'project/consumer-expect.mjs',
  'project/consumer-pipe.mjs',
  'project/consumer-runner-port.mjs',
  'project/consumer-sweep.mjs',
  'project/consumer-sandbox.mjs',
  'protocols/consumer-network.mjs',
  'protocols/consumer-at-once.mjs',
];
// `bun:test` does not load under Node, so these run only with Bun.
const bunConsumerScripts = ['project/consumer-bun.mjs'];
const consumerSources = async (names: readonly string[]) =>
  (
    await Promise.all(
      names.map((name) => Bun.file(resolve(root, 'tests/distribution', name)).text()),
    )
  ).join('\n');
checkConsumerCoverage(
  root,
  packages,
  await consumerSources(consumerTypes),
  await consumerSources([...consumerScripts, ...bunConsumerScripts]),
);
const version = await releaseVersion(root);
// Retained archives are released: each component the SDK names must already be downloadable.
if (output) await checkReferences(root);
const temp = await createTempDirectory('tinfra-distribution-');
try {
  const archives: { name: string; path: string }[] = [];
  for (const [index, item] of packages.entries()) {
    const name = output
      ? `${item.name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`
      : `package-${index}.tgz`;
    const path = join(temp, name);
    exec('bun', ['pm', 'pack', '--filename', path, '--ignore-scripts'], {
      cwd: resolve(root, item.path),
      stdio: 'inherit',
    });
    if (output) {
      const staging = join(temp, `stage-${index}`);
      await $`mkdir ${staging}`.quiet();
      exec('tar', ['-xzf', path, '-C', staging]);
      await Bun.write(join(staging, 'package/LICENSE'), Bun.file(join(root, 'LICENSE')));
      exec('tar', ['-czf', path, '-C', staging, 'package']);
      await $`rm -rf ${staging}`.quiet();
    }
    archives.push({ name: item.name, path });
  }
  checkSizes(archives);
  const tinfra = archives.find((item) => item.name === 'tinfra');
  if (!tinfra) throw new Error('No tinfra tarball was packed');
  exec('bash', [join(import.meta.dir, 'verify-analyzer.sh'), tinfra.path], { stdio: 'inherit' });
  const embeddedArchive = await packEmbeddedFixture(root, temp);
  const fakeBin = join(temp, 'fake-bin');
  await $`mkdir ${fakeBin}`.quiet();
  const goMarker = join(temp, 'go-invoked');
  await Bun.write(join(fakeBin, 'go'), `#!/bin/sh\nprintf invoked > "$TINFRA_GO_MARKER"\nexit 1\n`);
  await $`chmod 755 ${join(fakeBin, 'go')}`.quiet();
  await verifyColdConsumers(root, packages, archives);
  await Bun.write(join(temp, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  const dependencies = [
    'ajv@8.17.1',
    'vitest@5.1.2',
    'microsandbox@0.8.7',
    'nestlet@0.3.0',
    '@types/node@26.6.11',
    '@types/bun@1.5.0',
    ...archives.map((item) => item.path),
    embeddedArchive,
  ];
  exec(
    'npm',
    ['install', '--foreground-scripts', '--no-audit', '--no-fund', '--save-exact', ...dependencies],
    {
      cwd: temp,
      env: { ...Bun.env, PATH: `${fakeBin}:${Bun.env.PATH}`, TINFRA_GO_MARKER: goMarker },
      stdio: 'inherit',
    },
  );
  if (await Bun.file(goMarker).exists())
    throw new Error('Installing packages unexpectedly invoked Go');
  await checkOfflineImport(packages, dependencies);
  const sample = join(temp, 'sample');
  await $`mkdir ${sample}`.quiet();
  for (const name of ['package.json', 'server.js'])
    await Bun.write(join(sample, name), Bun.file(resolve(root, 'examples/kit/sample', name)));
  exec('npm', ['exec', '--offline', '--', 'tinfra', 'add', 'sample', '--yes'], {
    cwd: temp,
    stdio: 'inherit',
  });
  if ((await Bun.file(join(temp, '.env.example')).text()).trim() !== 'GREETING=')
    throw new Error(
      'The installed tinfra command did not generate the sample environment template',
    );
  await $`cp -r ${resolve(root, 'packages/tinfra/test/protocols/clients/rpc/fixtures')} ${join(temp, 'clients-tls')}`.quiet();
  await Bun.write(
    join(temp, 'clients-tls/complete.pb'),
    Bun.file(
      resolve(root, 'packages/tinfra/test/sources/compiler/fixtures/descriptors/complete.pb'),
    ),
  );
  for (const dir of ['protocols', 'web', 'project']) await $`mkdir ${join(temp, dir)}`.quiet();
  for (const name of [
    ...consumerTypes,
    ...consumerScripts,
    ...bunConsumerScripts,
    'consumer-openapi.json',
    'consumer-runner.mjs.txt',
    'project/own-runner.mjs',
    'tsconfig.json',
  ]) {
    await Bun.write(join(temp, name), Bun.file(resolve(root, 'tests/distribution', name)));
  }
  await Bun.write(
    join(temp, 'clients-tls.mjs'),
    Bun.file(resolve(root, 'packages/tinfra/test/protocols/clients/rpc/client/clients-tls.mjs')),
  );
  for (const runner of ['node', 'bun'])
    for (const script of [...consumerScripts, 'clients-tls.mjs'])
      exec(runner, [script], { cwd: temp, stdio: 'inherit' });
  for (const script of bunConsumerScripts) exec('bun', [script], { cwd: temp, stdio: 'inherit' });
  await verifyEmbeddedConsumer(root, temp);
  exec(resolve(root, 'node_modules/.bin/tsc'), ['--project', join(temp, 'tsconfig.json')], {
    cwd: temp,
    stdio: 'inherit',
  });
  if (output) {
    await $`mkdir -p ${output}`.quiet();
    for (const { path } of archives)
      await Bun.write(join(output, path.slice(temp.length + 1)), Bun.file(path));
  }
} finally {
  await $`rm -rf ${temp}`.quiet();
}
