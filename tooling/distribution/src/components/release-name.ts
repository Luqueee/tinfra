import { join } from 'node:path';

/** A property of parsed JSON; the publishing job installs nothing, so there is no schema library. */
export const field = (value: unknown, name: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined;

/** The tag, and so the GitHub release, of one version of a first-party component. */
export const releaseTag = (component: { readonly id: string; readonly version: string }) =>
  `components-${component.id}-v${component.version}`;

/**
 * Where release assets are downloaded from. The owner comes from the repository of the `tinfra`
 * package, so that moving the repository changes one line.
 */
export async function releaseBase(root: string): Promise<string> {
  const manifest: unknown = await Bun.file(join(root, 'packages/tinfra/package.json')).json();
  const url = String(field(field(manifest, 'repository'), 'url'));
  const found = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url);
  if (!found) throw new Error('repository.url of packages/tinfra/package.json is not on GitHub');
  return `https://github.com/${found[1]}/${found[2]}/releases/download/`;
}
