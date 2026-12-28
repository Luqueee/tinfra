import { createHash } from 'node:crypto';
import type { ComponentManifestFile, ComponentPackage } from '../model';

export function digest(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Code unit order, independent of the locale. */
export function compare(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export interface Content {
  readonly packages: readonly Pick<ComponentPackage, 'name' | 'version'>[];
  readonly files: readonly ComponentManifestFile[];
  readonly target?: string;
}

/** Content identity: runtime package versions, logical paths, sizes, digests and target. */
export function identity({ packages, files, target }: Content): string {
  const canonical = {
    packages: packages
      .map(({ name, version }) => [name, version] as const)
      .toSorted((a, b) => compare(a[0], b[0]) || compare(a[1], b[1])),
    files: files
      .map(({ path, size, sha256 }) => [path, size, sha256] as const)
      .toSorted((a, b) => compare(a[0], b[0])),
    target: target ?? null,
  };
  return digest(`tinfra-component-v1\n${JSON.stringify(canonical)}`);
}
