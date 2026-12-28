import { outputLabel, sourceUrl } from '../../lib/demos';
import type { Demo } from '../../types/demo';
import { ExternalLink } from '../shared/external-link';
import { Link } from '../shared/link';
import { CodeFigure } from './code-block';
import { CodeTabs } from './code-tabs';
import { inline } from './demo-text';

function Commands({ commands }: Pick<Demo, 'commands'>) {
  return Array.isArray(commands) ? (
    <CodeFigure source={commands.join('\n')} language="bash" label="Terminal" />
  ) : (
    <CodeTabs
      tabs={Object.entries(commands).map(([name, lines]) => ({
        name,
        label: 'Terminal',
        source: lines.join('\n'),
        language: 'bash',
      }))}
    />
  );
}

/** What to run, what it printed and what it asserts. */
export function DemoReference({ demo }: { demo: Demo }) {
  return (
    <>
      <h4>Requirements</h4>
      <ul>
        {demo.requirements.map((item) => (
          <li key={item}>{inline(item)}</li>
        ))}
      </ul>
      <h4>Run it yourself</h4>
      <Commands commands={demo.commands} />
      {demo.output && <CodeFigure source={demo.output.join('\n')} label={outputLabel} />}
      <h4>Expected assertions</h4>
      <ul>
        {demo.assertions.map((item) => (
          <li key={item}>{inline(item)}</li>
        ))}
      </ul>
      <p>
        <ExternalLink href={sourceUrl(demo, demo.path)}>Example source</ExternalLink>
        {demo.related.map(({ title, href }) => (
          <span key={href}>
            {' '}
            · <Link to={href}>{title}</Link>
          </span>
        ))}
      </p>
    </>
  );
}
