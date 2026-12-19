import { resolve } from 'node:path';
import { rollup } from './rollup';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readObject(file: string): Promise<Record<string, unknown>> {
  const value: unknown = await Bun.file(file).json();
  if (!isObject(value)) throw new Error(`Expected an object in ${file}`);
  return value;
}

async function workspacePaths(root: string): Promise<string[]> {
  const value = (await readObject(resolve(root, 'package.json'))).workspaces;
  if (!Array.isArray(value) || !value.every((item: unknown) => typeof item === 'string'))
    throw new Error('Expected a list of workspace paths');
  return value;
}

export interface ApiReport {
  baseline: string;
  content: string;
}

function block(title: string, items: readonly string[]): string[] {
  if (items.length === 0) return [];
  const body = items.join('\n\n');
  // Markdown needs a fence longer than any run of backticks inside it (TSDoc examples have some).
  const fence = '`'.repeat(
    Math.max(3, ...[...body.matchAll(/`+/g)].map(([run]) => run.length + 1)),
  );
  return [`## ${title}\n\n${fence}text\n${body}\n${fence}\n`];
}

function entryReport(
  workspacePath: string,
  packageRoot: string,
  name: string,
  [entry, conditions]: [string, unknown],
): ApiReport {
  if (
    !(entry === '.' || /^\.\/[a-zA-Z0-9/_-]+$/.test(entry)) ||
    !isObject(conditions) ||
    typeof conditions.types !== 'string'
  )
    throw new Error(`Unsupported public entry ${name}:${entry}`);
  const { exported, referenced } = rollup(packageRoot, resolve(packageRoot, conditions.types));
  const sections = [
    ...block('Exports', exported),
    ...block('Referenced, not exported', referenced),
  ];
  const filename = entry === '.' ? 'index' : entry.slice(2).replaceAll('/', '--');
  return {
    baseline: `${workspacePath}/etc/${filename}.api.md`,
    content: `# Public API: ${name}${entry === '.' ? '' : entry.slice(1)}\n\n<!-- Changes require maintainer review. -->\n\n${sections.join('\n')}`,
  };
}

async function packageReports(root: string, workspacePath: string): Promise<ApiReport[]> {
  if (workspacePath.includes('*'))
    throw new Error(`Unsupported workspace pattern: ${workspacePath}`);
  const packageRoot = resolve(root, workspacePath);
  const manifest = await readObject(resolve(packageRoot, 'package.json'));
  if (typeof manifest.name !== 'string' || !isObject(manifest.exports))
    throw new Error(`Missing public exports in ${workspacePath}`);
  if (Object.keys(manifest.exports).length === 0) {
    if (
      manifest.name === '@tinfra/cli' &&
      isObject(manifest.bin) &&
      typeof manifest.bin['tinfra-cli'] === 'string'
    )
      return [];
    throw new Error(`No public exports in ${workspacePath}`);
  }
  const name = manifest.name;
  return Object.entries(manifest.exports)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map((entry) => entryReport(workspacePath, packageRoot, name, entry));
}

export async function apiReports(root: string): Promise<ApiReport[]> {
  const reports = (
    await Promise.all(
      (await workspacePaths(root)).map((workspacePath) => packageReports(root, workspacePath)),
    )
  ).flat();
  if (new Set(reports.map((report) => report.baseline)).size !== reports.length)
    throw new Error('Public entries map to the same API baseline');
  return reports;
}

async function baselineError(root: string, report: ApiReport): Promise<string[]> {
  const file = Bun.file(resolve(root, report.baseline));
  return !(await file.exists())
    ? [`Missing API baseline: ${report.baseline}`]
    : (await file.text()) !== report.content
      ? [`API report drift: ${report.baseline}`]
      : [];
}

export async function apiDrift(root: string, reports: ApiReport[]): Promise<string[]> {
  const expected = new Set(reports.map((report) => report.baseline));
  const errors = (await Promise.all(reports.map((report) => baselineError(root, report)))).flat();
  const directories = (await workspacePaths(root)).map((workspacePath) => `${workspacePath}/etc`);
  for (const directory of directories) {
    const path = resolve(root, directory);
    // A missing etc directory has no baselines to be obsolete.
    if (
      !(await Bun.file(path)
        .stat()
        .then(
          () => true,
          () => false,
        ))
    )
      continue;
    for (const entry of new Bun.Glob('*').scanSync({ cwd: path, onlyFiles: false, dot: true })) {
      const baseline = `${directory}/${entry}`;
      if (entry.endsWith('.api.md') && !expected.has(baseline))
        errors.push(`Obsolete API baseline: ${baseline}`);
    }
  }
  return errors;
}
