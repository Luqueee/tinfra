import { constants } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, resolve, relative, sep } from 'node:path';
import { generateWebModel } from '../../artifacts';
import type { SourceContext } from '../../sources/core';
import type { WebContract } from '../../protocols/contracts/web';
import type {
  WebDiscoveryDiagnostic,
  WebDiscoveryLevel,
  WebEvidenceConflict,
} from '../../sources/core';
import type { AutomaticWebRequest, ResolvedWebModel } from './discover';
export function discoveredWebArtifacts(
  contract: WebContract,
  discovery: {
    readonly level: WebDiscoveryLevel | undefined;
    readonly observed: boolean;
    readonly candidates: readonly string[];
    readonly diagnostics: readonly WebDiscoveryDiagnostic[];
    readonly conflicts: readonly WebEvidenceConflict[];
  },
) {
  const generated = generateWebModel({
    id: 'tinfra:automatic-web-discovery',
    bytes: new TextEncoder().encode(JSON.stringify(contract)),
  });
  return {
    ...generated,
    files: {
      ...generated.files,
      'discovery.json': `${JSON.stringify({ ...discovery, contract }, null, 2)}\n`,
    },
  };
}

function sourcePath(source: unknown): string {
  if (
    typeof source !== 'object' ||
    source === null ||
    !('path' in source) ||
    typeof source.path !== 'string'
  )
    throw new Error('Web source requires a JSON contract path');
  return source.path;
}

function projectPath(cwd: string, source: string): { path: string; name: string } {
  const path = resolve(cwd, source);
  const name = relative(cwd, path);
  if (!name || isAbsolute(name) || name === '..' || name.startsWith(`..${sep}`))
    throw new Error('Web contract path must be inside the project');
  return { path, name };
}

export const webAdapter = {
  kind: 'web',
  async plan(source: unknown, context: SourceContext) {
    const { path, name } = projectPath(context.cwd, sourcePath(source));
    if (!(await lstat(path)).isFile() || (await realpath(path)) !== path)
      throw new Error('Web contract must be a regular file without symbolic links');
    const bytes = await readFile(path, {
      signal: context.signal,
      flag: constants.O_RDONLY | constants.O_NOFOLLOW,
    });
    return generateWebModel({ id: name.split(sep).join('/'), bytes });
  },
};
export function automaticWebInputs(options: AutomaticWebRequest, model: ResolvedWebModel) {
  const { result, contract, candidates } = model;
  return discoveredWebArtifacts(contract, {
    level: result.level,
    observed: options.observe !== undefined,
    candidates,
    diagnostics: result.diagnostics,
    conflicts: result.conflicts,
  });
}

export function shouldCheckObservedWeb(options: AutomaticWebRequest, mayBeUnknown: boolean) {
  return mayBeUnknown || (options.bindingName !== undefined && options.observe === undefined);
}

export function assertSafeAutomaticWebWrite(
  options: AutomaticWebRequest,
  check: { readonly unknown: boolean; readonly missing: readonly string[] } | undefined,
  paths: readonly string[],
) {
  if (!options.check && check?.unknown && check.missing.length < paths.length)
    throw new Error(
      'Existing live web evidence cannot be replaced by static generation. Run tinfra test --generate after reviewing the consent notice.',
    );
}
