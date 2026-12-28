import type { Demo, DemoStep } from '../../types/demo';
import { inline } from './demo-text';
import type { Walkthrough } from './use-walkthrough';

function ReplayControls({ walk }: { walk: Walkthrough }) {
  const { playing, current, pause, replay, reset } = walk;
  return (
    <>
      <button type="button" onClick={() => (playing ? pause() : replay())}>
        {playing ? 'Pause' : 'Replay'}
      </button>
      <button type="button" onClick={reset} disabled={current === undefined}>
        Reset
      </button>
    </>
  );
}

function position({ current, step }: Walkthrough, total: number) {
  if (current === undefined || !step) return '';
  const exit = step.exit === undefined ? '' : `, exit status ${step.exit}`;
  return `Step ${current + 1} of ${total}: ${step.title}${exit}`;
}

function Controls({ demo, walk }: { demo: Demo; walk: Walkthrough }) {
  const { current, last, select } = walk;
  return (
    <div className="demo-controls">
      <button type="button" onClick={() => select((current ?? 1) - 1)} disabled={!current}>
        Previous step
      </button>
      <button
        type="button"
        onClick={() => select(current === undefined ? 0 : current + 1)}
        disabled={current === last}
      >
        {current === undefined ? 'Walk through' : 'Next step'}
      </button>
      {demo.library === 'nestlet' && <ReplayControls walk={walk} />}
      <span aria-live="polite">{position(walk, demo.steps.length)}</span>
    </div>
  );
}

function StepDetail({ item }: { item: DemoStep }) {
  return (
    <>
      <span> · {item.node}</span>
      {item.where && <span className={`demo-where demo-${item.where}`}>{item.where}</span>}
      <p>{inline(item.detail)}</p>
      {item.terminal && (
        <pre className="demo-terminal" tabIndex={0} aria-label={`Terminal output of ${item.title}`}>
          {item.terminal.join('\n')}
        </pre>
      )}
      {item.exit !== undefined && <p className="demo-exit">exit status {item.exit}</p>}
      <ul aria-label="State after this step">
        {item.state.map((entry) => (
          <li key={entry}>
            <code>{entry}</code>
          </li>
        ))}
      </ul>
    </>
  );
}

function Step({ item, index, walk }: { item: DemoStep; index: number; walk: Walkthrough }) {
  const active = index === walk.current;
  return (
    <li className={active ? 'demo-active' : undefined} aria-current={active ? 'step' : undefined}>
      {walk.ready ? (
        <button type="button" aria-expanded={active} onClick={() => walk.select(index)}>
          {item.title}
        </button>
      ) : (
        <strong>{item.title}</strong>
      )}
      {(!walk.ready || active) && <StepDetail item={item} />}
    </li>
  );
}

export function DemoTimeline({ demo, walk }: { demo: Demo; walk: Walkthrough }) {
  return (
    <>
      <h4>Execution timeline</h4>
      {walk.ready && <Controls demo={demo} walk={walk} />}
      <ol className="demo-steps">
        {demo.steps.map((item, index) => (
          <Step key={item.title} item={item} index={index} walk={walk} />
        ))}
      </ol>
    </>
  );
}
