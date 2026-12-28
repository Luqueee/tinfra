// Runs in the privileged job with nothing installed: no `tinfra`, no dependency.
import { exec } from '../process';
import type { HostedRelease, ReleaseHost } from './publish';
import { field } from './release-name';

const gh = (...args: string[]) => exec('gh', args);

/** One line of the `--jq` output below. */
function parseRelease(line: string): HostedRelease & { readonly tag: unknown } {
  const value: unknown = JSON.parse(line);
  const assets = field(value, 'assets');
  return {
    tag: field(value, 'tag'),
    draft: field(value, 'draft') === true,
    immutable: field(value, 'immutable') === true,
    assets: Array.isArray(assets) ? assets.map(String) : [],
  };
}

/** The list, unlike the endpoint of one tag, also has drafts. */
async function find(repository: string, tag: string): Promise<HostedRelease | undefined> {
  const lines = gh(
    'api',
    '--paginate',
    `repos/${repository}/releases?per_page=100`,
    '--jq',
    '.[] | {tag: .tag_name, draft, immutable, assets: [.assets[].name]}',
  );
  const found = lines
    .split('\n')
    .filter(Boolean)
    .map(parseRelease)
    .filter((item) => item.tag === tag);
  return found.find((item) => !item.draft) ?? found[0];
}

async function tagExists(repository: string, tag: string): Promise<boolean> {
  const path = `repos/${repository}/git/matching-refs/tags/${tag}`;
  return gh('api', path, '--jq', '.[].ref').split('\n').includes(`refs/tags/${tag}`);
}

/** `exec` returns text; an archive is bytes. */
async function download(repository: string, tag: string, name: string): Promise<Uint8Array> {
  const result = Bun.spawnSync(
    ['gh', 'release', 'download', tag, '--repo', repository, '--pattern', name, '--output', '-'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  if (!result.success)
    throw new Error(`Cannot download ${name} of ${tag}\n${result.stderr.toString()}`);
  return result.stdout;
}

/** The releases of `repository` (`owner/name`), through the `gh` CLI and its `GH_TOKEN`. */
export function githubHost(repository: string): ReleaseHost {
  const release = (...args: string[]) => gh('release', ...args, '--repo', repository);
  return {
    find: async (tag) => find(repository, tag),
    tagExists: async (tag) => tagExists(repository, tag),
    download: async (tag, name) => download(repository, tag, name),
    async createDraft({ tag, title, sourceSha }) {
      const notes = `Tinfra component, built from ${sourceSha}.`;
      const flags = ['--draft', '--latest=false', '--target', sourceSha];
      release('create', tag, ...flags, '--title', title, '--notes', notes);
    },
    async upload(tag, files) {
      release('upload', tag, ...files);
    },
    async publish(tag) {
      release('edit', tag, '--draft=false', '--latest=false');
    },
    async deleteDraft(tag) {
      release('delete', tag, '--yes');
    },
  };
}
