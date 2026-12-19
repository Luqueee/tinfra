const summaries: Record<string, string> = {
  tinfra:
    'Define projects, provision resources, build clients, import contracts, generate artifacts and manage sessions.',
  'tinfra/vitest':
    'Pass vitest to project.test inside a Vitest test module, and run independent checks over one scenario with sweep.',
  'tinfra/node-test':
    'Pass nodeTest to project.test and select --runner=node:test when launching the project.',
  'tinfra/bun-test':
    'Pass bunTest to project.test and select --runner=bun:test when launching the project.',
  '@tinfra/kit':
    'Inspect a project, prepare and validate a manifest, write configuration and probe readiness.',
  '@tinfra/workspaces':
    'Run a service in a local or remote workspace, or verify your own runtime against the conformance suite.',
};

const reports = import.meta.glob('../../../packages/*/etc/*.api.md', {
  eager: true,
  query: '?raw',
  import: 'default',
});

function reference(report: unknown) {
  if (typeof report !== 'string') throw new Error('Expected a Markdown API report');
  const name = /^# Public API: (\S+)/.exec(report)?.[1];
  const blocks = [...report.matchAll(/^(`{3,})text\r?\n([\s\S]*?)^\1$/gm)];
  const declarations = blocks[0]?.[2];
  if (!name || !summaries[name] || !declarations) throw new Error(`Unknown API report: ${name}`);
  return {
    title: name,
    description: summaries[name],
    slug: `reference/${name.replace('@', '')}`,
    declarations,
    related: blocks[1]?.[2],
  };
}

export const references = Object.values(reports)
  .map(reference)
  .toSorted((a, b) => a.title.localeCompare(b.title));
if (references.length !== Object.keys(summaries).length) throw new Error('Missing API reports');
