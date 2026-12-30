import { resolve } from 'node:path';
import { publicEntries, workspacePaths } from './entries';
import type { PublicEntry } from './entries';
import { rollup } from './rollup';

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

function entryReport(root: string, entry: PublicEntry): ApiReport {
  const { exported, referenced } = rollup(resolve(root, entry.workspace), entry.types);
  const sections = [
    ...block('Exports', exported),
    ...block('Referenced, not exported', referenced),
  ];
  const filename = entry.subpath === '.' ? 'index' : entry.subpath.slice(2).replaceAll('/', '--');
  return {
    baseline: `${entry.workspace}/etc/${filename}.api.md`,
    content: `# Public API: ${entry.name}\n\n<!-- Changes require maintainer review. -->\n\n${sections.join('\n')}`,
  };
}

export async function apiReports(root: string): Promise<ApiReport[]> {
  const reports = (await publicEntries(root)).map((entry) => entryReport(root, entry));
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
