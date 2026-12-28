// Runs in the privileged job with nothing installed: no `tinfra`, no dependency.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { field, releaseTag } from './release-name';

export interface HostedRelease {
  readonly draft: boolean;
  readonly immutable: boolean;
  readonly assets: readonly string[];
}

/** What publishing needs from the place releases live. */
export interface ReleaseHost {
  /** The release of `tag`, drafts included; a published one wins over a draft. */
  find(tag: string): Promise<HostedRelease | undefined>;
  tagExists(tag: string): Promise<boolean>;
  createDraft(release: { tag: string; title: string; sourceSha: string }): Promise<void>;
  upload(tag: string, files: readonly string[]): Promise<void>;
  download(tag: string, name: string): Promise<Uint8Array>;
  publish(tag: string): Promise<void>;
  deleteDraft(tag: string): Promise<void>;
}

interface Asset {
  readonly name: string;
  readonly path: string;
  readonly bytes: Uint8Array;
}

const kebab = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const semver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** The component a descriptor names, when its archive is the one it describes. */
function checkDescriptor(text: string, stem: string, archive: Uint8Array) {
  const value: unknown = JSON.parse(text);
  const manifest = field(value, 'manifest');
  const id = String(field(manifest, 'id'));
  const version = String(field(manifest, 'componentVersion'));
  if (!kebab.test(id) || !semver.test(version) || stem !== `${id}-${version}`)
    throw new Error(`${stem}.json does not describe the component it is named after`);
  const packed = field(value, 'archive');
  if (
    field(packed, 'file') !== `${stem}.tgz` ||
    field(packed, 'size') !== archive.length ||
    field(packed, 'sha256') !== new Bun.CryptoHasher('sha256').update(archive).digest('hex')
  )
    throw new Error(`${stem}.tgz does not match its descriptor`);
  return { id, version };
}

/**
 * The descriptor and archive in `directory`, checked against each other again: the job that wrote
 * them ran build code.
 */
async function readRelease(directory: string) {
  const names = (await readdir(directory)).toSorted();
  const [descriptor = '', archive = ''] = names;
  const stem = descriptor.replace(/\.json$/, '');
  if (names.length !== 2 || descriptor !== `${stem}.json` || archive !== `${stem}.tgz`)
    throw new Error(`${directory} must hold exactly <id>-<version>.json and <id>-<version>.tgz`);
  const read = async (name: string): Promise<Asset> => {
    const path = join(directory, name);
    return { name, path, bytes: await Bun.file(path).bytes() };
  };
  const assets = [await read(archive), await read(descriptor)] as const;
  const text = Buffer.from(assets[1].bytes).toString();
  const component = checkDescriptor(text, stem, assets[0].bytes);
  return { tag: releaseTag(component), title: `${component.id} ${component.version}`, assets };
}

/** The first asset that does not come back from the host as it was built. */
async function changed(tag: string, assets: readonly Asset[], host: ReleaseHost) {
  for (const { name, bytes } of assets)
    if (Buffer.compare(await host.download(tag, name), bytes) !== 0) return name;
  return undefined;
}

function requireImmutable(tag: string, release: HostedRelease | undefined): void {
  if (release?.immutable !== true)
    throw new Error(
      `${tag} is published but not immutable. Enable immutable releases in the repository settings, delete this release and its tag, and publish again`,
    );
}

async function confirmPublished(
  tag: string,
  assets: readonly Asset[],
  found: HostedRelease,
  host: ReleaseHost,
): Promise<void> {
  const same =
    found.assets.length === assets.length &&
    assets.every(({ name }) => found.assets.includes(name)) &&
    (await changed(tag, assets, host)) === undefined;
  if (!same)
    throw new Error(
      `${tag} is already published with other content. Published versions never change: release a new version`,
    );
  requireImmutable(tag, found);
}

export interface Publication {
  /** Directory `prepareRelease` wrote. */
  readonly directory: string;
  /** Commit the release tags. */
  readonly sourceSha: string;
}

/** Publishes once. Running it again with the same files changes nothing. */
export async function publishRelease(
  { directory, sourceSha }: Publication,
  host: ReleaseHost,
): Promise<{ readonly tag: string; readonly published: boolean }> {
  if (!/^[0-9a-f]{40}$/.test(sourceSha)) throw new Error('The source commit must be a full SHA');
  const { tag, title, assets } = await readRelease(directory);
  const found = await host.find(tag);
  if (found && !found.draft) {
    await confirmPublished(tag, assets, found, host);
    return { tag, published: false };
  }
  // A draft creates no tag, so one here was made by hand and may point anywhere.
  if (await host.tagExists(tag))
    throw new Error(`Tag ${tag} exists without a published release; release a new version`);
  // A draft is an upload that was interrupted.
  if (found) await host.deleteDraft(tag);
  await host.createDraft({ tag, title, sourceSha });
  await host.upload(
    tag,
    assets.map(({ path }) => path),
  );
  const corrupted = await changed(tag, assets, host);
  if (corrupted !== undefined)
    throw new Error(`${corrupted} arrived changed; the draft of ${tag} stays unpublished`);
  await host.publish(tag);
  requireImmutable(tag, await host.find(tag));
  return { tag, published: true };
}
