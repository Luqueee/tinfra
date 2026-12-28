import { demoNote } from '../../lib/demos';
import type { Demo } from '../../types/demo';
import { DemoReference } from './demo-reference';
import { DemoSource } from './demo-source';
import { DemoTimeline } from './demo-timeline';
import { useWalkthrough } from './use-walkthrough';

export function DocsDemo({ demo }: { demo: Demo }) {
  const walk = useWalkthrough(demo);
  const id = `demo-${demo.id}`;
  return (
    <section className="demo" aria-labelledby={id}>
      <h3 id={id}>
        <a href={`#${id}`}>{demo.title}</a>
      </h3>
      <p>{demo.problem}</p>
      <p className="demo-note">{demoNote(demo)}</p>

      <ol className="demo-flow" aria-label="Architecture">
        {demo.architecture.map((node) => (
          <li key={node} className={walk.step?.node === node ? 'demo-active' : undefined}>
            {node}
          </li>
        ))}
      </ol>

      <DemoTimeline demo={demo} walk={walk} />
      <DemoSource demo={demo} walk={walk} />
      <DemoReference demo={demo} />
    </section>
  );
}
