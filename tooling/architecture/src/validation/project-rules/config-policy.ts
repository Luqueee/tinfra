import { listDirectory } from '../registry/files';
import path from 'node:path';
import type { Diagnostic, Registry } from '../registry/model';

const ignored: Record<string, true> = {
  '.git': true,
  '.worktree': true,
  node_modules: true,
  dist: true,
  build: true,
  coverage: true,
  '.turbo': true,
};
const centralConfig =
  /^(?:\.oxlintrc(?:\..+)?|\.oxfmtrc(?:\..+)?|oxlint\.config\..+|oxfmt\.config\..+|\.eslintrc(?:\..+)?|eslint\.config\..+|\.prettierrc(?:\..+)?|prettier\.config\..+)$/;

function approvedTypeScriptConfig(file: string, registry: Registry): boolean {
  if (file === 'tsconfig.json' || file === 'tsconfig.base.json') return true;
  if (file === 'tests/distribution/tsconfig.json') return true;
  if (file === 'examples/react-router-ssr/tsconfig.json' || file === 'website/tsconfig.json')
    return true;
  if (
    (registry.toolingRoots ?? []).some(
      (source) => file === `${path.posix.dirname(source)}/tsconfig.json`,
    )
  )
    return true;
  return registry.packages.some(
    (item) =>
      file === `${item.path}/tsconfig.json` || file === `${item.path}/typetest/tsconfig.json`,
  );
}

function unapprovedConfig(name: string, file: string, registry: Registry): boolean {
  const typescriptConfig = /^tsconfig(?:\..+)?\.json$/.test(name);
  return (
    (typescriptConfig && !approvedTypeScriptConfig(file, registry)) ||
    (centralConfig.test(name) && file.includes('/'))
  );
}

async function inspect(
  directory: string,
  root: string,
  registry: Registry,
  diagnostics: Diagnostic[],
): Promise<void> {
  for (const entry of await listDirectory(directory)) {
    const absolute = path.join(directory, entry.name);
    const file = path.relative(root, absolute).split(path.sep).join('/');
    if (entry.isSymbolicLink) continue;
    if (entry.isDirectory) {
      if (!ignored[entry.name] || file.split('/').includes('src'))
        await inspect(absolute, root, registry, diagnostics);
      continue;
    }
    if (!entry.isFile) continue;
    if (unapprovedConfig(entry.name, file, registry))
      diagnostics.push({
        ruleId: 'POLICY-002',
        path: file,
        message:
          'Remove the unapproved configuration; use the central configuration or an authorized project config.',
      });
  }
}

export async function configPolicyDiagnostics(
  root: string,
  registry: Registry,
): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  await inspect(root, root, registry, diagnostics);
  return diagnostics;
}
