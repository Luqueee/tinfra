import { realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { inspectScriptSource, sha256, treeDigest } from '../../../core';
import { sourcePackageIdentity } from '../../../core/fingerprint';
import type { FastifySourceOptions } from '../model';

export async function fastifyFingerprint(
  input: FastifySourceOptions,
  cwd: string,
): Promise<string | undefined> {
  try {
    const root = resolve(cwd, input.root);
    if ((await realpath(root)) !== root) return undefined;
    const adapter = await sourcePackageIdentity();
    return sha256(
      JSON.stringify({
        root,
        entry: input.entry,
        operations: input.operations,
        source: await treeDigest(root, {
          sourceFilter: /\.(?:[cm]?[jt]sx?|json)$/,
          inspectSource: inspectScriptSource,
        }),
        adapterCode: adapter.code,
        typescript: await treeDigest(createRequire(adapter.entry).resolve('typescript')),
      }),
    );
  } catch {
    return undefined;
  }
}
