import release from '../data/tinfra-release.json';
import type { Demo, DemoFile } from '../types/demo';
import { siteUrl } from './seo';

export const demoMarker = /^\[(tinfra|nestlet)-demo:([a-z0-9-]+)\]$/;

/** Tinfra demos are keyed by their id; other libraries' directories carry the library's name. */
export const demoKey = (library: string, id: string) =>
  library === 'tinfra' ? id : `${library}-${id}`;

const fenceLanguages: Record<string, string> = {
  go: 'go',
  js: 'javascript',
  py: 'python',
  sh: 'sh',
};

export const demoLanguage = (name: string) =>
  fenceLanguages[name.slice(name.lastIndexOf('.') + 1)] ?? 'typescript';

/** Source of a demo's directory or file: the Tinfra release, or this site's Nestlet examples. */
export function sourceUrl(demo: Demo, path: string, lines?: string) {
  const anchor = lines ? `#L${lines.replace('-', '-L')}` : '';
  const repository = demo.library === 'nestlet' ? 'Luqueee/portfolio' : 'tinfra-dev/tinfra';
  // Nestlet examples are pinned to the portfolio commit that published them.
  const ref =
    demo.library === 'nestlet' ? '7400137fbaca191f6533640184f45336707a9bdd' : `v${release.version}`;
  return `https://github.com/${repository}/${path.includes('.') ? 'blob' : 'tree'}/${ref}/${path}${anchor}`;
}

export const fileUrl = (demo: Demo, file: DemoFile) =>
  demo.library === 'nestlet'
    ? sourceUrl(demo, `${demo.path}/${file.name}`)
    : file.upstream
      ? sourceUrl(demo, file.upstream, file.lines)
      : undefined;

/** Says where the steps come from: a recorded run, or a reading of the assertions. */
export function demoNote(demo: Demo) {
  if (demo.recorded)
    return `Recorded from a real run on ${demo.recorded.date} with ${demo.recorded.with}. It is a replay: nothing executes in your browser.`;
  return 'These steps show what the test checks. No code runs in your browser.';
}

export const outputLabel = 'Excerpt of real test output (ports, timings and other lines omitted)';

const list = (items: string[]) => items.map((item) => `- ${item}`).join('\n');
const fence = (lang: string, code: string) => `\`\`\`${lang}\n${code.trimEnd()}\n\`\`\``;

/** The static form of a demo, for Markdown copies and llms-full.txt, optionally for one language. */
export function demoMarkdown(demo: Demo, language?: string) {
  const tabs = demo.files.flatMap((file) => file.language ?? []);
  const shown = language && tabs.includes(language) ? [language] : tabs;
  const commands = Array.isArray(demo.commands)
    ? fence('sh', demo.commands.join('\n'))
    : Object.entries(demo.commands)
        .filter(([tab]) => shown.includes(tab))
        .map(([tab, lines]) => `**${tab}**\n\n${fence('sh', lines.join('\n'))}`)
        .join('\n\n');
  const steps = demo.steps.map((step, index) => {
    const title = `${index + 1}. **${step.title}** (${step.where ?? step.node}). ${step.detail} State: ${step.state.join('; ')}.`;
    const terminal = step.terminal?.length
      ? `\n\n${fence('text', step.terminal.join('\n')).replace(/^/gm, '   ')}`
      : '';
    return `${title}${step.exit === undefined ? '' : ` Exit status: ${step.exit}.`}${terminal}`;
  });
  return [
    `### ${demo.title}`,
    demo.problem,
    `> ${demoNote(demo)}`,
    `Architecture: ${demo.architecture.join(' → ')}`,
    `#### Requirements\n\n${list(demo.requirements)}`,
    `#### Run it\n\n${commands}`,
    '#### Source',
    ...demo.files
      .filter((file) => !file.language || shown.includes(file.language))
      .map((file) => {
        const url = fileUrl(demo, file);
        const name = url ? `[${file.name}](${url})` : `\`${file.name}\``;
        return `${file.language ? `**${file.language}**, ` : ''}${name}:\n\n${fence(demoLanguage(file.name), file.content)}`;
      }),
    `#### Execution timeline\n\n${steps.join('\n')}`,
    ...(demo.output ? [`#### ${outputLabel}\n\n${fence('text', demo.output.join('\n'))}`] : []),
    `#### Expected assertions\n\n${list(demo.assertions)}`,
    `[Example source](${sourceUrl(demo, demo.path)}) · ${demo.related.map(({ title, href }) => `[${title}](${siteUrl}${href})`).join(' · ')}`,
  ].join('\n\n');
}
