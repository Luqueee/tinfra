import { useId, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import type { ComponentProps } from 'react';
import type { ExtraProps } from 'react-markdown';
import { fenceAttribute, tabKind, type TabKind } from '../../lib/fences';
import { chooseTab, useTabChoice } from '../../lib/tab-choice';
import { CodeFigure, readPre } from './code-block';

type MarkdownNode = {
  type: string;
  meta?: string | null;
  children?: MarkdownNode[];
  data?: object;
};

/** Wraps each run of consecutive `tab=` fences in one element. */
export function remarkCodeTabs() {
  return function group(node: MarkdownNode) {
    if (!node.children) return;
    const children: MarkdownNode[] = [];
    for (const child of node.children) {
      group(child);
      if (child.type !== 'code' || fenceAttribute(child.meta ?? '', 'tab') === undefined) {
        children.push(child);
        continue;
      }
      const last = children.at(-1);
      if (last?.type === 'codeTabs') last.children?.push(child);
      else
        children.push({
          type: 'codeTabs',
          data: { hName: 'div', hProperties: { dataTabs: true } },
          children: [child],
        });
    }
    node.children = children;
  };
}

/** The `div` override that goes with `remarkCodeTabs`. */
export function DocsDiv({ node, ...props }: ExtraProps & ComponentProps<'div'>) {
  if (!node?.properties.dataTabs) return <div {...props} />;
  const tabs = node.children.flatMap((child) => {
    if (child.type !== 'element') return [];
    const { tab, ...rest } = readPre(child);
    // Without a title the label would only be the fence language; the tab name says it better.
    const name = tab ?? '';
    return [{ ...rest, name, label: rest.label === rest.language ? name : rest.label }];
  });
  return <CodeTabs tabs={tabs} />;
}

export type CodeTab = {
  name: string;
  label: string;
  source: string;
  language?: string;
  marked?: Set<number>;
};

type TabListProps = {
  tabs: CodeTab[];
  id: string;
  kind: TabKind;
  active: number;
  select: (index: number, button: HTMLElement) => void;
};

function TabList({ tabs, id, kind, active, select }: TabListProps) {
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const next = {
      ArrowRight: active + 1,
      ArrowLeft: active - 1 + tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const button = event.currentTarget.parentElement?.children[next % tabs.length];
    if (!(button instanceof HTMLElement)) return;
    button.focus({ preventScroll: true });
    select(next % tabs.length, button);
  }

  return (
    <div role="tablist" aria-label={kind === 'os' ? 'Operating system' : 'Language'}>
      {tabs.map((tab, index) => (
        <button
          key={tab.name}
          type="button"
          role="tab"
          id={`${id}tab${index}`}
          aria-controls={`${id}panel${index}`}
          aria-selected={index === active}
          tabIndex={index === active ? 0 : -1}
          onClick={(event) => select(index, event.currentTarget)}
          onKeyDown={onKeyDown}
        >
          {tab.name}
        </button>
      ))}
    </div>
  );
}

function TabPanel({ tab, panel }: { tab: CodeTab; panel?: ComponentProps<'div'> }) {
  return (
    <div {...panel}>
      <CodeFigure
        source={tab.source}
        language={tab.language}
        marked={tab.marked}
        label={panel || tab.label === tab.name ? tab.label : `${tab.name} · ${tab.label}`}
      />
    </div>
  );
}

/** Without JavaScript every variant is on the page; the tab list only appears once it works. */
export function CodeTabs({ tabs }: { tabs: CodeTab[] }) {
  const id = useId();
  const kind = tabKind(tabs[0].name);
  const choice = useTabChoice(kind);
  const ready = choice !== undefined;
  const active = Math.max(
    0,
    tabs.findIndex((tab) => tab.name === choice),
  );

  function select(index: number, button: HTMLElement) {
    const top = button.getBoundingClientRect().top;
    flushSync(() => chooseTab(kind, tabs[index].name));
    // Other groups change height too; keep the pressed tab where it was.
    window.scrollBy({ top: button.getBoundingClientRect().top - top, behavior: 'instant' });
  }

  return (
    <div className="docs-tabset">
      {ready && <TabList tabs={tabs} id={id} kind={kind} active={active} select={select} />}
      {tabs.map((tab, index) => (
        <TabPanel
          key={tab.name}
          tab={tab}
          panel={
            ready
              ? {
                  role: 'tabpanel',
                  id: `${id}panel${index}`,
                  'aria-labelledby': `${id}tab${index}`,
                  hidden: index !== active,
                }
              : undefined
          }
        />
      ))}
    </div>
  );
}
