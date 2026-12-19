import { resolve } from 'node:path';

/**
 * `bun run version-packages` (`pin` alone is run by the release workflow): consumes the pending changesets with `changeset version`, records
 * them in the root CHANGELOG.md under the new version, pins the platform packages and refreshes
 * the lockfile. Package-root changelogs are not used: the architecture rules refuse them and the
 * four packages are released together, so one history covers them.
 */
const root = resolve(import.meta.dir, '../../../..');
const changesets = resolve(root, '.changeset');
const order = ['major', 'minor', 'patch'] as const;
type Bump = (typeof order)[number];

interface Entry {
  readonly bump: Bump;
  readonly summary: string;
}

function isBump(value: string): value is Bump {
  return order.some((bump) => bump === value);
}

/** The strongest bump named in the front matter, and the summary under it. */
export function parseChangeset(text: string): Entry | undefined {
  const match = /^---\n([\s\S]*?)\n---\n+([\s\S]*)$/.exec(text);
  if (!match) return undefined;
  const bumps = (match[1] ?? '')
    .split('\n')
    .map((line) => /:\s*['"]?(\w+)['"]?\s*$/.exec(line)?.[1] ?? '')
    .filter(isBump);
  const bump = order.find((candidate) => bumps.includes(candidate));
  const summary = (match[2] ?? '').trim();
  return bump && summary ? { bump, summary } : undefined;
}

async function pending(): Promise<Entry[]> {
  const names = (await Array.fromAsync(new Bun.Glob('*.md').scan({ cwd: changesets, dot: true })))
    .filter((name) => name !== 'README.md')
    .toSorted();
  const texts = await Promise.all(names.map((name) => Bun.file(resolve(changesets, name)).text()));
  return texts.flatMap((text) => parseChangeset(text) ?? []);
}

/** The section of one version: entries grouped under Major, Minor and Patch Changes. */
export function renderSection(version: string, entries: readonly Entry[]): string {
  const groups = order.flatMap((bump) => {
    const lines = entries.filter((entry) => entry.bump === bump);
    if (lines.length === 0) return [];
    const title = `${bump[0]?.toUpperCase()}${bump.slice(1)} Changes`;
    return [
      `### ${title}\n\n${lines.map((entry) => `- ${entry.summary.replaceAll('\n', '\n  ')}`).join('\n')}\n`,
    ];
  });
  return `## ${version}\n\n${groups.join('\n')}`;
}

function run(command: string, args: readonly string[]): void {
  const result = Bun.spawnSync([command, ...args], {
    cwd: root,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if (!result.success) throw new Error(`${command} ${args.join(' ')} failed`);
}

async function prepend(section: string): Promise<void> {
  const file = resolve(root, 'CHANGELOG.md');
  const heading = '# Changelog\n\n';
  const current = await Bun.file(file).text();
  if (!current.startsWith(heading)) throw new Error('CHANGELOG.md must start with "# Changelog"');
  await Bun.write(file, `${heading}${section}\n${current.slice(heading.length)}`);
}

const platformPackages = ['@tinfra/discovery-go-linux-x64', '@tinfra/discovery-go-darwin-arm64'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readManifest(path: string): Promise<Record<string, unknown>> {
  const value: unknown = await Bun.file(resolve(root, path)).json();
  if (!isRecord(value)) throw new Error(`${path} is not a manifest`);
  return value;
}

async function pin(
  path: string,
  field: 'optionalDependencies' | 'peerDependencies',
  version: string,
): Promise<void> {
  const manifest = await readManifest(path);
  const section = manifest[field];
  if (!isRecord(section)) throw new Error(`${path} has no ${field}`);
  for (const name of platformPackages) section[name] = version;
  await Bun.write(resolve(root, path), `${JSON.stringify(manifest, null, 2)}\n`);
}

async function pinPlatformPackages(): Promise<void> {
  const { version } = await readManifest('packages/tinfra/package.json');
  if (typeof version !== 'string') throw new Error('packages/tinfra/package.json has no version');
  await pin('packages/cli/package.json', 'optionalDependencies', version);
  await pin('packages/tinfra/package.json', 'peerDependencies', version);
}

async function main(): Promise<void> {
  const entries = await pending();
  if (entries.length === 0) throw new Error('No changesets to release');
  run('bun', ['run', 'changeset', 'version']);
  const library: unknown = await Bun.file(resolve(root, 'packages/tinfra/package.json')).json();
  const version =
    typeof library === 'object' && library !== null && 'version' in library
      ? library.version
      : undefined;
  if (typeof version !== 'string') throw new Error('packages/tinfra/package.json has no version');
  await prepend(renderSection(version, entries));
  await pinPlatformPackages();
  run('bun', ['install', '--lockfile-only']);
}

if (import.meta.main) {
  if (process.argv[2] === 'pin') await pinPlatformPackages();
  else await main();
}
